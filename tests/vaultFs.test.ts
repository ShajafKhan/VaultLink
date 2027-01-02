import { describe, expect, it } from 'vitest';
import {
  addExplicitFolder,
  appendVaultActivity,
  collectAllFolders,
  formatCountdownParts,
  getFolderBreadcrumbs,
  getTrashDaysRemaining,
  inferMimeFromFilename,
  isExpiredFromTrash,
  listDirectChildren,
  normalizeFolderPath,
  parseGithubStylePath,
} from '../src/lib/vaultFs';
import { CANARY_VALUE, RECENTLY_DELETED_RETENTION_MS, type ManifestFileEntry, type VaultManifest } from '../src/shared/schemas';

const BASE_FILE: ManifestFileEntry = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'spec.md',
  mimeType: 'text/markdown',
  size: 1200,
  iv: 'AAAAAAAAAAAAAAAA',
  uploadedAt: '2027-01-01T00:00:00.000Z',
};

describe('src/lib/vaultFs', () => {
  it('normalizes nested folder paths safely', () => {
    expect(normalizeFolderPath('/docs//2027/specs/')).toBe('docs/2027/specs');
    expect(normalizeFolderPath('../secret/./notes')).toBe('secret/notes');
    expect(normalizeFolderPath('a\\b\\c')).toBe('a/b/c');
    expect(normalizeFolderPath('/')).toBe('');
  });

  it('parses GitHub-style single filename input with automatic nested folders', () => {
    expect(parseGithubStylePath('docs/2027/roadmap.md')).toEqual({
      folder: 'docs/2027',
      name: 'roadmap.md',
      fullPath: 'docs/2027/roadmap.md',
    });
    expect(parseGithubStylePath('notes/todo.txt', 'work')).toEqual({
      folder: 'work/notes',
      name: 'todo.txt',
      fullPath: 'work/notes/todo.txt',
    });
    expect(parseGithubStylePath('/root-file.json', 'work/nested')).toEqual({
      folder: '',
      name: 'root-file.json',
      fullPath: 'root-file.json',
    });
  });

  it('builds breadcrumbs and lists direct subfolders and files excluding trash', () => {
    const files: ManifestFileEntry[] = [
      { ...BASE_FILE, id: '11111111-1111-4111-8111-111111111111', name: 'root.txt' },
      { ...BASE_FILE, id: '22222222-2222-4222-8222-222222222222', name: 'a.md', folder: 'docs/2027' },
      {
        ...BASE_FILE,
        id: '33333333-3333-4333-8333-333333333333',
        name: 'trashed.md',
        folder: 'docs',
        deletedAt: '2027-01-01T00:00:00.000Z',
      },
    ];

    expect(getFolderBreadcrumbs('docs/2027/specs')).toEqual([
      { label: 'docs', path: 'docs' },
      { label: '2027', path: 'docs/2027' },
      { label: 'specs', path: 'docs/2027/specs' },
    ]);

    const root = listDirectChildren(files, ['empty/child'], '');
    expect(root.files.map((f) => f.name)).toEqual(['root.txt']);
    expect(root.subfolders.map((s) => s.name)).toEqual(['docs', 'empty']);
    expect(root.subfolders.find((s) => s.name === 'docs')?.fileCount).toBe(1);

    expect(collectAllFolders(files, addExplicitFolder([], 'a/b'))).toEqual([
      'a',
      'a/b',
      'docs',
      'docs/2027',
    ]);
  });

  it('evaluates 30-day Recently Deleted retention accurately', () => {
    const now = Date.parse('2027-02-01T00:00:00.000Z');
    const recent = new Date(now - 5 * 24 * 60 * 60 * 1000).toISOString();
    const expired = new Date(now - RECENTLY_DELETED_RETENTION_MS - 1000).toISOString();

    expect(isExpiredFromTrash({ deletedAt: recent }, now)).toBe(false);
    expect(getTrashDaysRemaining(recent, now)).toBe(25);
    expect(isExpiredFromTrash({ deletedAt: expired }, now)).toBe(true);
    expect(getTrashDaysRemaining(expired, now)).toBe(0);
  });

  it('formats live DD:HH:MM:SS countdown parts and urgency levels', () => {
    const now = Date.parse('2027-01-01T00:00:00.000Z');
    const twoDaysLater = new Date(now + (2 * 86_400 + 3 * 3600 + 4 * 60 + 5) * 1000).toISOString();
    expect(formatCountdownParts(twoDaysLater, now)).toEqual({
      expired: false,
      days: '02',
      hours: '03',
      minutes: '04',
      seconds: '05',
      formatted: '02:03:04:05',
      urgency: 'normal',
    });

    const thirtyMinLater = new Date(now + 30 * 60 * 1000).toISOString();
    expect(formatCountdownParts(thirtyMinLater, now)?.urgency).toBe('danger');
    expect(formatCountdownParts(new Date(now - 1000).toISOString(), now)?.expired).toBe(true);
  });

  it('infers MIME types and appends encrypted activity log entries', () => {
    expect(inferMimeFromFilename('notes.md')).toBe('text/markdown');
    expect(inferMimeFromFilename('data.csv')).toBe('text/csv');
    expect(inferMimeFromFilename('config.json')).toBe('application/json');
    expect(inferMimeFromFilename('plain.txt')).toBe('text/plain');

    const manifest: VaultManifest = {
      version: 1,
      canary: CANARY_VALUE,
      vaultName: 'Test Vault',
      files: [],
    };
    const nextLog = appendVaultActivity(manifest, 'file_created', 'docs/plan.md');
    expect(nextLog).toHaveLength(1);
    expect(nextLog[0].action).toBe('file_created');
    expect(nextLog[0].target).toBe('docs/plan.md');
  });
});
