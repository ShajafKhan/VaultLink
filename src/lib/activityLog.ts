export type AccountActivityAction =
  | 'account_login'
  | 'account_logout'
  | 'passkey_added'
  | 'passkey_removed'
  | 'vault_created'
  | 'vault_accessed'
  | 'vault_linked'
  | 'vault_deleted'
  | 'link_copied';

export interface AccountLogEntry {
  id: string;
  action: AccountActivityAction;
  at: string;
  vaultId?: string;
  detail?: string;
  userId?: string | null;
}

const STORAGE_KEY = 'vaultlink-account-logs-v1';
const MAX_ACCOUNT_LOGS = 200;

export const ACCOUNT_ACTIVITY_LABELS: Record<AccountActivityAction, string> = {
  account_login: 'Signed in',
  account_logout: 'Signed out',
  passkey_added: 'Passkey added',
  passkey_removed: 'Passkey removed',
  vault_created: 'Vault created',
  vault_accessed: 'Vault unlocked',
  vault_linked: 'Vault linked',
  vault_deleted: 'Vault deleted',
  link_copied: 'Share link copied',
};

export function getAccountActivityCategory(
  action: AccountActivityAction
): 'auth' | 'vaults' | 'links' {
  switch (action) {
    case 'account_login':
    case 'account_logout':
    case 'passkey_added':
    case 'passkey_removed':
      return 'auth';
    case 'link_copied':
      return 'links';
    case 'vault_created':
    case 'vault_accessed':
    case 'vault_linked':
    case 'vault_deleted':
      return 'vaults';
  }
}

function readRawLogs(): AccountLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is AccountLogEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as AccountLogEntry).id === 'string' &&
        typeof (item as AccountLogEntry).action === 'string' &&
        typeof (item as AccountLogEntry).at === 'string'
    );
  } catch {
    return [];
  }
}

function writeRawLogs(entries: AccountLogEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ACCOUNT_LOGS)));
  } catch {
    // ignore quota / storage restrictions
  }
}

/**
 * Records opaque local browser metadata only (never passphrases, keys, or filenames).
 */
export function logAccountEvent(input: {
  action: AccountActivityAction;
  vaultId?: string;
  detail?: string;
  userId?: string | null;
}): void {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const entry: AccountLogEntry = {
    id,
    action: input.action,
    at: new Date().toISOString(),
    ...(input.vaultId ? { vaultId: input.vaultId.slice(0, 64) } : {}),
    ...(input.detail ? { detail: input.detail.slice(0, 160) } : {}),
    ...(input.userId !== undefined ? { userId: input.userId } : {}),
  };
  const current = readRawLogs();
  writeRawLogs([entry, ...current]);
}

export function getAccountLogs(userId?: string | null): AccountLogEntry[] {
  const all = readRawLogs();
  if (!userId) return all;
  return all.filter((e) => !e.userId || e.userId === userId);
}

export function clearAccountLogs(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
