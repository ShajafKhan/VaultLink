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

  const userId = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await env.DB.prepare(
    'INSERT INTO users (id, google_sub, email, created_at) VALUES (?, ?, ?, ?)'
  )
    .bind(userId, googleSub, email, createdAt)
    .run();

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
