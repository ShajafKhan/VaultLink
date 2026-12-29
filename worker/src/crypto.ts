import { EDIT_TOKEN_HEX_REGEX } from '../../src/shared/schemas';

const URL_SAFE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

export function generateVaultId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let id = '';
  for (let i = 0; i < 10; i++) {
    id += URL_SAFE_ALPHABET[bytes[i] % URL_SAFE_ALPHABET.length];
  }
  return id;
}

export function generateOpaqueToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function sha256Hex(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return bytesToHex(new Uint8Array(digest));
}

export function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// ADR-004: hash UTF-8 bytes of lowercase 64-char hex token and compare in constant time
export async function verifyEditToken(
  tokenHeader: string | null,
  expectedHashHex: string
): Promise<boolean> {
  if (!tokenHeader || !EDIT_TOKEN_HEX_REGEX.test(tokenHeader)) {
    return false;
  }
  const actualHashHex = await sha256Hex(tokenHeader.toLowerCase());
  return constantTimeHexEqual(actualHashHex, expectedHashHex.toLowerCase());
}

export function manifestBlobKey(vaultId: string): string {
  return `vaults/${vaultId}/manifest.enc`;
}

export function fileBlobKey(vaultId: string, fileId: string): string {
  return `vaults/${vaultId}/${fileId}`;
}
