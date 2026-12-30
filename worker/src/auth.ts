import { constantTimeHexEqual, generateOpaqueToken, sha256Hex } from './crypto';
import type { Env } from './env';

export const SESSION_COOKIE_NAME = 'vl_session';
export const OAUTH_COOKIE_NAME = 'vl_oauth';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;
const OAUTH_STATE_TTL_SECONDS = 600;
const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_ENDPOINT = 'https://openidconnect.googleapis.com/v1/userinfo';

export interface AuthUserRow {
  id: string;
  email: string;
  created_at: string;
}

export function isGoogleOAuthConfigured(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim());
}

export function getGoogleRedirectUri(request: Request, env: Env): string {
  const explicit = env.GOOGLE_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  return `${new URL(request.url).origin}/api/auth/google/callback`;
}

export function getAppBaseUrl(request: Request, env: Env): string {
  const raw = env.APP_URL?.trim();
  if (raw) {
    try {
      return new URL(raw).origin;
    } catch {
      // fall through
    }
  }
  return new URL(request.url).origin;
}

export function parseCookies(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const rawVal = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      map.set(key, decodeURIComponent(rawVal));
    } catch {
      map.set(key, rawVal);
    }
  }
  return map;
}

function cookieSecurityAttrs(request: Request, env: Env, maxAgeSeconds: number): string {
  const reqUrl = new URL(request.url);
  const isSecure = reqUrl.protocol === 'https:' || env.ENVIRONMENT === 'production';
  const appOrigin = getAppBaseUrl(request, env);
  const isCrossOrigin = appOrigin !== reqUrl.origin;
  const sameSite = isCrossOrigin && isSecure ? 'None' : 'Lax';

  const attrs = ['HttpOnly', 'Path=/', `Max-Age=${maxAgeSeconds}`, `SameSite=${sameSite}`];
  if (isSecure) {
    attrs.push('Secure');
  }
  return attrs.join('; ');
}

export function buildSetCookie(
  request: Request,
  env: Env,
  name: string,
  value: string,
  maxAgeSeconds: number
): string {
  return `${name}=${encodeURIComponent(value)}; ${cookieSecurityAttrs(request, env, maxAgeSeconds)}`;
}

export function buildClearCookie(request: Request, env: Env, name: string): string {
  return `${name}=; ${cookieSecurityAttrs(request, env, 0)}`;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function generatePkceChallenge(verifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToBase64Url(new Uint8Array(digest));
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email');
  url.searchParams.set('state', params.state);
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

export function buildOAuthStateCookie(
  request: Request,
  env: Env,
  state: string,
  codeVerifier: string
): string {
  const payload = `${state}.${codeVerifier}`;
  return buildSetCookie(request, env, OAUTH_COOKIE_NAME, payload, OAUTH_STATE_TTL_SECONDS);
}

export function parseOAuthStateCookie(
  request: Request
): { state: string; codeVerifier: string } | null {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const raw = cookies.get(OAUTH_COOKIE_NAME);
  if (!raw) return null;
  const dot = raw.indexOf('.');
  if (dot <= 0 || dot >= raw.length - 1) return null;
  return {
    state: raw.slice(0, dot),
    codeVerifier: raw.slice(dot + 1),
  };
}

export function verifyOAuthState(expectedState: string, actualState: string | null): boolean {
  if (!actualState || !expectedState) return false;
  return constantTimeHexEqual(expectedState, actualState);
}

export async function getAuthenticatedUser(
  request: Request,
  env: Env
): Promise<AuthUserRow | null> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const rawToken = cookies.get(SESSION_COOKIE_NAME);
  if (!rawToken || rawToken.length < 16) {
    return null;
  }
  const sessionIdHash = await sha256Hex(rawToken);
  const nowIso = new Date().toISOString();
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.created_at
     FROM sessions s
     INNER JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ?`
  )
    .bind(sessionIdHash, nowIso)
    .first<AuthUserRow>();

  return row ?? null;
}

export async function createSessionCookie(
  request: Request,
  env: Env,
  userId: string
): Promise<string> {
  const rawToken = generateOpaqueToken();
  const sessionIdHash = await sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();

  await env.DB.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
    .bind(sessionIdHash, userId, expiresAt)
    .run();

  return buildSetCookie(request, env, SESSION_COOKIE_NAME, rawToken, SESSION_TTL_SECONDS);
}

export async function destroySession(request: Request, env: Env): Promise<string> {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const rawToken = cookies.get(SESSION_COOKIE_NAME);
  if (rawToken && rawToken.length >= 16) {
    const sessionIdHash = await sha256Hex(rawToken);
    await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionIdHash).run();
  }
  return buildClearCookie(request, env, SESSION_COOKIE_NAME);
}

export async function upsertGoogleUser(
  env: Env,
  googleSub: string,
  email: string
): Promise<AuthUserRow> {
  const existing = await env.DB.prepare(
    'SELECT id, email, created_at FROM users WHERE google_sub = ?'
  )
    .bind(googleSub)
    .first<AuthUserRow>();

  if (existing) {
    if (existing.email !== email) {
      await env.DB.prepare('UPDATE users SET email = ? WHERE id = ?').bind(email, existing.id).run();
      return { ...existing, email };
    }
    return existing;
  }

  // Link to an existing account with the same verified email (e.g. GitHub / Email user)
  const byEmail = await env.DB.prepare(
    'SELECT id, email, created_at FROM users WHERE LOWER(email) = LOWER(?)'
  )
    .bind(email)
    .first<AuthUserRow>();
  if (byEmail) {
    try {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO auth_identities (id, user_id, provider, provider_user_id, email, created_at)
         VALUES (?, ?, 'google', ?, ?, ?)`
      )
        .bind(`google:${googleSub}`, byEmail.id, googleSub, email.toLowerCase(), new Date().toISOString())
        .run();
    } catch {
      // Graceful fallback if migration 0002 is pending
    }
    return byEmail;
  }

  const userId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO users (id, google_sub, email, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(userId, googleSub, email, createdAt)
    .run();

  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO auth_identities (id, user_id, provider, provider_user_id, email, created_at)
       VALUES (?, ?, 'google', ?, ?, ?)`
    )
      .bind(`google:${userId}`, userId, googleSub, email.toLowerCase(), createdAt)
      .run();
  } catch {
    // Graceful fallback if migration 0002 is pending
  }

  return { id: userId, email, created_at: createdAt };
}

export async function exchangeGoogleCodeForProfile(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<{ sub: string; email: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: params.clientId,
        client_secret: params.clientSecret,
        code: params.code,
        code_verifier: params.codeVerifier,
        grant_type: 'authorization_code',
        redirect_uri: params.redirectUri,
      }),
      signal: controller.signal,
    });
    if (!tokenRes.ok) return null;
    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) return null;

    const userRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: controller.signal,
    });
    if (!userRes.ok) return null;
    const profile = (await userRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
    };
    if (!profile.sub || !profile.email || profile.email_verified !== true) {
      return null;
    }
    return { sub: profile.sub, email: profile.email };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// --- Multi-Provider Conflict-Free Auth (GitHub OAuth + Email Magic Link) ---

export const GITHUB_OAUTH_COOKIE_NAME = 'vl_oauth_gh';
const GITHUB_AUTH_ENDPOINT = 'https://github.com/login/oauth/authorize';
const GITHUB_TOKEN_ENDPOINT = 'https://github.com/login/oauth/access_token';
const GITHUB_USER_ENDPOINT = 'https://api.github.com/user';
const GITHUB_EMAILS_ENDPOINT = 'https://api.github.com/user/emails';
const EMAIL_TOKEN_TTL_MS = 15 * 60 * 1000;

export function isGitHubOAuthConfigured(env: Env): boolean {
  return Boolean(env.GITHUB_CLIENT_ID?.trim() && env.GITHUB_CLIENT_SECRET?.trim());
}

export function getGitHubRedirectUri(request: Request, env: Env): string {
  const explicit = env.GITHUB_REDIRECT_URI?.trim();
  if (explicit) return explicit;
  return `${new URL(request.url).origin}/api/auth/github/callback`;
}

export function buildGitHubAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(GITHUB_AUTH_ENDPOINT);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('scope', 'read:user user:email');
  url.searchParams.set('state', params.state);
  return url.toString();
}

export function buildGitHubOAuthStateCookie(
  request: Request,
  env: Env,
  state: string
): string {
  return buildSetCookie(request, env, GITHUB_OAUTH_COOKIE_NAME, state, OAUTH_STATE_TTL_SECONDS);
}

export function parseGitHubOAuthStateCookie(request: Request): string | null {
  const cookies = parseCookies(request.headers.get('Cookie'));
  return cookies.get(GITHUB_OAUTH_COOKIE_NAME) ?? null;
}

export async function exchangeGitHubCodeForProfile(params: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<{ id: string; email: string } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const tokenRes = await fetch(GITHUB_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: params.clientId,
        client_secret: params.clientSecret,
        code: params.code,
        redirect_uri: params.redirectUri,
      }),
      signal: controller.signal,
    });
    if (!tokenRes.ok) return null;
    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) return null;

    const authHeaders = {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'VaultLink-Auth',
    };

    const [userRes, emailsRes] = await Promise.all([
      fetch(GITHUB_USER_ENDPOINT, { headers: authHeaders, signal: controller.signal }),
      fetch(GITHUB_EMAILS_ENDPOINT, { headers: authHeaders, signal: controller.signal }),
    ]);
    if (!userRes.ok || !emailsRes.ok) return null;

    const userJson = (await userRes.json()) as { id?: number | string };
    const emailsJson = (await emailsRes.json()) as Array<{
      email?: string;
      primary?: boolean;
      verified?: boolean;
    }>;
    if (!userJson.id || !Array.isArray(emailsJson)) return null;

    const verifiedPrimary = emailsJson.find((e) => e.primary && e.verified && e.email);
    const verifiedAny = emailsJson.find((e) => e.verified && e.email);
    const chosen = verifiedPrimary ?? verifiedAny;
    if (!chosen?.email) return null;

    return {
      id: String(userJson.id),
      email: chosen.email.trim().toLowerCase(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function isEmailAuthConfigured(env: Env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim() && env.AUTH_EMAIL_FROM?.trim());
}

export async function createEmailLoginToken(env: Env, rawEmail: string): Promise<string> {
  const email = rawEmail.trim().toLowerCase();
  const rawToken = generateOpaqueToken();
  const tokenHash = await sha256Hex(rawToken);
  const expiresAtMs = Date.now() + EMAIL_TOKEN_TTL_MS;

  await env.DB.prepare(
    'INSERT INTO email_login_tokens (token_hash, email, expires_at_ms, used, created_at) VALUES (?, ?, ?, 0, ?)'
  )
    .bind(tokenHash, email, expiresAtMs, new Date().toISOString())
    .run();

  return rawToken;
}

export async function consumeEmailLoginToken(
  env: Env,
  rawToken: string
): Promise<string | null> {
  if (!rawToken || rawToken.length < 16) return null;
  const tokenHash = await sha256Hex(rawToken);
  const nowMs = Date.now();
  const row = await env.DB.prepare(
    'SELECT token_hash, email, expires_at_ms, used FROM email_login_tokens WHERE token_hash = ?'
  )
    .bind(tokenHash)
    .first<{ token_hash: string; email: string; expires_at_ms: number; used: number }>();

  if (!row || row.used === 1 || row.expires_at_ms <= nowMs) {
    return null;
  }

  const claimed = await env.DB.prepare(
    'UPDATE email_login_tokens SET used = 1 WHERE token_hash = ? AND used = 0 AND expires_at_ms > ?'
  )
    .bind(tokenHash, nowMs)
    .run();

  if ((claimed.meta.changes ?? 0) === 0) {
    return null;
  }

  return row.email.trim().toLowerCase();
}

export async function sendMagicLinkEmail(params: {
  apiKey: string;
  from: string;
  to: string;
  verifyUrl: string;
}): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: params.from,
        to: [params.to],
        subject: 'Sign in to VaultLink',
        text: [
          'Use the link below to sign in to your VaultLink dashboard.',
          '',
          params.verifyUrl,
          '',
          'This link expires in 15 minutes and can only be used once.',
          'VaultLink stays zero-knowledge: passphrases and filenames are never stored on our servers.',
          '',
          'If you did not request this email, you can safely ignore it.',
        ].join('\n'),
      }),
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Conflict-free account upsert across Google, GitHub, and Email magic link.
 * Looks up existing identity first, then links by verified email to prevent duplicate accounts.
 */
export async function upsertIdentityUser(
  env: Env,
  provider: 'google' | 'github' | 'email',
  providerUserId: string,
  rawEmail: string
): Promise<AuthUserRow> {
  const email = rawEmail.trim().toLowerCase();

  // 1. Check exact identity link
  const byIdentity = await env.DB.prepare(
    `SELECT u.id, u.email, u.created_at
     FROM auth_identities ai
     INNER JOIN users u ON u.id = ai.user_id
     WHERE ai.provider = ? AND ai.provider_user_id = ?`
  )
    .bind(provider, providerUserId)
    .first<AuthUserRow>();

  if (byIdentity) {
    if (byIdentity.email.toLowerCase() !== email) {
      await env.DB.prepare('UPDATE users SET email = ? WHERE id = ?')
        .bind(email, byIdentity.id)
        .run();
      return { ...byIdentity, email };
    }
    return byIdentity;
  }

  // 2. Legacy Google lookup (backward compatibility)
  if (provider === 'google') {
    const byGoogleSub = await env.DB.prepare(
      'SELECT id, email, created_at FROM users WHERE google_sub = ?'
    )
      .bind(providerUserId)
      .first<AuthUserRow>();
    if (byGoogleSub) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO auth_identities (id, user_id, provider, provider_user_id, email, created_at)
         VALUES (?, ?, 'google', ?, ?, ?)`
      )
        .bind(`google:${byGoogleSub.id}`, byGoogleSub.id, providerUserId, email, new Date().toISOString())
        .run();
      return byGoogleSub;
    }
  }

  // 3. Link to existing account by verified email (prevents duplicate accounts across providers)
  const byEmail = await env.DB.prepare(
    'SELECT id, email, created_at FROM users WHERE LOWER(email) = LOWER(?)'
  )
    .bind(email)
    .first<AuthUserRow>();

  if (byEmail) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO auth_identities (id, user_id, provider, provider_user_id, email, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(`${provider}:${providerUserId}`, byEmail.id, provider, providerUserId, email, new Date().toISOString())
      .run();
    return byEmail;
  }

  // 4. Create new user + identity atomically (synthetic namespaced google_sub avoids NOT NULL constraint)
  const userId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const legacySub =
    provider === 'google'
      ? providerUserId
      : `${provider}:${provider === 'email' ? await sha256Hex(email) : providerUserId}`;

  await env.DB.batch([
    env.DB.prepare(
      'INSERT INTO users (id, google_sub, email, created_at) VALUES (?, ?, ?, ?)'
    ).bind(userId, legacySub, email, createdAt),
    env.DB.prepare(
      `INSERT INTO auth_identities (id, user_id, provider, provider_user_id, email, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(`${provider}:${providerUserId}`, userId, provider, providerUserId, email, createdAt),
  ]);

  return { id: userId, email, created_at: createdAt };
}

export async function listUserAuthProviders(
  env: Env,
  userId: string
): Promise<Array<'google' | 'github' | 'email' | 'passkey'>> {
  const providers = new Set<'google' | 'github' | 'email' | 'passkey'>();
  try {
    const idRows = await env.DB.prepare(
      'SELECT DISTINCT provider FROM auth_identities WHERE user_id = ?'
    )
      .bind(userId)
      .all<{ provider: string }>();
    for (const row of idRows.results ?? []) {
      if (row.provider === 'google' || row.provider === 'github' || row.provider === 'email') {
        providers.add(row.provider);
      }
    }
    const pkCount = await env.DB.prepare(
      'SELECT COUNT(*) AS count FROM webauthn_credentials WHERE user_id = ?'
    )
      .bind(userId)
      .first<{ count: number }>();
    if ((pkCount?.count ?? 0) > 0) {
      providers.add('passkey');
    }
  } catch {
    // Graceful fallback if migration 0002 has not been applied yet
  }
  return Array.from(providers);
}
