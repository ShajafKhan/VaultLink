import {
  MAX_VAULT_ACTIVITY_ENTRIES,
  MAX_VAULT_FOLDERS,
  RECENTLY_DELETED_RETENTION_MS,
  type ManifestFileEntry,
  type VaultActivityAction,
  type VaultActivityEntry,
  type VaultManifest,
} from '../shared/schemas';

export function normalizeFolderPath(raw: string): string {
  const parts = raw
    .replaceAll('\\', '/')
    .replace(/[\u0000-\u001f\u007f]+/g, '')
    .split('/')
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
  return parts.join('/').slice(0, 255);
}

export function getParentFolder(folder: string): string {
  const normalized = normalizeFolderPath(folder);
  if (!normalized) return '';
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? '' : normalized.slice(0, idx);
}

export function getFolderName(folder: string): string {
  const normalized = normalizeFolderPath(folder);
  if (!normalized) return '';
  const idx = normalized.lastIndexOf('/');
  return idx === -1 ? normalized : normalized.slice(idx + 1);
}

export function getFolderBreadcrumbs(folder: string): Array<{ label: string; path: string }> {
  const normalized = normalizeFolderPath(folder);
  if (!normalized) return [];
  const parts = normalized.split('/');
  const result: Array<{ label: string; path: string }> = [];
  let acc = '';
  for (const part of parts) {
    acc = acc ? `${acc}/${part}` : part;
    result.push({ label: part, path: acc });
  }
  return result;
}

/**
 * Parses a GitHub-style single filename input where `/` creates nested subfolders.
 * Leading `/` targets the vault root; otherwise relative paths attach to currentFolder.
 */
export function parseGithubStylePath(
  rawInput: string,
  currentFolder = ''
): { folder: string; name: string; fullPath: string } {
  const isAbsolute = rawInput.trimStart().startsWith('/');
  const cleaned = rawInput
    .replaceAll('\\', '/')
    .replace(/[\u0000-\u001f\u007f]+/g, '');
  const segments = cleaned
    .split('/')
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s !== '.' && s !== '..');

  if (segments.length === 0) {
    const baseFolder = isAbsolute ? '' : normalizeFolderPath(currentFolder);
    return { folder: baseFolder, name: '', fullPath: baseFolder };
  }

  const rawName = segments[segments.length - 1];
  const typedFolderParts = segments.slice(0, -1);
  const baseFolder = isAbsolute ? '' : normalizeFolderPath(currentFolder);
  const combinedFolder = normalizeFolderPath(
    [baseFolder, ...typedFolderParts].filter(Boolean).join('/')
  );
  const name = rawName.slice(0, 255);
  const fullPath = combinedFolder ? `${combinedFolder}/${name}` : name;
  return { folder: combinedFolder, name, fullPath };
}

export function collectAllFolders(
  files: readonly ManifestFileEntry[],
  explicitFolders: readonly string[] = []
): string[] {
  const set = new Set<string>();
  const addAncestors = (rawPath: string) => {
    const norm = normalizeFolderPath(rawPath);
    if (!norm) return;
    const parts = norm.split('/');
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      set.add(acc);
    }
  };
  for (const f of explicitFolders) {
    addAncestors(f);
  }
  for (const entry of files) {
    if (entry.deletedAt) continue;
    if (entry.folder) {
      addAncestors(entry.folder);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export interface SubfolderSummary {
  name: string;
  path: string;
  fileCount: number;
  totalBytes: number;
  isEmpty: boolean;
}

export function listDirectChildren(
  files: readonly ManifestFileEntry[],
  explicitFolders: readonly string[] = [],
  currentFolder = ''
): { subfolders: SubfolderSummary[]; files: ManifestFileEntry[] } {
  const current = normalizeFolderPath(currentFolder);
  const prefix = current ? `${current}/` : '';
  const allFolders = collectAllFolders(files, explicitFolders);

  const directFolderNames = new Set<string>();
  for (const folderPath of allFolders) {
    if (current === '') {
      const top = folderPath.split('/')[0];
      if (top) directFolderNames.add(top);
    } else if (folderPath.startsWith(prefix)) {
      const rest = folderPath.slice(prefix.length);
      const child = rest.split('/')[0];
      if (child) directFolderNames.add(child);
    }
  }

  const activeFiles = files.filter((f) => !f.deletedAt);
  const directFiles = activeFiles.filter((f) => normalizeFolderPath(f.folder ?? '') === current);

  const subfolders: SubfolderSummary[] = Array.from(directFolderNames)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => {
      const path = current ? `${current}/${name}` : name;
      const folderPrefix = `${path}/`;
      let fileCount = 0;
      let totalBytes = 0;
      for (const f of activeFiles) {
        const entryFolder = normalizeFolderPath(f.folder ?? '');
        if (entryFolder === path || entryFolder.startsWith(folderPrefix)) {
          fileCount += 1;
          totalBytes += f.size;
        }
      }
      return {
        name,
        path,
        fileCount,
        totalBytes,
        isEmpty: fileCount === 0,
      };
    });

  return { subfolders, files: directFiles };
}

export function getFullFilePath(entry: Pick<ManifestFileEntry, 'name' | 'folder'>): string {
  const folder = normalizeFolderPath(entry.folder ?? '');
  return folder ? `${folder}/${entry.name}` : entry.name;
}

export function addExplicitFolder(
  existingFolders: readonly string[] | undefined,
  rawPath: string
): string[] {
  const norm = normalizeFolderPath(rawPath);
  const set = new Set((existingFolders ?? []).map(normalizeFolderPath).filter(Boolean));
  if (norm) {
    const parts = norm.split('/');
    let acc = '';
    for (const part of parts) {
      acc = acc ? `${acc}/${part}` : part;
      set.add(acc);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b)).slice(0, MAX_VAULT_FOLDERS);
}

export function isExpiredFromTrash(
  entry: Pick<ManifestFileEntry, 'deletedAt'>,
  nowMs = Date.now()
): boolean {
  if (!entry.deletedAt) return false;
  const deletedMs = Date.parse(entry.deletedAt);
  if (Number.isNaN(deletedMs)) return false;
  return nowMs - deletedMs >= RECENTLY_DELETED_RETENTION_MS;
}

export function getTrashDaysRemaining(deletedAtIso: string, nowMs = Date.now()): number {
  const deletedMs = Date.parse(deletedAtIso);
  if (Number.isNaN(deletedMs)) return 0;
  const remainingMs = deletedMs + RECENTLY_DELETED_RETENTION_MS - nowMs;
  if (remainingMs <= 0) return 0;
  return Math.min(30, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
}

export function getTrashRemainingLabel(deletedAtIso: string, nowMs = Date.now()): string {
  const days = getTrashDaysRemaining(deletedAtIso, nowMs);
  if (days <= 0) return 'Purging on next save';
  if (days === 1) return '1 day left';
  return `${days} days left`;
}

export function inferMimeFromFilename(filename: string): string {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  switch (ext) {
    case 'md':
    case 'markdown':
      return 'text/markdown';
    case 'json':
      return 'application/json';
    case 'csv':
      return 'text/csv';
    case 'html':
    case 'htm':
      return 'text/html';
    case 'css':
      return 'text/css';
    case 'js':
    case 'mjs':
    case 'cjs':
      return 'text/javascript';
    case 'ts':
    case 'tsx':
    case 'jsx':
    case 'py':
    case 'go':
    case 'rs':
    case 'sql':
    case 'sh':
    case 'yaml':
    case 'yml':
    case 'toml':
    case 'xml':
    case 'env':
    case 'ini':
    case 'log':
    case 'txt':
    default:
      return 'text/plain';
  }
}

export interface CountdownParts {
  expired: boolean;
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
  formatted: string;
  urgency: 'normal' | 'warning' | 'danger';
}

export function formatCountdownParts(expiresAtIso: string, nowMs = Date.now()): CountdownParts | null {
  const targetMs = Date.parse(expiresAtIso);
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return {
      expired: true,
      days: '00',
      hours: '00',
      minutes: '00',
      seconds: '00',
      formatted: '00:00:00:00',
      urgency: 'danger',
    };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const dStr = String(days).padStart(2, '0');
  const hStr = String(hours).padStart(2, '0');
  const mStr = String(minutes).padStart(2, '0');
  const sStr = String(seconds).padStart(2, '0');
  const urgency: CountdownParts['urgency'] =
    diffMs < 60 * 60 * 1000 ? 'danger' : diffMs < 24 * 60 * 60 * 1000 ? 'warning' : 'normal';
  return {
    expired: false,
    days: dStr,
    hours: hStr,
    minutes: mStr,
    seconds: sStr,
    formatted: `${dStr}:${hStr}:${mStr}:${sStr}`,
    urgency,
  };
}

export function formatExactDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
    timeZoneName: 'short',
  }).format(date);
}

export function createVaultActivityEntry(
  action: VaultActivityAction,
  target?: string,
  detail?: string
): VaultActivityEntry {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return {
    id,
    action,
    at: new Date().toISOString(),
    ...(target ? { target: target.slice(0, 255) } : {}),
    ...(detail ? { detail: detail.slice(0, 200) } : {}),
  };
}

export function appendVaultActivity(
  manifest: VaultManifest,
  action: VaultActivityAction,
  target?: string,
  detail?: string
): VaultActivityEntry[] {
  const entry = createVaultActivityEntry(action, target, detail);
  return [entry, ...(manifest.activityLog ?? [])].slice(0, MAX_VAULT_ACTIVITY_ENTRIES);
}

export const VAULT_ACTIVITY_LABELS: Record<VaultActivityAction, string> = {
  vault_created: 'Vault created',
  vault_unlocked: 'Vault unlocked',
  file_uploaded: 'File uploaded',
  file_created: 'File created',
  file_renamed: 'File renamed',
  file_moved: 'File moved',
  file_replaced: 'File replaced',
  file_deleted: 'Moved to Recently Deleted',
  file_restored: 'File restored',
  file_purged: 'File permanently deleted',
  folder_created: 'Folder created',
  folder_renamed: 'Folder renamed',
  title_updated: 'Vault label updated',
  note_updated: 'Encrypted note updated',
  link_copied: 'Share link copied',
  share_opened: 'Share dialog opened',
  trash_emptied: 'Recently Deleted emptied',
  manifest_reloaded: 'Manifest reloaded',
};
