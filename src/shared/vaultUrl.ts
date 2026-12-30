import { VAULT_ID_REGEX } from './schemas';

function matchVaultId(candidate: string): string | null {
  const clean = candidate.replace(/^\/+|\/+$/g, '');
  if (!clean) return null;
  if (VAULT_ID_REGEX.test(clean)) {
    return clean;
  }
  const lower = clean.toLowerCase();
  if (VAULT_ID_REGEX.test(lower)) {
    return lower;
  }
  return null;
}

/**
 * Extracts a valid VaultLink ID from a bare ID/slug, relative path, or full URL.
 */
export function extractVaultId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Bare ID or slug (e.g. Test01, team-docs, AbCdEf1234)
  if (!trimmed.includes('/') && !trimmed.includes('.')) {
    return matchVaultId(trimmed);
  }

  // Relative path (e.g. /v/Test01, v/Test01, V/Test01, /Test01)
  const relMatch = trimmed.match(/^\/?(?:v\/)?([^/?#]+)\/?$/i);
  if (relMatch && !trimmed.includes('://')) {
    try {
      const id = matchVaultId(decodeURIComponent(relMatch[1]));
      if (id) return id;
    } catch {
      return null;
    }
  }

  // Full URL or host/path (e.g. https://vaultlink-app.pages.dev/v/Test01)
  try {
    const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const url = new URL(candidate);
    const match = url.pathname.match(/^\/(?:v\/)?([^/?#]+)\/?$/i);
    if (match) {
      const decoded = decodeURIComponent(match[1]);
      return matchVaultId(decoded);
    }
  } catch {
    // fall through
  }

  return null;
}
