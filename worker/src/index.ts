import {
  accessVaultRequestSchema,
  commitManifestRequestSchema,
  createVaultRequestSchema,
  emailMagicLinkRequestSchema,
  FILE_ID_REGEX,
  MAX_CUSTOM_TTL_DAYS,
  MAX_ENCRYPTED_FILE_BYTES,
  MAX_FILE_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_VAULT_BYTES,
  NEVER_EXPIRE_ISO,
  passkeyLabelSchema,
  presignFileRequestSchema,
  reportVaultRequestSchema,
  updateVaultAccessRequestSchema,
  type VaultAccessMode,
  VAULT_ID_REGEX,
} from '../../src/shared/schemas';
import {
  buildClearCookie,
  buildGitHubAuthUrl,
  buildGitHubOAuthStateCookie,
  buildGoogleAuthUrl,
  buildOAuthStateCookie,
  consumeEmailLoginToken,
  createEmailLoginToken,
  createSessionCookie,
  destroySession,
  exchangeGitHubCodeForProfile,
  exchangeGoogleCodeForProfile,
  generatePkceChallenge,
  getAppBaseUrl,
  getAuthenticatedUser,
  getGitHubRedirectUri,
  getGoogleRedirectUri,
  GITHUB_OAUTH_COOKIE_NAME,
  isEmailAuthConfigured,
  isGitHubOAuthConfigured,
  isGoogleOAuthConfigured,
  listUserAuthProviders,
  OAUTH_COOKIE_NAME,
  parseGitHubOAuthStateCookie,
  parseOAuthStateCookie,
  sendMagicLinkEmail,
  upsertGoogleUser,
  upsertIdentityUser,
  verifyOAuthState,
} from './auth';
import { purgeVault, runScheduledCleanup } from './cleanup';
import {
  constantTimeHexEqual,
  fileBlobKey,
  generateOpaqueToken,
  generateVaultId,
  manifestBlobKey,
  sha256Hex,
  verifyEditToken,
} from './crypto';
import type { Env } from './env';
import {
  createPasskeyAuthOptions,
  createPasskeyRegistrationOptions,
  deleteUserPasskey,
  isPasskeysEnabled,
  listUserPasskeys,
  verifyAndSavePasskeyRegistration,
  verifyPasskeyAuthentication,
} from './passkeys';

const TOKEN_TTL_MS = 5 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

interface VaultRow {
  id: string;
  owner_user_id: string | null;
  salt: string;
  manifest_iv: string;
  manifest_version: number;
  manifest_ready: number;
  edit_token_hash: string;
  total_bytes: number;
  expires_at: string;
  created_at: string;
  access_mode?: string;
}

interface FileRow {
  id: string;
  vault_id: string;
  size_bytes: number;
  status: string;
  created_at: string;
}

interface BlobTokenRow {
  token: string;
  mode: string;
  kind: string;
  vault_id: string;
  file_id: string | null;
  expected_size_bytes: number | null;
  manifest_iv: string | null;
  base_version: number | null;
  committed_file_ids: string | null;
  removed_file_ids: string | null;
  is_initial_manifest: number;
  used: number;
  expires_at_ms: number;
}

function normalizeAccessMode(raw: string | undefined | null): VaultAccessMode {
  if (raw === 'account' || raw === 'owner') return raw;
  return 'guest';
}

async function checkVaultReadAccess(
  request: Request,
  env: Env,
  vault: { id: string; owner_user_id?: string | null; access_mode?: string | null }
): Promise<
  | { ok: true }
  | { ok: false; status: 401 | 403; typeSlug: string; title: string; detail: string }
> {
  const mode = normalizeAccessMode(vault.access_mode);
  if (mode === 'guest') {
    return { ok: true };
  }
  const user = await getAuthenticatedUser(request, env);
  if (!user) {
    return {
      ok: false,
      status: 401,
      typeSlug: 'auth-required',
      title: 'Sign-in required',
      detail: 'Sign in to a VaultLink account to access this vault.',
    };
  }
  if (mode === 'account') {
    return { ok: true };
  }
  if (!vault.owner_user_id || vault.owner_user_id === user.id) {
    return { ok: true };
  }
  const grant = await env.DB.prepare(
    'SELECT email FROM vault_access_grants WHERE vault_id = ? AND LOWER(email) = LOWER(?)'
  )
    .bind(vault.id, user.email)
    .first<{ email: string }>();
  if (grant) {
    return { ok: true };
  }
  return {
    ok: false,
    status: 403,
    typeSlug: 'access-restricted',
    title: 'Access restricted',
    detail: 'This vault is restricted to the owner and invited accounts.',
  };
}

function redactPath(rawPath: string): string {
  return rawPath.replace(/\/api\/blob\/(upload|download)\/[^/?#]+/gi, '/api/blob/$1/[redacted]');
}

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}

function isExpired(expiresAt: string): boolean {
  return Date.parse(expiresAt) <= Date.now();
}

function getClientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') || 'unknown';
}

function resolveAllowedOrigin(env: Env): string | null {
  const raw = env.APP_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null;
  }
}

function baseSecurityHeaders(env: Env, requestId: string, origin: string | null): Headers {
  const isProd = env.ENVIRONMENT === 'production';
  const cspDirectives = "default-src 'none'; frame-ancestors 'none'";

  const headers = new Headers({
    'X-Request-Id': requestId,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': cspDirectives,
    'Cache-Control': 'no-store',
  });
  if (isProd) {
    headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  const allowedOrigin = resolveAllowedOrigin(env);
  if (allowedOrigin && origin && origin === allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    headers.set('Vary', 'Origin');
    headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    headers.set('Access-Control-Allow-Headers', 'Content-Type, X-Edit-Token, Authorization');
    headers.set('Access-Control-Max-Age', '600');
  }
  return headers;
}

function jsonResponse(
  data: unknown,
  status: number,
  headers: Headers,
  contentType = 'application/json; charset=utf-8'
): Response {
  headers.set('Content-Type', contentType);
  return new Response(JSON.stringify(data), { status, headers });
}

function problemResponse(
  request: Request,
  headers: Headers,
  requestId: string,
  status: number,
  typeSlug: string,
  title: string,
  detail: string
): Response {
  const url = new URL(request.url);
  return jsonResponse(
    {
      type: `https://vaultlink.app/errors/${typeSlug}`,
      title,
      status,
      detail,
      instance: redactPath(`${url.pathname}${url.search}`),
      requestId,
    },
    status,
    headers,
    'application/problem+json'
  );
}

async function checkRateLimit(
  env: Env,
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): Promise<boolean> {
  const now = Date.now();
  const nextReset = now + windowMs;
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (bucket_key, count, reset_at_ms)
     VALUES (?, 1, ?)
     ON CONFLICT(bucket_key) DO UPDATE SET
       count = CASE WHEN reset_at_ms <= ? THEN 1 ELSE count + 1 END,
       reset_at_ms = CASE WHEN reset_at_ms <= ? THEN ? ELSE reset_at_ms END
     RETURNING count`
  )
    .bind(bucketKey, nextReset, now, now, nextReset)
    .first<{ count: number }>();

  return (row?.count ?? 1) <= maxRequests;
}

async function verifyTurnstileIfConfigured(
  env: Env,
  token: string | undefined,
  remoteIp: string
): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true;
  if (!token) return false;

  try {
    const body = new URLSearchParams({
      secret,
      response: token,
      remoteip: remoteIp,
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body,
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!resp.ok) return false;
    const data = (await resp.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}

async function parseJsonBody(request: Request, maxBytes = 256 * 1024): Promise<
  { ok: true; data: unknown } | { ok: false; status: 400 | 413; title: string; detail: string }
> {
  const contentLength = Number(request.headers.get('Content-Length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      title: 'Payload too large',
      detail: 'Request body exceeds allowed size limits.',
    };
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return {
      ok: false,
      status: 413,
      title: 'Payload too large',
      detail: 'Request body exceeds allowed size limits.',
    };
  }
  if (!text) {
    return { ok: true, data: {} };
  }
  try {
    return { ok: true, data: JSON.parse(text) as unknown };
  } catch {
    return {
      ok: false,
      status: 400,
      title: 'Invalid JSON',
      detail: 'Request body must be valid JSON.',
    };
  }
}

function logRequest(
  request: Request,
  status: number,
  durationMs: number,
  requestId: string
): void {
  const url = new URL(request.url);
  console.log(
    JSON.stringify({
      level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
      requestId,
      method: request.method,
      path: redactPath(url.pathname),
      status,
      durationMs,
      ts: new Date().toISOString(),
    })
  );
}

function safeParseIdArray(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

async function handleRequest(
  request: Request,
  env: Env,
  headers: Headers,
  requestId: string
): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;
  const method = request.method.toUpperCase();
  const ip = getClientIp(request);
  const origin = request.headers.get('Origin');
  const allowedOrigin = resolveAllowedOrigin(env);

  if (pathname.startsWith('/api/') && method === 'OPTIONS') {
    if (allowedOrigin && origin === allowedOrigin) {
      return new Response(null, { status: 204, headers });
    }
    return new Response(null, { status: 403, headers });
  }

  // GET /health (live D1 + R2 check)
  if (method === 'GET' && pathname === '/health') {
    try {
      await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
      await env.VAULT_BUCKET.list({ limit: 1 });
      return jsonResponse(
        { ok: true, status: 'ready', bindings: { d1: 'ok', r2: 'ok' }, ts: new Date().toISOString() },
        200,
        headers
      );
    } catch {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'unhealthy',
        'Service unavailable',
        'Database or object storage binding check failed.'
      );
    }
  }

  // GET /api/config
  if (method === 'GET' && pathname === '/api/config') {
    const turnstileSiteKey = env.VITE_TURNSTILE_SITE_KEY?.trim() || null;
    const turnstileEnabled = Boolean(env.TURNSTILE_SECRET_KEY?.trim() && turnstileSiteKey);
    return jsonResponse(
      {
        turnstileEnabled,
        turnstileSiteKey: turnstileEnabled ? turnstileSiteKey : null,
        googleOAuthEnabled: isGoogleOAuthConfigured(env),
        githubOAuthEnabled: isGitHubOAuthConfigured(env),
        emailAuthEnabled: isEmailAuthConfigured(env),
        passkeysEnabled: isPasskeysEnabled(request, env),
        maxFileBytes: MAX_FILE_BYTES,
        maxVaultBytes: MAX_VAULT_BYTES,
      },
      200,
      headers
    );
  }

  // GET /api/auth/google
  if (method === 'GET' && pathname === '/api/auth/google') {
    if (!(await checkRateLimit(env, `oauth-start:${ip}`, 30, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before trying to sign in again.'
      );
    }
    if (!isGoogleOAuthConfigured(env)) {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'oauth-unconfigured',
        'Sign-in unavailable',
        'Google OAuth is not configured in this environment.'
      );
    }
    const state = generateOpaqueToken();
    const codeVerifier = generateOpaqueToken();
    const codeChallenge = await generatePkceChallenge(codeVerifier);
    const redirectUri = getGoogleRedirectUri(request, env);
    const authUrl = buildGoogleAuthUrl({
      clientId: env.GOOGLE_CLIENT_ID!.trim(),
      redirectUri,
      state,
      codeChallenge,
    });

    headers.append('Set-Cookie', buildOAuthStateCookie(request, env, state, codeVerifier));
    headers.set('Location', authUrl);
    return new Response(null, { status: 302, headers });
  }

  // GET /api/auth/google/callback
  if (method === 'GET' && pathname === '/api/auth/google/callback') {
    const appBase = getAppBaseUrl(request, env);
    const clearOAuthCookie = buildClearCookie(request, env, OAUTH_COOKIE_NAME);
    const failRedirect = (reason: string) => {
      headers.append('Set-Cookie', clearOAuthCookie);
      headers.set('Location', `${appBase}/login?auth_error=${encodeURIComponent(reason)}`);
      return new Response(null, { status: 302, headers });
    };

    if (!(await checkRateLimit(env, `oauth-callback:${ip}`, 30, 15 * 60 * 1000))) {
      return failRedirect('rate_limited');
    }
    if (!isGoogleOAuthConfigured(env)) {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'oauth-unconfigured',
        'Sign-in unavailable',
        'Google OAuth is not configured in this environment.'
      );
    }

    if (url.searchParams.get('error')) {
      return failRedirect('access_denied');
    }

    const code = url.searchParams.get('code')?.trim();
    const returnedState = url.searchParams.get('state')?.trim() ?? null;
    const saved = parseOAuthStateCookie(request);
    if (!code || !saved || !verifyOAuthState(saved.state, returnedState)) {
      return failRedirect('invalid_state');
    }

    const redirectUri = getGoogleRedirectUri(request, env);
    const profile = await exchangeGoogleCodeForProfile({
      clientId: env.GOOGLE_CLIENT_ID!.trim(),
      clientSecret: env.GOOGLE_CLIENT_SECRET!.trim(),
      code,
      codeVerifier: saved.codeVerifier,
      redirectUri,
    });
    if (!profile) {
      return failRedirect('exchange_failed');
    }

    const user = await upsertGoogleUser(env, profile.sub, profile.email);
    const sessionCookie = await createSessionCookie(request, env, user.id);

    headers.append('Set-Cookie', clearOAuthCookie);
    headers.append('Set-Cookie', sessionCookie);
    headers.set('Location', `${appBase}/dashboard`);
    return new Response(null, { status: 302, headers });
  }

  // GET /api/auth/me
  if (method === 'GET' && pathname === '/api/auth/me') {
    const user = await getAuthenticatedUser(request, env);
    const providers = user ? await listUserAuthProviders(env, user.id) : [];
    return jsonResponse(
      {
        authenticated: user !== null,
        user: user ? { id: user.id, email: user.email, createdAt: user.created_at } : null,
        providers,
      },
      200,
      headers
    );
  }

  // POST /api/auth/logout
  if (method === 'POST' && pathname === '/api/auth/logout') {
    const allowed = resolveAllowedOrigin(env);
    if (allowed && origin && origin !== allowed) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid origin',
        'Cross-site logout request rejected.'
      );
    }
    const cleared = await destroySession(request, env);
    headers.append('Set-Cookie', cleared);
    return new Response(null, { status: 204, headers });
  }

  // GET /api/auth/github
  if (method === 'GET' && pathname === '/api/auth/github') {
    if (!(await checkRateLimit(env, `oauth-start:${ip}`, 30, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before trying to sign in again.'
      );
    }
    if (!isGitHubOAuthConfigured(env)) {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'oauth-unconfigured',
        'Sign-in unavailable',
        'GitHub OAuth is not configured in this environment.'
      );
    }
    const state = generateOpaqueToken();
    const redirectUri = getGitHubRedirectUri(request, env);
    const authUrl = buildGitHubAuthUrl({
      clientId: env.GITHUB_CLIENT_ID!.trim(),
      redirectUri,
      state,
    });

    headers.append('Set-Cookie', buildGitHubOAuthStateCookie(request, env, state));
    headers.set('Location', authUrl);
    return new Response(null, { status: 302, headers });
  }

  // GET /api/auth/github/callback
  if (method === 'GET' && pathname === '/api/auth/github/callback') {
    const appBase = getAppBaseUrl(request, env);
    const clearCookie = buildClearCookie(request, env, GITHUB_OAUTH_COOKIE_NAME);
    const failRedirect = (reason: string) => {
      headers.append('Set-Cookie', clearCookie);
      headers.set('Location', `${appBase}/login?auth_error=${encodeURIComponent(reason)}`);
      return new Response(null, { status: 302, headers });
    };

    if (!(await checkRateLimit(env, `oauth-callback:${ip}`, 30, 15 * 60 * 1000))) {
      return failRedirect('rate_limited');
    }
    if (!isGitHubOAuthConfigured(env)) {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'oauth-unconfigured',
        'Sign-in unavailable',
        'GitHub OAuth is not configured in this environment.'
      );
    }

    if (url.searchParams.get('error')) {
      return failRedirect('access_denied');
    }

    const code = url.searchParams.get('code')?.trim();
    const returnedState = url.searchParams.get('state')?.trim() ?? null;
    const savedState = parseGitHubOAuthStateCookie(request);
    if (!code || !savedState || !verifyOAuthState(savedState, returnedState)) {
      return failRedirect('invalid_state');
    }

    const redirectUri = getGitHubRedirectUri(request, env);
    const profile = await exchangeGitHubCodeForProfile({
      clientId: env.GITHUB_CLIENT_ID!.trim(),
      clientSecret: env.GITHUB_CLIENT_SECRET!.trim(),
      code,
      redirectUri,
    });
    if (!profile) {
      return failRedirect('exchange_failed');
    }

    const user = await upsertIdentityUser(env, 'github', profile.id, profile.email);
    const sessionCookie = await createSessionCookie(request, env, user.id);

    headers.append('Set-Cookie', clearCookie);
    headers.append('Set-Cookie', sessionCookie);
    headers.set('Location', `${appBase}/dashboard`);
    return new Response(null, { status: 302, headers });
  }

  // POST /api/auth/email/request
  if (method === 'POST' && pathname === '/api/auth/email/request') {
    const allowed = resolveAllowedOrigin(env);
    if (allowed && origin && origin !== allowed) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid origin',
        'Cross-site sign-in request rejected.'
      );
    }
    if (!(await checkRateLimit(env, `email-auth:${ip}`, 10, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before requesting another sign-in link.'
      );
    }
    if (!isEmailAuthConfigured(env)) {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'email-auth-unconfigured',
        'Email sign-in unavailable',
        'Email magic-link sign-in is not configured in this environment.'
      );
    }

    const bodyRes = await parseJsonBody(request);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }
    const parsed = emailMagicLinkRequestSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid email',
        parsed.error.issues[0]?.message ?? 'Enter a valid email address.'
      );
    }

    const emailHash = await sha256Hex(parsed.data.email);
    if (!(await checkRateLimit(env, `email-auth-addr:${emailHash}`, 5, 15 * 60 * 1000))) {
      return jsonResponse({ ok: true }, 200, headers);
    }

    const rawToken = await createEmailLoginToken(env, parsed.data.email);
    const verifyUrl = `${new URL(request.url).origin}/api/auth/email/verify?token=${encodeURIComponent(rawToken)}`;
    const sent = await sendMagicLinkEmail({
      apiKey: env.RESEND_API_KEY!.trim(),
      from: env.AUTH_EMAIL_FROM!.trim(),
      to: parsed.data.email,
      verifyUrl,
    });
    if (!sent) {
      return problemResponse(
        request,
        headers,
        requestId,
        502,
        'email-delivery-failed',
        'Could not send email',
        'Unable to deliver the sign-in link right now. Please try again later.'
      );
    }

    return jsonResponse({ ok: true }, 200, headers);
  }

  // GET /api/auth/email/verify
  if (method === 'GET' && pathname === '/api/auth/email/verify') {
    const appBase = getAppBaseUrl(request, env);
    const failRedirect = (reason: string) => {
      headers.set('Location', `${appBase}/login?auth_error=${encodeURIComponent(reason)}`);
      return new Response(null, { status: 302, headers });
    };

    if (!(await checkRateLimit(env, `email-verify:${ip}`, 30, 15 * 60 * 1000))) {
      return failRedirect('rate_limited');
    }

    const rawToken = url.searchParams.get('token')?.trim() ?? '';
    const email = await consumeEmailLoginToken(env, rawToken);
    if (!email) {
      return failRedirect('email_link_invalid');
    }

    const user = await upsertIdentityUser(env, 'email', email, email);
    const sessionCookie = await createSessionCookie(request, env, user.id);
    headers.append('Set-Cookie', sessionCookie);
    headers.set('Location', `${appBase}/dashboard`);
    return new Response(null, { status: 302, headers });
  }

  // GET /api/auth/passkeys
  if (method === 'GET' && pathname === '/api/auth/passkeys') {
    const user = await getAuthenticatedUser(request, env);
    if (!user) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Authentication required',
        'Sign in to manage passkeys.'
      );
    }
    const passkeys = await listUserPasskeys(env, user.id);
    return jsonResponse({ passkeys }, 200, headers);
  }

  // POST /api/auth/passkeys/register/options
  if (method === 'POST' && pathname === '/api/auth/passkeys/register/options') {
    const allowed = resolveAllowedOrigin(env);
    if (allowed && origin && origin !== allowed) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid origin',
        'Cross-site passkey request rejected.'
      );
    }
    const user = await getAuthenticatedUser(request, env);
    if (!user) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Authentication required',
        'Sign in to register a passkey.'
      );
    }
    if (!isPasskeysEnabled(request, env)) {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'passkeys-unavailable',
        'Passkeys unavailable',
        'Passkeys require a secure HTTPS or localhost origin.'
      );
    }
    const data = await createPasskeyRegistrationOptions(request, env, user);
    return jsonResponse(data, 200, headers);
  }

  // POST /api/auth/passkeys/register/verify
  if (method === 'POST' && pathname === '/api/auth/passkeys/register/verify') {
    const allowed = resolveAllowedOrigin(env);
    if (allowed && origin && origin !== allowed) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid origin',
        'Cross-site passkey request rejected.'
      );
    }
    const user = await getAuthenticatedUser(request, env);
    if (!user) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Authentication required',
        'Sign in to register a passkey.'
      );
    }
    const bodyRes = await parseJsonBody(request, 64 * 1024);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }
    const payload = bodyRes.data as {
      challengeId?: string;
      response?: unknown;
      label?: string;
    };
    const labelParsed = passkeyLabelSchema.safeParse({
      label: payload.label?.trim() || 'Passkey',
    });
    if (!payload.challengeId || !payload.response || !labelParsed.success) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid passkey payload',
        'Missing challengeId, registration response, or valid label.'
      );
    }
    const result = await verifyAndSavePasskeyRegistration({
      request,
      env,
      user,
      challengeId: payload.challengeId,
      response: payload.response as Parameters<typeof verifyAndSavePasskeyRegistration>[0]['response'],
      label: labelParsed.data.label,
    });
    if (!result.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'passkey-verification-failed',
        'Verification failed',
        result.detail
      );
    }
    return jsonResponse({ passkey: result.passkey }, 201, headers);
  }

  // DELETE /api/auth/passkeys/:id
  const deletePasskeyMatch = pathname.match(/^\/api\/auth\/passkeys\/([^/]+)$/);
  if (method === 'DELETE' && deletePasskeyMatch) {
    const allowed = resolveAllowedOrigin(env);
    if (allowed && origin && origin !== allowed) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid origin',
        'Cross-site passkey delete rejected.'
      );
    }
    const user = await getAuthenticatedUser(request, env);
    if (!user) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Authentication required',
        'Sign in to manage passkeys.'
      );
    }
    const credId = safeDecodeURIComponent(deletePasskeyMatch[1]);
    const deleted = await deleteUserPasskey(env, user.id, credId);
    if (!deleted) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'passkey-not-found',
        'Passkey not found',
        'The requested passkey does not exist on your account.'
      );
    }
    return new Response(null, { status: 204, headers });
  }

  // POST /api/auth/passkeys/login/options
  if (method === 'POST' && pathname === '/api/auth/passkeys/login/options') {
    if (!(await checkRateLimit(env, `passkey-login:${ip}`, 30, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before trying to sign in again.'
      );
    }
    if (!isPasskeysEnabled(request, env)) {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'passkeys-unavailable',
        'Passkeys unavailable',
        'Passkeys require a secure HTTPS or localhost origin.'
      );
    }
    const data = await createPasskeyAuthOptions(request, env);
    return jsonResponse(data, 200, headers);
  }

  // POST /api/auth/passkeys/login/verify
  if (method === 'POST' && pathname === '/api/auth/passkeys/login/verify') {
    const allowed = resolveAllowedOrigin(env);
    if (allowed && origin && origin !== allowed) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid origin',
        'Cross-site passkey sign-in rejected.'
      );
    }
    if (!(await checkRateLimit(env, `passkey-login-verify:${ip}`, 30, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before trying to sign in again.'
      );
    }
    const bodyRes = await parseJsonBody(request, 64 * 1024);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }
    const payload = bodyRes.data as { challengeId?: string; response?: unknown };
    if (!payload.challengeId || !payload.response) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid passkey payload',
        'Missing challengeId or authentication response.'
      );
    }
    const result = await verifyPasskeyAuthentication({
      request,
      env,
      challengeId: payload.challengeId,
      response: payload.response as Parameters<typeof verifyPasskeyAuthentication>[0]['response'],
    });
    if (!result.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'passkey-verification-failed',
        'Sign-in failed',
        result.detail
      );
    }
    const sessionCookie = await createSessionCookie(request, env, result.user.id);
    headers.append('Set-Cookie', sessionCookie);
    const providers = await listUserAuthProviders(env, result.user.id);
    return jsonResponse(
      {
        authenticated: true,
        user: {
          id: result.user.id,
          email: result.user.email,
          createdAt: result.user.created_at,
        },
        providers,
      },
      200,
      headers
    );
  }

  // GET /api/dashboard/vaults
  if (method === 'GET' && pathname === '/api/dashboard/vaults') {
    if (!(await checkRateLimit(env, `dashboard:${ip}`, 120, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before refreshing your dashboard.'
      );
    }
    const user = await getAuthenticatedUser(request, env);
    if (!user) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Authentication required',
        'Sign in with Google to view your vaults.'
      );
    }
    const nowIso = new Date().toISOString();
    const rows =
      (
        await env.DB.prepare(
          `SELECT id, total_bytes, manifest_version, manifest_ready, expires_at, created_at, access_mode
           FROM vaults
           WHERE owner_user_id = ? AND expires_at > ?
           ORDER BY created_at DESC
           LIMIT 200`
        )
          .bind(user.id, nowIso)
          .all<{
            id: string;
            total_bytes: number;
            manifest_version: number;
            manifest_ready: number;
            expires_at: string;
            created_at: string;
            access_mode?: string;
          }>()
      ).results ?? [];

    const grantsByVault = new Map<string, string[]>();
    if (rows.length > 0) {
      const ownerVaultIds = rows.map((r) => r.id);
      const placeholders = ownerVaultIds.map(() => '?').join(',');
      const grantRows =
        (
          await env.DB.prepare(
            `SELECT vault_id, email FROM vault_access_grants WHERE vault_id IN (${placeholders}) ORDER BY email ASC`
          )
            .bind(...ownerVaultIds)
            .all<{ vault_id: string; email: string }>()
        ).results ?? [];
      for (const g of grantRows) {
        const list = grantsByVault.get(g.vault_id) ?? [];
        list.push(g.email);
        grantsByVault.set(g.vault_id, list);
      }
    }

    return jsonResponse(
      {
        vaults: rows.map((row) => ({
          vaultId: row.id,
          totalBytes: row.total_bytes,
          manifestVersion: row.manifest_version,
          manifestReady: row.manifest_ready === 1,
          expiresAt: row.expires_at,
          createdAt: row.created_at,
          accessMode: normalizeAccessMode(row.access_mode),
          allowedEmails: grantsByVault.get(row.id) ?? [],
        })),
      },
      200,
      headers
    );
  }

  // PATCH /api/dashboard/vaults/:id/access
  const updateAccessMatch = pathname.match(/^\/api\/dashboard\/vaults\/([^/]+)\/access$/);
  if (method === 'PATCH' && updateAccessMatch) {
    if (!(await checkRateLimit(env, `vault-access-cfg:${ip}`, 60, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before updating access settings again.'
      );
    }

    const allowed = resolveAllowedOrigin(env);
    if (allowed && origin && origin !== allowed) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid origin',
        'Cross-site access update rejected.'
      );
    }

    const user = await getAuthenticatedUser(request, env);
    if (!user) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Authentication required',
        'Sign in to update vault access settings.'
      );
    }

    const vaultId = safeDecodeURIComponent(updateAccessMatch[1]);
    if (!VAULT_ID_REGEX.test(vaultId)) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'No vault exists at this address.'
      );
    }

    const bodyRes = await parseJsonBody(request);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }

    const parsed = updateVaultAccessRequestSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid access settings',
        parsed.error.issues[0]?.message ?? 'Request body failed validation.'
      );
    }

    const vault = await env.DB.prepare(
      `SELECT id, owner_user_id, total_bytes, manifest_version, manifest_ready, expires_at, created_at, access_mode
       FROM vaults
       WHERE id = ?`
    )
      .bind(vaultId)
      .first<{
        id: string;
        owner_user_id: string | null;
        total_bytes: number;
        manifest_version: number;
        manifest_ready: number;
        expires_at: string;
        created_at: string;
        access_mode?: string;
      }>();

    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist, was deleted, or has expired.'
      );
    }

    if (vault.owner_user_id !== user.id) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Forbidden',
        'Only the vault owner can change access settings.'
      );
    }

    const nextMode = parsed.data.accessMode;
    const dedupedEmails =
      nextMode === 'owner'
        ? Array.from(new Set(parsed.data.allowedEmails.map((e) => e.trim().toLowerCase())))
        : [];
    const nowIso = new Date().toISOString();

    await env.DB.batch([
      env.DB.prepare('UPDATE vaults SET access_mode = ? WHERE id = ? AND owner_user_id = ?').bind(
        nextMode,
        vault.id,
        user.id
      ),
      env.DB.prepare('DELETE FROM vault_access_grants WHERE vault_id = ?').bind(vault.id),
      ...dedupedEmails.map((email) =>
        env.DB.prepare(
          'INSERT INTO vault_access_grants (vault_id, email, created_at) VALUES (?, ?, ?)'
        ).bind(vault.id, email, nowIso)
      ),
    ]);

    return jsonResponse(
      {
        vault: {
          vaultId: vault.id,
          totalBytes: vault.total_bytes,
          manifestVersion: vault.manifest_version,
          manifestReady: vault.manifest_ready === 1,
          expiresAt: vault.expires_at,
          createdAt: vault.created_at,
          accessMode: nextMode,
          allowedEmails: dedupedEmails,
        },
      },
      200,
      headers
    );
  }

  // POST /api/dashboard/vaults/:id/link
  const linkVaultMatch = pathname.match(/^\/api\/dashboard\/vaults\/([^/]+)\/link$/);
  if (method === 'POST' && linkVaultMatch) {
    if (!(await checkRateLimit(env, `vault-link:${ip}`, 30, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before linking another vault.'
      );
    }

    const allowed = resolveAllowedOrigin(env);
    if (allowed && origin && origin !== allowed) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid origin',
        'Cross-site vault link request rejected.'
      );
    }

    const user = await getAuthenticatedUser(request, env);
    if (!user) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Authentication required',
        'Sign in to link a vault to your account.'
      );
    }

    const vaultId = safeDecodeURIComponent(linkVaultMatch[1]);
    if (!VAULT_ID_REGEX.test(vaultId)) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'No vault exists at this address.'
      );
    }

    const vault = await env.DB.prepare(
      `SELECT id, owner_user_id, edit_token_hash, total_bytes, manifest_version, manifest_ready, expires_at, created_at
       FROM vaults
       WHERE id = ?`
    )
      .bind(vaultId)
      .first<
        Pick<
          VaultRow,
          | 'id'
          | 'owner_user_id'
          | 'edit_token_hash'
          | 'total_bytes'
          | 'manifest_version'
          | 'manifest_ready'
          | 'expires_at'
          | 'created_at'
        >
      >();

    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist, was deleted, or has expired.'
      );
    }

    if (!(await verifyEditToken(request.headers.get('X-Edit-Token'), vault.edit_token_hash))) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Invalid passphrase',
        'Could not verify ownership of this vault. Check the passphrase and try again.'
      );
    }

    if (vault.owner_user_id && vault.owner_user_id !== user.id) {
      return problemResponse(
        request,
        headers,
        requestId,
        409,
        'already-linked',
        'Vault already linked',
        'This vault is already linked to another account.'
      );
    }

    if (!vault.owner_user_id) {
      const updated = await env.DB.prepare(
        'UPDATE vaults SET owner_user_id = ? WHERE id = ? AND owner_user_id IS NULL'
      )
        .bind(user.id, vault.id)
        .run();
      if ((updated.meta.changes ?? 0) === 0) {
        return problemResponse(
          request,
          headers,
          requestId,
          409,
          'already-linked',
          'Vault already linked',
          'This vault is already linked to another account.'
        );
      }
    }

    return jsonResponse(
      {
        vault: {
          vaultId: vault.id,
          totalBytes: vault.total_bytes,
          manifestVersion: vault.manifest_version,
          manifestReady: vault.manifest_ready === 1,
          expiresAt: vault.expires_at,
          createdAt: vault.created_at,
        },
      },
      200,
      headers
    );
  }


  // PUT /api/blob/upload/:token
  const blobUploadMatch = pathname.match(/^\/api\/blob\/upload\/([^/]+)$/);
  if (method === 'PUT' && blobUploadMatch) {
    if (!(await checkRateLimit(env, `blob-upload:${ip}`, 120, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before uploading more data.'
      );
    }

    const token = safeDecodeURIComponent(blobUploadMatch[1]);
    const record = await env.DB.prepare(
      "SELECT * FROM blob_tokens WHERE token = ? AND mode = 'upload'"
    )
      .bind(token)
      .first<BlobTokenRow>();

    if (!record || record.used === 1 || record.expires_at_ms <= Date.now()) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'invalid-upload-token',
        'Upload link expired',
        'This upload URL is invalid or expired.'
      );
    }

    const vault = await env.DB.prepare('SELECT * FROM vaults WHERE id = ?')
      .bind(record.vault_id)
      .first<VaultRow>();
    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist or has expired.'
      );
    }

    const rawContentLength = request.headers.get('Content-Length');
    const declaredLength =
      rawContentLength !== null && rawContentLength.trim() !== '' ? Number(rawContentLength) : NaN;
    const maxAllowedBytes =
      record.kind === 'manifest' ? MAX_MANIFEST_BYTES : MAX_ENCRYPTED_FILE_BYTES;
    if (Number.isFinite(declaredLength) && declaredLength > maxAllowedBytes) {
      return problemResponse(
        request,
        headers,
        requestId,
        413,
        record.kind === 'manifest' ? 'manifest-too-large' : 'file-too-large',
        record.kind === 'manifest' ? 'Manifest too large' : 'File too large',
        record.kind === 'manifest'
          ? 'Encrypted manifest exceeds maximum allowed size.'
          : 'File exceeds the 50 MB limit.'
      );
    }
    if (
      record.kind === 'file' &&
      record.expected_size_bytes !== null &&
      Number.isFinite(declaredLength) &&
      declaredLength !== record.expected_size_bytes
    ) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'size-mismatch',
        'Upload size mismatch',
        'Uploaded blob size does not match reserved size.'
      );
    }

    const body = await request.arrayBuffer();
    if (body.byteLength === 0) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'empty-blob',
        'Empty upload',
        'Encrypted payload cannot be empty.'
      );
    }

    if (record.kind === 'manifest') {
      if (body.byteLength > MAX_MANIFEST_BYTES) {
        return problemResponse(
          request,
          headers,
          requestId,
          413,
          'manifest-too-large',
          'Manifest too large',
          'Encrypted manifest exceeds maximum allowed size.'
        );
      }

      const isInitial = record.is_initial_manifest === 1;
      if (!isInitial && record.base_version !== null && vault.manifest_version !== record.base_version) {
        await env.DB.prepare('DELETE FROM blob_tokens WHERE token = ?').bind(token).run();
        return problemResponse(
          request,
          headers,
          requestId,
          409,
          'version-conflict',
          'Vault was modified elsewhere',
          'Reload the vault to fetch the latest file list before saving changes.'
        );
      }

      const fileRows =
        (
          await env.DB.prepare('SELECT * FROM files WHERE vault_id = ?')
            .bind(vault.id)
            .all<FileRow>()
        ).results ?? [];

      const removedSet = new Set(safeParseIdArray(record.removed_file_ids));
      const committedSet = new Set(safeParseIdArray(record.committed_file_ids));

      // Verify committed pending blobs exist in R2 before committing
      const verifiedCommitted = new Set<string>();
      if (!isInitial) {
        for (const fId of committedSet) {
          if (removedSet.has(fId)) continue;
          const head = await env.VAULT_BUCKET.head(fileBlobKey(vault.id, fId));
          if (head) verifiedCommitted.add(fId);
        }
      }

      // Compute projected total non-destructively before mutating D1 or R2
      let nextTotalBytes = 0;
      for (const row of fileRows) {
        if (!isInitial && removedSet.has(row.id)) continue;
        const willBeCommitted =
          row.status === 'committed' || (!isInitial && verifiedCommitted.has(row.id));
        if (willBeCommitted) {
          nextTotalBytes += row.size_bytes;
        }
      }

      if (nextTotalBytes > MAX_VAULT_BYTES) {
        await env.DB.prepare('DELETE FROM blob_tokens WHERE token = ?').bind(token).run();
        return problemResponse(
          request,
          headers,
          requestId,
          413,
          'quota-exceeded',
          'Vault storage limit reached',
          'Total encrypted size exceeds the 250 MB limit.'
        );
      }

      // Claim single-use upload token atomically
      const claimed = await env.DB.prepare(
        'UPDATE blob_tokens SET used = 1 WHERE token = ? AND used = 0 AND expires_at_ms > ?'
      )
        .bind(token, Date.now())
        .run();
      if ((claimed.meta.changes ?? 0) === 0) {
        return problemResponse(
          request,
          headers,
          requestId,
          403,
          'invalid-upload-token',
          'Upload link expired',
          'This upload URL has already been used or expired.'
        );
      }

      const nextManifestIv = record.manifest_iv ?? vault.manifest_iv;
      const expectedVersion = isInitial ? vault.manifest_version : (record.base_version ?? vault.manifest_version);
      const nextVersion = isInitial ? vault.manifest_version : expectedVersion + 1;

      // Guarded optimistic-lock UPDATE before mutating R2 or files table
      const updated = await env.DB.prepare(
        'UPDATE vaults SET manifest_iv = ?, manifest_version = ?, total_bytes = ?, manifest_ready = 1 WHERE id = ? AND manifest_version = ?'
      )
        .bind(nextManifestIv, nextVersion, nextTotalBytes, vault.id, expectedVersion)
        .run();
      if ((updated.meta.changes ?? 0) === 0) {
        await env.DB.prepare('DELETE FROM blob_tokens WHERE token = ?').bind(token).run();
        return problemResponse(
          request,
          headers,
          requestId,
          409,
          'version-conflict',
          'Vault was modified elsewhere',
          'Reload the vault to fetch the latest file list before saving changes.'
        );
      }

      try {
        await env.VAULT_BUCKET.put(manifestBlobKey(vault.id), body, {
          httpMetadata: { contentType: 'application/octet-stream' },
        });
      } catch (err) {
        await env.DB.batch([
          env.DB.prepare(
            'UPDATE vaults SET manifest_iv = ?, manifest_version = ?, total_bytes = ?, manifest_ready = ? WHERE id = ? AND manifest_version = ?'
          ).bind(
            vault.manifest_iv,
            vault.manifest_version,
            vault.total_bytes,
            vault.manifest_ready,
            vault.id,
            nextVersion
          ),
          env.DB.prepare('DELETE FROM blob_tokens WHERE token = ?').bind(token),
        ]).catch(() => undefined);
        throw err;
      }

      if (!isInitial) {
        const statements: D1PreparedStatement[] = [];
        for (const fId of verifiedCommitted) {
          statements.push(
            env.DB.prepare("UPDATE files SET status = 'committed' WHERE id = ? AND vault_id = ?").bind(
              fId,
              vault.id
            )
          );
        }
        for (const fId of removedSet) {
          statements.push(
            env.DB.prepare('DELETE FROM files WHERE id = ? AND vault_id = ?').bind(fId, vault.id)
          );
        }
        statements.push(env.DB.prepare('DELETE FROM blob_tokens WHERE token = ?').bind(token));
        await env.DB.batch(statements);

        if (removedSet.size > 0) {
          try {
            await env.VAULT_BUCKET.delete([...removedSet].map((fId) => fileBlobKey(vault.id, fId)));
          } catch (err) {
            console.error(
              JSON.stringify({
                level: 'warn',
                requestId,
                event: 'r2_removed_blob_delete_failed',
                vaultId: vault.id,
                count: removedSet.size,
                message: err instanceof Error ? err.message : 'R2 delete failed',
                ts: new Date().toISOString(),
              })
            );
          }
        }
      } else {
        await env.DB.prepare('DELETE FROM blob_tokens WHERE token = ?').bind(token).run();
      }

      return jsonResponse({ manifestVersion: nextVersion, totalBytes: nextTotalBytes }, 200, headers);
    }

    // File blob upload
    const fileId = record.file_id;
    if (!fileId) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-token',
        'Invalid upload token',
        'Upload token is missing file target.'
      );
    }
    if (body.byteLength > MAX_ENCRYPTED_FILE_BYTES) {
      return problemResponse(
        request,
        headers,
        requestId,
        413,
        'file-too-large',
        'File too large',
        'File exceeds the 50 MB limit.'
      );
    }
    if (record.expected_size_bytes !== null && body.byteLength !== record.expected_size_bytes) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'size-mismatch',
        'Upload size mismatch',
        'Uploaded blob size does not match reserved size.'
      );
    }

    const fileMeta = await env.DB.prepare('SELECT id FROM files WHERE id = ? AND vault_id = ?')
      .bind(fileId, vault.id)
      .first<{ id: string }>();
    if (!fileMeta) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'file-not-found',
        'File record missing',
        'Reserved file entry was not found.'
      );
    }

    const claimed = await env.DB.prepare(
      'DELETE FROM blob_tokens WHERE token = ? AND used = 0 AND expires_at_ms > ?'
    )
      .bind(token, Date.now())
      .run();
    if ((claimed.meta.changes ?? 0) === 0) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'invalid-upload-token',
        'Upload link expired',
        'This upload URL has already been used or expired.'
      );
    }

    await env.VAULT_BUCKET.put(fileBlobKey(vault.id, fileId), body, {
      httpMetadata: { contentType: 'application/octet-stream' },
    });
    await env.DB.prepare('UPDATE files SET size_bytes = ? WHERE id = ? AND vault_id = ?')
      .bind(body.byteLength, fileId, vault.id)
      .run();

    return new Response(null, { status: 204, headers });
  }

  // GET /api/blob/download/:token
  const blobDownloadMatch = pathname.match(/^\/api\/blob\/download\/([^/]+)$/);
  if (method === 'GET' && blobDownloadMatch) {
    if (!(await checkRateLimit(env, `blob-download:${ip}`, 240, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before downloading more data.'
      );
    }

    const token = safeDecodeURIComponent(blobDownloadMatch[1]);
    const record = await env.DB.prepare(
      "SELECT * FROM blob_tokens WHERE token = ? AND mode = 'download'"
    )
      .bind(token)
      .first<BlobTokenRow>();

    if (!record || record.expires_at_ms <= Date.now()) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'invalid-download-token',
        'Download link expired',
        'This download URL is invalid or expired.'
      );
    }

    const vault = await env.DB.prepare('SELECT id, expires_at FROM vaults WHERE id = ?')
      .bind(record.vault_id)
      .first<{ id: string; expires_at: string }>();
    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist or has expired.'
      );
    }

    const key =
      record.kind === 'manifest'
        ? manifestBlobKey(vault.id)
        : record.file_id
          ? fileBlobKey(vault.id, record.file_id)
          : '';
    if (!key) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'blob-not-found',
        'Encrypted blob not found',
        'The requested encrypted data could not be located.'
      );
    }

    const object = await env.VAULT_BUCKET.get(key);
    if (!object) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'blob-not-found',
        'Encrypted blob not found',
        'The requested encrypted data could not be located.'
      );
    }

    headers.set('Content-Type', 'application/octet-stream');
    headers.set('Content-Length', String(object.size));
    return new Response(object.body, { status: 200, headers });
  }

  // POST /api/vaults
  if (method === 'POST' && pathname === '/api/vaults') {
    if (!(await checkRateLimit(env, `create:${ip}`, 30, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before creating another vault.'
      );
    }

    const bodyRes = await parseJsonBody(request);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }

    const parsed = createVaultRequestSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid vault request',
        parsed.error.issues[0]?.message ?? 'Request body failed validation.'
      );
    }

    if (!(await verifyTurnstileIfConfigured(env, parsed.data.turnstileToken, ip))) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'turnstile-failed',
        'Verification failed',
        'Bot verification could not be confirmed.'
      );
    }

    let vaultId: string;
    if (parsed.data.customSlug) {
      const existing = await env.DB.prepare('SELECT id FROM vaults WHERE id = ?')
        .bind(parsed.data.customSlug)
        .first<{ id: string }>();
      if (existing) {
        return problemResponse(
          request,
          headers,
          requestId,
          409,
          'slug-unavailable',
          'Custom URL unavailable',
          'That custom URL is already in use. Choose another name or leave it blank.'
        );
      }
      vaultId = parsed.data.customSlug;
    } else {
      vaultId = generateVaultId();
      for (let attempt = 0; attempt < 5; attempt++) {
        const collision = await env.DB.prepare('SELECT id FROM vaults WHERE id = ?')
          .bind(vaultId)
          .first<{ id: string }>();
        if (!collision) break;
        vaultId = generateVaultId();
      }
    }

    const authUser = await getAuthenticatedUser(request, env);
    const accessMode = normalizeAccessMode(parsed.data.accessMode);
    if (accessMode !== 'guest' && !authUser) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Sign-in required',
        'Sign in to create a vault with account-restricted access.'
      );
    }

    const nowMs = Date.now();
    const createdAt = new Date(nowMs).toISOString();
    let expiresAt: string;
    if (parsed.data.neverExpire === true) {
      expiresAt = NEVER_EXPIRE_ISO;
    } else if (parsed.data.expiresAt) {
      const targetMs = Date.parse(parsed.data.expiresAt);
      const minMs = nowMs + 5 * 60 * 1000;
      const maxMs = nowMs + MAX_CUSTOM_TTL_DAYS * DAY_MS + 15 * 60 * 1000;
      if (Number.isNaN(targetMs) || targetMs < minMs || targetMs > maxMs) {
        return problemResponse(
          request,
          headers,
          requestId,
          400,
          'invalid-expiration',
          'Invalid expiration date',
          `Custom expiration must be between 5 minutes and ${MAX_CUSTOM_TTL_DAYS} days from now.`
        );
      }
      expiresAt = new Date(targetMs).toISOString();
    } else {
      const ttlDays = parsed.data.ttlDays ?? 30;
      expiresAt = new Date(nowMs + ttlDays * DAY_MS).toISOString();
    }

    const dedupedEmails =
      accessMode === 'owner'
        ? Array.from(new Set((parsed.data.allowedEmails ?? []).map((e) => e.trim().toLowerCase())))
        : [];
    const uploadToken = generateOpaqueToken();

    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO vaults (id, owner_user_id, salt, manifest_iv, manifest_version, manifest_ready, edit_token_hash, total_bytes, expires_at, created_at, access_mode)
         VALUES (?, ?, ?, ?, 1, 0, ?, 0, ?, ?, ?)`
      ).bind(
        vaultId,
        authUser?.id ?? null,
        parsed.data.salt,
        parsed.data.manifestIv,
        parsed.data.editTokenHash.toLowerCase(),
        expiresAt,
        createdAt,
        accessMode
      ),
      env.DB.prepare(
        `INSERT INTO blob_tokens (token, mode, kind, vault_id, manifest_iv, is_initial_manifest, used, expires_at_ms)
         VALUES (?, 'upload', 'manifest', ?, ?, 1, 0, ?)`
      ).bind(uploadToken, vaultId, parsed.data.manifestIv, nowMs + TOKEN_TTL_MS),
      ...dedupedEmails.map((email) =>
        env.DB.prepare(
          'INSERT INTO vault_access_grants (vault_id, email, created_at) VALUES (?, ?, ?)'
        ).bind(vaultId, email, createdAt)
      ),
    ]);

    return jsonResponse(
      {
        vaultId,
        manifestUploadUrl: `/api/blob/upload/${uploadToken}`,
        manifestVersion: 1,
        expiresAt,
        accessMode,
      },
      201,
      headers
    );
  }

  // POST /api/vaults/:id/access
  const accessMatch = pathname.match(/^\/api\/vaults\/([^/]+)\/access$/);
  if (method === 'POST' && accessMatch) {
    if (!(await checkRateLimit(env, `access:${ip}`, 120, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before trying to access this vault again.'
      );
    }

    const vaultId = safeDecodeURIComponent(accessMatch[1]);
    if (!VAULT_ID_REGEX.test(vaultId)) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'No vault exists at this address.'
      );
    }

    const bodyRes = await parseJsonBody(request);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }

    const parsed = accessVaultRequestSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid request',
        'Request body failed validation.'
      );
    }

    if (!(await verifyTurnstileIfConfigured(env, parsed.data.turnstileToken, ip))) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'turnstile-failed',
        'Verification failed',
        'Bot verification could not be confirmed.'
      );
    }

    const vault = await env.DB.prepare('SELECT * FROM vaults WHERE id = ?')
      .bind(vaultId)
      .first<VaultRow>();
    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist or has expired.'
      );
    }

    const readAccess = await checkVaultReadAccess(request, env, vault);
    if (!readAccess.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        readAccess.status,
        readAccess.typeSlug,
        readAccess.title,
        readAccess.detail
      );
    }

    if (vault.manifest_ready !== 1) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'manifest-unavailable',
        'Vault incomplete',
        'This vault has not finished uploading.'
      );
    }

    const manifestHead = await env.VAULT_BUCKET.head(manifestBlobKey(vaultId));
    if (!manifestHead) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'manifest-unavailable',
        'Vault incomplete',
        'This vault has not finished uploading.'
      );
    }

    const dlToken = generateOpaqueToken();
    await env.DB.prepare(
      `INSERT INTO blob_tokens (token, mode, kind, vault_id, used, expires_at_ms)
       VALUES (?, 'download', 'manifest', ?, 0, ?)`
    )
      .bind(dlToken, vaultId, Date.now() + TOKEN_TTL_MS)
      .run();

    return jsonResponse(
      {
        vaultId: vault.id,
        salt: vault.salt,
        manifestIv: vault.manifest_iv,
        manifestVersion: vault.manifest_version,
        manifestDownloadUrl: `/api/blob/download/${dlToken}`,
        totalBytes: vault.total_bytes,
        expiresAt: vault.expires_at,
        createdAt: vault.created_at,
        accessMode: normalizeAccessMode(vault.access_mode),
      },
      200,
      headers
    );
  }

  // POST /api/vaults/:id/files/presign
  const presignMatch = pathname.match(/^\/api\/vaults\/([^/]+)\/files\/presign$/);
  if (method === 'POST' && presignMatch) {
    if (!(await checkRateLimit(env, `presign:${ip}`, 120, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before uploading more files.'
      );
    }

    const vaultId = safeDecodeURIComponent(presignMatch[1]);
    if (!VAULT_ID_REGEX.test(vaultId)) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'Vault does not exist.'
      );
    }

    const vault = await env.DB.prepare('SELECT * FROM vaults WHERE id = ?')
      .bind(vaultId)
      .first<VaultRow>();
    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist or has expired.'
      );
    }

    if (!(await verifyEditToken(request.headers.get('X-Edit-Token'), vault.edit_token_hash))) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Unauthorized edit token',
        'Valid vault authorization is required to upload files.'
      );
    }

    const bodyRes = await parseJsonBody(request);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }

    const parsed = presignFileRequestSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid file upload request',
        parsed.error.issues[0]?.message ?? 'Request failed validation.'
      );
    }

    const existingFile = await env.DB.prepare(
      'SELECT id, status FROM files WHERE id = ? AND vault_id = ?'
    )
      .bind(parsed.data.fileId, vaultId)
      .first<{ id: string; status: string }>();
    if (existingFile && existingFile.status === 'committed') {
      return problemResponse(
        request,
        headers,
        requestId,
        409,
        'file-exists',
        'File ID already exists',
        'Use a new file identifier when uploading or replacing a file.'
      );
    }

    const committedSum = await env.DB.prepare(
      "SELECT COALESCE(SUM(size_bytes), 0) AS total FROM files WHERE vault_id = ? AND status = 'committed' AND id != ?"
    )
      .bind(vaultId, parsed.data.fileId)
      .first<{ total: number }>();
    const projectedBytes = (committedSum?.total ?? 0) + parsed.data.sizeBytes;
    if (projectedBytes > MAX_VAULT_BYTES) {
      return problemResponse(
        request,
        headers,
        requestId,
        413,
        'quota-exceeded',
        'Vault storage limit reached',
        'Uploading this file would exceed the 250 MB vault storage limit.'
      );
    }

    const uploadToken = generateOpaqueToken();
    const nowMs = Date.now();
    const upsert = await env.DB.prepare(
      `INSERT INTO files (id, vault_id, size_bytes, status, created_at)
       VALUES (?, ?, ?, 'pending', ?)
       ON CONFLICT(id) DO UPDATE SET size_bytes = excluded.size_bytes, status = 'pending', created_at = excluded.created_at
       WHERE files.vault_id = excluded.vault_id AND files.status != 'committed'`
    )
      .bind(parsed.data.fileId, vaultId, parsed.data.sizeBytes, new Date(nowMs).toISOString())
      .run();
    if ((upsert.meta.changes ?? 0) === 0) {
      return problemResponse(
        request,
        headers,
        requestId,
        409,
        'file-exists',
        'File ID already exists',
        'Use a new file identifier when uploading or replacing a file.'
      );
    }

    await env.DB.prepare(
      `INSERT INTO blob_tokens (token, mode, kind, vault_id, file_id, expected_size_bytes, used, expires_at_ms)
       VALUES (?, 'upload', 'file', ?, ?, ?, 0, ?)`
    )
      .bind(uploadToken, vaultId, parsed.data.fileId, parsed.data.sizeBytes, nowMs + TOKEN_TTL_MS)
      .run();

    return jsonResponse(
      {
        fileId: parsed.data.fileId,
        uploadUrl: `/api/blob/upload/${uploadToken}`,
        maxBytes: MAX_ENCRYPTED_FILE_BYTES,
      },
      201,
      headers
    );
  }

  // PUT /api/vaults/:id/manifest
  const manifestMatch = pathname.match(/^\/api\/vaults\/([^/]+)\/manifest$/);
  if (method === 'PUT' && manifestMatch) {
    if (!(await checkRateLimit(env, `manifest:${ip}`, 120, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before updating the manifest again.'
      );
    }

    const vaultId = safeDecodeURIComponent(manifestMatch[1]);
    if (!VAULT_ID_REGEX.test(vaultId)) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'Vault does not exist.'
      );
    }

    const vault = await env.DB.prepare('SELECT * FROM vaults WHERE id = ?')
      .bind(vaultId)
      .first<VaultRow>();
    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist or has expired.'
      );
    }

    if (!(await verifyEditToken(request.headers.get('X-Edit-Token'), vault.edit_token_hash))) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Unauthorized edit token',
        'Valid vault authorization is required to update the manifest.'
      );
    }

    const bodyRes = await parseJsonBody(request);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }

    const parsed = commitManifestRequestSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid manifest update',
        parsed.error.issues[0]?.message ?? 'Request failed validation.'
      );
    }

    if (vault.manifest_version !== parsed.data.expectedVersion) {
      return problemResponse(
        request,
        headers,
        requestId,
        409,
        'version-conflict',
        'Vault was modified elsewhere',
        'Reload the vault to fetch the latest file list before saving changes.'
      );
    }

    const fileRows =
      (
        await env.DB.prepare('SELECT * FROM files WHERE vault_id = ?')
          .bind(vaultId)
          .all<FileRow>()
      ).results ?? [];

    const removedSet = new Set(parsed.data.removedFileIds);
    const committedSet = new Set(parsed.data.committedFileIds);

    let projectedTotal = 0;
    for (const row of fileRows) {
      if (removedSet.has(row.id)) continue;
      if (row.status === 'committed') {
        projectedTotal += row.size_bytes;
      } else if (committedSet.has(row.id)) {
        const head = await env.VAULT_BUCKET.head(fileBlobKey(vaultId, row.id));
        if (head) projectedTotal += row.size_bytes;
      }
    }

    if (projectedTotal > MAX_VAULT_BYTES) {
      return problemResponse(
        request,
        headers,
        requestId,
        413,
        'quota-exceeded',
        'Vault storage limit reached',
        'Total encrypted size exceeds the 250 MB limit.'
      );
    }

    const uploadToken = generateOpaqueToken();
    await env.DB.prepare(
      `INSERT INTO blob_tokens (token, mode, kind, vault_id, manifest_iv, base_version, committed_file_ids, removed_file_ids, is_initial_manifest, used, expires_at_ms)
       VALUES (?, 'upload', 'manifest', ?, ?, ?, ?, ?, 0, 0, ?)`
    )
      .bind(
        uploadToken,
        vaultId,
        parsed.data.manifestIv,
        parsed.data.expectedVersion,
        JSON.stringify(parsed.data.committedFileIds),
        JSON.stringify(parsed.data.removedFileIds),
        Date.now() + TOKEN_TTL_MS
      )
      .run();

    return jsonResponse(
      {
        manifestUploadUrl: `/api/blob/upload/${uploadToken}`,
        manifestVersion: vault.manifest_version + 1,
        totalBytes: projectedTotal,
      },
      200,
      headers
    );
  }

  // GET /api/vaults/:id/files/:fileId
  const fileMatch = pathname.match(/^\/api\/vaults\/([^/]+)\/files\/([^/]+)$/);
  if (method === 'GET' && fileMatch) {
    if (!(await checkRateLimit(env, `file-dl:${ip}`, 240, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before requesting more downloads.'
      );
    }

    const vaultId = safeDecodeURIComponent(fileMatch[1]);
    const fileId = safeDecodeURIComponent(fileMatch[2]);
    if (!VAULT_ID_REGEX.test(vaultId) || !FILE_ID_REGEX.test(fileId)) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'file-not-found',
        'File not found',
        'The requested encrypted file was not found.'
      );
    }

    const vault = await env.DB.prepare(
      'SELECT id, owner_user_id, expires_at, access_mode FROM vaults WHERE id = ?'
    )
      .bind(vaultId)
      .first<{ id: string; owner_user_id: string | null; expires_at: string; access_mode?: string }>();
    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist or has expired.'
      );
    }

    const readAccess = await checkVaultReadAccess(request, env, vault);
    if (!readAccess.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        readAccess.status,
        readAccess.typeSlug,
        readAccess.title,
        readAccess.detail
      );
    }

    const meta = await env.DB.prepare(
      "SELECT id, size_bytes FROM files WHERE id = ? AND vault_id = ? AND status = 'committed'"
    )
      .bind(fileId, vaultId)
      .first<{ id: string; size_bytes: number }>();
    if (!meta) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'file-not-found',
        'File not found',
        'The requested encrypted file was not found.'
      );
    }

    const head = await env.VAULT_BUCKET.head(fileBlobKey(vaultId, fileId));
    if (!head) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'file-not-found',
        'File not found',
        'The requested encrypted file was not found.'
      );
    }

    const dlToken = generateOpaqueToken();
    await env.DB.prepare(
      `INSERT INTO blob_tokens (token, mode, kind, vault_id, file_id, used, expires_at_ms)
       VALUES (?, 'download', 'file', ?, ?, 0, ?)`
    )
      .bind(dlToken, vaultId, fileId, Date.now() + TOKEN_TTL_MS)
      .run();

    return jsonResponse(
      {
        fileId: meta.id,
        downloadUrl: `/api/blob/download/${dlToken}`,
        sizeBytes: meta.size_bytes,
      },
      200,
      headers
    );
  }

  // DELETE /api/vaults/:id/files/:fileId
  if (method === 'DELETE' && fileMatch) {
    if (!(await checkRateLimit(env, `file-delete:${ip}`, 60, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before deleting more files.'
      );
    }

    const vaultId = safeDecodeURIComponent(fileMatch[1]);
    const fileId = safeDecodeURIComponent(fileMatch[2]);
    if (!VAULT_ID_REGEX.test(vaultId) || !FILE_ID_REGEX.test(fileId)) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'file-not-found',
        'File not found',
        'File does not exist.'
      );
    }

    const vault = await env.DB.prepare('SELECT * FROM vaults WHERE id = ?')
      .bind(vaultId)
      .first<VaultRow>();
    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist or has expired.'
      );
    }

    if (!(await verifyEditToken(request.headers.get('X-Edit-Token'), vault.edit_token_hash))) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Unauthorized edit token',
        'Valid vault authorization is required to delete files.'
      );
    }

    const rawExpected = url.searchParams.get('expectedVersion');
    const expectedVersion = rawExpected && /^\d+$/.test(rawExpected) ? Number(rawExpected) : NaN;
    if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Missing expectedVersion',
        'Provide expectedVersion to safely delete a file with optimistic locking.'
      );
    }
    if (vault.manifest_version !== expectedVersion) {
      return problemResponse(
        request,
        headers,
        requestId,
        409,
        'version-conflict',
        'Vault was modified elsewhere',
        'Reload the vault to fetch the latest file list before deleting files.'
      );
    }

    const existing = await env.DB.prepare('SELECT id FROM files WHERE id = ? AND vault_id = ?')
      .bind(fileId, vaultId)
      .first<{ id: string }>();
    if (!existing) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'file-not-found',
        'File not found',
        'File does not exist.'
      );
    }

    const bumped = await env.DB.prepare(
      'UPDATE vaults SET manifest_version = manifest_version + 1 WHERE id = ? AND manifest_version = ?'
    )
      .bind(vaultId, expectedVersion)
      .run();
    if ((bumped.meta.changes ?? 0) === 0) {
      return problemResponse(
        request,
        headers,
        requestId,
        409,
        'version-conflict',
        'Vault was modified elsewhere',
        'Reload the vault to fetch the latest file list before deleting files.'
      );
    }

    await env.VAULT_BUCKET.delete(fileBlobKey(vaultId, fileId));
    await env.DB.batch([
      env.DB.prepare('DELETE FROM files WHERE id = ? AND vault_id = ?').bind(fileId, vaultId),
      env.DB.prepare(
        "UPDATE vaults SET total_bytes = COALESCE((SELECT SUM(size_bytes) FROM files WHERE vault_id = ? AND status = 'committed'), 0) WHERE id = ?"
      ).bind(vaultId, vaultId),
    ]);

    return new Response(null, { status: 204, headers });
  }

  // POST /api/vaults/:id/report
  const reportMatch = pathname.match(/^\/api\/vaults\/([^/]+)\/report$/);
  if (method === 'POST' && reportMatch) {
    if (!(await checkRateLimit(env, `report:${ip}`, 10, 60 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many reports',
        'Please wait before submitting another report.'
      );
    }

    const vaultId = safeDecodeURIComponent(reportMatch[1]);
    const vault = VAULT_ID_REGEX.test(vaultId)
      ? await env.DB.prepare('SELECT id, expires_at FROM vaults WHERE id = ?')
          .bind(vaultId)
          .first<{ id: string; expires_at: string }>()
      : null;
    if (!vault || isExpired(vault.expires_at)) {
      if (vault) await purgeVault(env, vault.id);
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'Vault does not exist.'
      );
    }

    const bodyRes = await parseJsonBody(request);
    if (!bodyRes.ok) {
      return problemResponse(
        request,
        headers,
        requestId,
        bodyRes.status,
        bodyRes.status === 413 ? 'payload-too-large' : 'invalid-json',
        bodyRes.title,
        bodyRes.detail
      );
    }

    const parsed = reportVaultRequestSchema.safeParse(bodyRes.data);
    if (!parsed.success) {
      return problemResponse(
        request,
        headers,
        requestId,
        400,
        'invalid-request',
        'Invalid report',
        parsed.error.issues[0]?.message ?? 'Report failed validation.'
      );
    }

    await env.DB.prepare(
      'INSERT INTO abuse_reports (id, vault_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?)'
    )
      .bind(
        crypto.randomUUID(),
        vaultId,
        parsed.data.reason,
        parsed.data.note ?? null,
        new Date().toISOString()
      )
      .run();

    return jsonResponse({ ok: true }, 201, headers);
  }

  // DELETE /api/vaults/:id
  const vaultMatch = pathname.match(/^\/api\/vaults\/([^/]+)$/);
  if (method === 'DELETE' && vaultMatch) {
    if (!(await checkRateLimit(env, `vault-delete:${ip}`, 30, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before deleting another vault.'
      );
    }

    const vaultId = safeDecodeURIComponent(vaultMatch[1]);
    if (!VAULT_ID_REGEX.test(vaultId)) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'Vault does not exist.'
      );
    }

    const vault = await env.DB.prepare('SELECT id, owner_user_id, edit_token_hash FROM vaults WHERE id = ?')
      .bind(vaultId)
      .first<{ id: string; owner_user_id: string | null; edit_token_hash: string }>();
    if (!vault) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'This vault does not exist or has already been deleted.'
      );
    }

    const editTokenOk = await verifyEditToken(
      request.headers.get('X-Edit-Token'),
      vault.edit_token_hash
    );
    let ownerOk = false;
    if (!editTokenOk && vault.owner_user_id) {
      const originMismatch = Boolean(allowedOrigin && origin && origin !== allowedOrigin);
      if (!originMismatch) {
        const authUser = await getAuthenticatedUser(request, env);
        ownerOk = authUser !== null && authUser.id === vault.owner_user_id;
      }
    }

    if (!editTokenOk && !ownerOk) {
      return problemResponse(
        request,
        headers,
        requestId,
        403,
        'forbidden',
        'Unauthorized edit token',
        'Valid vault authorization is required to delete this vault.'
      );
    }

    await purgeVault(env, vaultId);
    return new Response(null, { status: 204, headers });
  }

  // DELETE /api/admin/vaults/:id
  const adminMatch = pathname.match(/^\/api\/admin\/vaults\/([^/]+)$/);
  if (method === 'DELETE' && adminMatch) {
    if (!(await checkRateLimit(env, `admin-delete:${ip}`, 10, 15 * 60 * 1000))) {
      return problemResponse(
        request,
        headers,
        requestId,
        429,
        'rate-limited',
        'Too many requests',
        'Please wait before trying again.'
      );
    }

    const configuredKey = env.ADMIN_API_KEY?.trim();
    if (!configuredKey) {
      return problemResponse(
        request,
        headers,
        requestId,
        503,
        'admin-unconfigured',
        'Admin endpoint disabled',
        'ADMIN_API_KEY is not configured on the server.'
      );
    }

    const auth = request.headers.get('Authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    const [expectedHash, providedHash] = await Promise.all([
      sha256Hex(configuredKey),
      sha256Hex(token),
    ]);
    if (!token || !constantTimeHexEqual(providedHash, expectedHash)) {
      return problemResponse(
        request,
        headers,
        requestId,
        401,
        'unauthorized',
        'Unauthorized',
        'Invalid admin credentials.'
      );
    }

    const vaultId = safeDecodeURIComponent(adminMatch[1]);
    if (!VAULT_ID_REGEX.test(vaultId) || !(await purgeVault(env, vaultId))) {
      return problemResponse(
        request,
        headers,
        requestId,
        404,
        'vault-not-found',
        'Vault not found',
        'Vault does not exist.'
      );
    }

    return new Response(null, { status: 204, headers });
  }

  return problemResponse(
    request,
    headers,
    requestId,
    404,
    'not-found',
    'Endpoint not found',
    `No API route matches ${method} ${redactPath(pathname)}.`
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const start = Date.now();
    const requestId = `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const origin = request.headers.get('Origin');
    const headers = baseSecurityHeaders(env, requestId, origin);

    try {
      const response = await handleRequest(request, env, headers, requestId);
      logRequest(request, response.status, Date.now() - start, requestId);
      return response;
    } catch (err) {
      console.error(
        JSON.stringify({
          level: 'error',
          requestId,
          message: err instanceof Error ? err.message : 'Unexpected worker error',
          ts: new Date().toISOString(),
        })
      );
      const response = problemResponse(
        request,
        headers,
        requestId,
        500,
        'internal-error',
        'Server error',
        'An unexpected error occurred.'
      );
      logRequest(request, response.status, Date.now() - start, requestId);
      return response;
    }
  },

  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runScheduledCleanup(env).then((stats) => {
        console.log(
          JSON.stringify({
            level: 'info',
            event: 'scheduled_cleanup_complete',
            ...stats,
            ts: new Date().toISOString(),
          })
        );
      })
    );
  },
} satisfies ExportedHandler<Env>;
