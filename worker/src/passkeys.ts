import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticatorTransport,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
  type AuthenticationResponseJSON,
} from '@simplewebauthn/server';
import type { AuthUserRow } from './auth';
import { getAppBaseUrl } from './auth';
import type { Env } from './env';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const RP_NAME = 'VaultLink';

export interface PasskeyRow {
  credential_id: string;
  user_id: string;
  public_key: string;
  counter: number;
  device_type: string;
  backed_up: number;
  transports: string | null;
  label: string;
  created_at: string;
  last_used_at: string | null;
}

export function getPasskeyRpConfig(
  request: Request,
  env: Env
): { rpID: string; expectedOrigin: string } {
  const appOrigin = getAppBaseUrl(request, env);
  const expectedOrigin = env.WEBAUTHN_ORIGIN?.trim() || appOrigin;
  let rpID = env.WEBAUTHN_RP_ID?.trim();
  if (!rpID) {
    try {
      rpID = new URL(expectedOrigin).hostname;
    } catch {
      rpID = new URL(request.url).hostname;
    }
  }
  return { rpID, expectedOrigin };
}

export function isPasskeysEnabled(request: Request, env: Env): boolean {
  try {
    const { expectedOrigin } = getPasskeyRpConfig(request, env);
    const url = new URL(expectedOrigin);
    return (
      url.protocol === 'https:' ||
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1'
    );
  } catch {
    return false;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const buf = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function parseTransports(raw: string | null): AuthenticatorTransport[] | undefined {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? (parsed.filter((v): v is string => typeof v === 'string') as AuthenticatorTransport[])
      : undefined;
  } catch {
    return undefined;
  }
}

async function storeChallenge(
  env: Env,
  challenge: string,
  kind: 'register' | 'authenticate',
  userId: string | null
): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO webauthn_challenges (id, challenge, kind, user_id, expires_at_ms, used) VALUES (?, ?, ?, ?, ?, 0)'
  )
    .bind(id, challenge, kind, userId, Date.now() + CHALLENGE_TTL_MS)
    .run();
  return id;
}

async function consumeChallenge(
  env: Env,
  challengeId: string,
  kind: 'register' | 'authenticate',
  expectedUserId: string | null
): Promise<string | null> {
  const row = await env.DB.prepare(
    'SELECT id, challenge, kind, user_id, expires_at_ms, used FROM webauthn_challenges WHERE id = ?'
  )
    .bind(challengeId)
    .first<{
      id: string;
      challenge: string;
      kind: string;
      user_id: string | null;
      expires_at_ms: number;
      used: number;
    }>();

  if (
    !row ||
    row.used === 1 ||
    row.kind !== kind ||
    row.expires_at_ms <= Date.now() ||
    (expectedUserId !== null && row.user_id !== expectedUserId)
  ) {
    return null;
  }

  const claimed = await env.DB.prepare(
    'UPDATE webauthn_challenges SET used = 1 WHERE id = ? AND used = 0 AND expires_at_ms > ?'
  )
    .bind(challengeId, Date.now())
    .run();
  if ((claimed.meta.changes ?? 0) === 0) return null;

  return row.challenge;
}

export async function createPasskeyRegistrationOptions(
  request: Request,
  env: Env,
  user: AuthUserRow
): Promise<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }> {
  const { rpID } = getPasskeyRpConfig(request, env);
  const existing = (
    await env.DB.prepare('SELECT credential_id, transports FROM webauthn_credentials WHERE user_id = ?')
      .bind(user.id)
      .all<{ credential_id: string; transports: string | null }>()
  ).results ?? [];

  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userID: new TextEncoder().encode(user.id),
    userName: user.email,
    userDisplayName: user.email,
    attestationType: 'none',
    excludeCredentials: existing.map((cred) => ({
      id: cred.credential_id,
      transports: parseTransports(cred.transports),
    })),
    authenticatorSelection: {
      residentKey: 'required',
      userVerification: 'preferred',
    },
    supportedAlgorithmIDs: [-8, -7, -257],
  });

  const challengeId = await storeChallenge(env, options.challenge, 'register', user.id);
  return { challengeId, options };
}

export async function verifyAndSavePasskeyRegistration(params: {
  request: Request;
  env: Env;
  user: AuthUserRow;
  challengeId: string;
  response: RegistrationResponseJSON;
  label: string;
}): Promise<{ ok: true; passkey: { id: string; label: string; deviceType: string; backedUp: boolean; createdAt: string; lastUsedAt: null } } | { ok: false; detail: string }> {
  const expectedChallenge = await consumeChallenge(
    params.env,
    params.challengeId,
    'register',
    params.user.id
  );
  if (!expectedChallenge) {
    return { ok: false, detail: 'Passkey registration challenge expired. Please try again.' };
  }

  const { rpID, expectedOrigin } = getPasskeyRpConfig(params.request, params.env);
  let verification;
  try {
    verification = await verifyRegistrationResponse({
      response: params.response,
      expectedChallenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: false,
    });
  } catch {
    return { ok: false, detail: 'Could not verify passkey registration response.' };
  }

  if (!verification.verified || !verification.registrationInfo) {
    return { ok: false, detail: 'Passkey registration was not verified.' };
  }

  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
  const createdAt = new Date().toISOString();
  const transportsJson =
    credential.transports && credential.transports.length > 0
      ? JSON.stringify(credential.transports)
      : null;

  await params.env.DB.prepare(
    `INSERT INTO webauthn_credentials
       (credential_id, user_id, public_key, counter, device_type, backed_up, transports, label, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      credential.id,
      params.user.id,
      bytesToBase64Url(credential.publicKey),
      credential.counter,
      credentialDeviceType,
      credentialBackedUp ? 1 : 0,
      transportsJson,
      params.label,
      createdAt
    )
    .run();

  return {
    ok: true,
    passkey: {
      id: credential.id,
      label: params.label,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      createdAt,
      lastUsedAt: null,
    },
  };
}

export async function createPasskeyAuthOptions(
  request: Request,
  env: Env
): Promise<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }> {
  const { rpID } = getPasskeyRpConfig(request, env);
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: 'preferred',
  });
  const challengeId = await storeChallenge(env, options.challenge, 'authenticate', null);
  return { challengeId, options };
}

export async function verifyPasskeyAuthentication(params: {
  request: Request;
  env: Env;
  challengeId: string;
  response: AuthenticationResponseJSON;
}): Promise<{ ok: true; user: AuthUserRow } | { ok: false; detail: string }> {
  const expectedChallenge = await consumeChallenge(
    params.env,
    params.challengeId,
    'authenticate',
    null
  );
  if (!expectedChallenge) {
    return { ok: false, detail: 'Passkey sign-in challenge expired. Please try again.' };
  }

  const credRow = await params.env.DB.prepare(
    'SELECT * FROM webauthn_credentials WHERE credential_id = ?'
  )
    .bind(params.response.id)
    .first<PasskeyRow>();

  if (!credRow) {
    return { ok: false, detail: 'Passkey not recognized for any VaultLink account.' };
  }

  const user = await params.env.DB.prepare('SELECT id, email, created_at FROM users WHERE id = ?')
    .bind(credRow.user_id)
    .first<AuthUserRow>();
  if (!user) {
    return { ok: false, detail: 'Account associated with this passkey was not found.' };
  }

  const { rpID, expectedOrigin } = getPasskeyRpConfig(params.request, params.env);
  let verification;
  try {
    verification = await verifyAuthenticationResponse({
      response: params.response,
      expectedChallenge,
      expectedOrigin,
      expectedRPID: rpID,
      credential: {
        id: credRow.credential_id,
        publicKey: base64UrlToBytes(credRow.public_key),
        counter: credRow.counter,
        transports: parseTransports(credRow.transports),
      },
      requireUserVerification: false,
    });
  } catch {
    return { ok: false, detail: 'Could not verify passkey assertion.' };
  }

  if (!verification.verified) {
    return { ok: false, detail: 'Passkey verification failed.' };
  }

  await params.env.DB.prepare(
    'UPDATE webauthn_credentials SET counter = ?, last_used_at = ? WHERE credential_id = ?'
  )
    .bind(verification.authenticationInfo.newCounter, new Date().toISOString(), credRow.credential_id)
    .run();

  return { ok: true, user };
}

export async function listUserPasskeys(env: Env, userId: string) {
  const rows = (
    await env.DB.prepare(
      `SELECT credential_id, label, device_type, backed_up, created_at, last_used_at
       FROM webauthn_credentials
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
      .bind(userId)
      .all<Pick<PasskeyRow, 'credential_id' | 'label' | 'device_type' | 'backed_up' | 'created_at' | 'last_used_at'>>()
  ).results ?? [];

  return rows.map((row) => ({
    id: row.credential_id,
    label: row.label,
    deviceType: row.device_type,
    backedUp: row.backed_up === 1,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  }));
}

export async function deleteUserPasskey(
  env: Env,
  userId: string,
  credentialId: string
): Promise<boolean> {
  const res = await env.DB.prepare(
    'DELETE FROM webauthn_credentials WHERE credential_id = ? AND user_id = ?'
  )
    .bind(credentialId, userId)
    .run();
  return (res.meta.changes ?? 0) > 0;
}
