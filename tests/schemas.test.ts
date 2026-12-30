import { describe, expect, it } from 'vitest';
import {
  accessVaultResponseSchema,
  CANARY_VALUE,
  commitManifestRequestSchema,
  createVaultRequestSchema,
  emailMagicLinkRequestSchema,
  formatTtlLabel,
  MAX_ENCRYPTED_FILE_BYTES,
  MAX_FILE_BYTES,
  passkeyLabelSchema,
  presignFileRequestSchema,
  reportVaultRequestSchema,
  slugifyFolderName,
  vaultManifestSchema,
} from '../src/shared/schemas';

const VALID_SALT = 'AAAAAAAAAAAAAAAAAAAAAA=='; // 16 zero bytes in base64
const VALID_IV = 'AAAAAAAAAAAAAAAA'; // 12 zero bytes in base64
const VALID_HASH = 'a'.repeat(64);
const VALID_UUID = '11111111-1111-4111-8111-111111111111';
const VALID_VAULT_ID = 'AbCdEf1234';

describe('src/shared/schemas', () => {
  it('validates createVaultRequestSchema boundaries', () => {
    for (const ttlDays of [1, 7, 30, 90, 360] as const) {
      expect(
        createVaultRequestSchema.safeParse({
          salt: VALID_SALT,
          manifestIv: VALID_IV,
          editTokenHash: VALID_HASH,
          ttlDays,
        }).success
      ).toBe(true);
    }

    expect(
      createVaultRequestSchema.safeParse({
        salt: VALID_SALT,
        manifestIv: VALID_IV,
        editTokenHash: VALID_HASH,
        ttlDays: 1,
        customSlug: 'team-docs-2026',
      }).success
    ).toBe(true);

    expect(
      createVaultRequestSchema.safeParse({
        salt: VALID_SALT,
        manifestIv: VALID_IV,
        editTokenHash: VALID_HASH,
        ttlDays: 1,
        customSlug: 'dashboard',
      }).success
    ).toBe(false);

    expect(
      createVaultRequestSchema.safeParse({
        salt: VALID_SALT,
        manifestIv: VALID_IV,
        editTokenHash: VALID_HASH,
        ttlDays: 1,
        customSlug: 'bad--slug',
      }).success
    ).toBe(false);

    expect(
      createVaultRequestSchema.safeParse({
        salt: VALID_SALT,
        manifestIv: VALID_IV,
        editTokenHash: VALID_HASH,
        ttlDays: 14,
      }).success
    ).toBe(false);

    expect(
      createVaultRequestSchema.safeParse({
        salt: 'short==',
        manifestIv: VALID_IV,
        editTokenHash: VALID_HASH,
        ttlDays: 30,
      }).success
    ).toBe(false);

    expect(
      createVaultRequestSchema.safeParse({
        salt: VALID_SALT,
        manifestIv: VALID_IV,
        editTokenHash: 'not-hex',
        ttlDays: 30,
      }).success
    ).toBe(false);
  });

  it('validates presignFileRequestSchema size and UUIDv4 bounds', () => {
    expect(
      presignFileRequestSchema.safeParse({ fileId: VALID_UUID, sizeBytes: 1 }).success
    ).toBe(true);
    expect(
      presignFileRequestSchema.safeParse({
        fileId: VALID_UUID,
        sizeBytes: MAX_ENCRYPTED_FILE_BYTES,
      }).success
    ).toBe(true);
    expect(
      presignFileRequestSchema.safeParse({ fileId: VALID_UUID, sizeBytes: 0 }).success
    ).toBe(false);
    expect(
      presignFileRequestSchema.safeParse({
        fileId: VALID_UUID,
        sizeBytes: MAX_ENCRYPTED_FILE_BYTES + 1,
      }).success
    ).toBe(false);
    expect(
      presignFileRequestSchema.safeParse({
        fileId: '11111111-1111-1111-8111-111111111111', // v1, not v4
        sizeBytes: 100,
      }).success
    ).toBe(false);
  });

  it('validates commitManifestRequestSchema defaults and version', () => {
    const parsed = commitManifestRequestSchema.parse({
      expectedVersion: 1,
      manifestIv: VALID_IV,
    });
    expect(parsed.committedFileIds).toEqual([]);
    expect(parsed.removedFileIds).toEqual([]);

    expect(
      commitManifestRequestSchema.safeParse({
        expectedVersion: 0,
        manifestIv: VALID_IV,
      }).success
    ).toBe(false);
  });

  it('validates reportVaultRequestSchema reasons and note length', () => {
    expect(
      reportVaultRequestSchema.safeParse({ reason: 'phishing', note: 'Suspicious link' }).success
    ).toBe(true);
    expect(reportVaultRequestSchema.safeParse({ reason: 'spam' }).success).toBe(false);
    expect(
      reportVaultRequestSchema.safeParse({ reason: 'other', note: 'x'.repeat(501) }).success
    ).toBe(false);
  });

  it('validates vaultManifestSchema and accessVaultResponseSchema', () => {
    expect(
      vaultManifestSchema.safeParse({
        version: 1,
        canary: CANARY_VALUE,
        vaultName: 'Folder',
        files: [
          {
            id: VALID_UUID,
            name: 'file.bin',
            mimeType: 'application/octet-stream',
            size: MAX_FILE_BYTES,
            iv: VALID_IV,
            uploadedAt: '2026-12-29T00:00:00Z',
          },
        ],
      }).success
    ).toBe(true);

    expect(
      vaultManifestSchema.safeParse({
        version: 1,
        canary: 'bad',
        vaultName: 'Folder',
        files: [],
      }).success
    ).toBe(false);

    expect(
      accessVaultResponseSchema.safeParse({
        vaultId: VALID_VAULT_ID,
        salt: VALID_SALT,
        manifestIv: VALID_IV,
        manifestVersion: 1,
        manifestDownloadUrl: '/api/blob/download/opaque-token',
        totalBytes: 0,
        expiresAt: '2027-01-28T00:00:00.000Z',
        createdAt: '2026-12-29T00:00:00.000Z',
      }).success
    ).toBe(true);

    expect(
      accessVaultResponseSchema.safeParse({
        vaultId: 'short',
        salt: VALID_SALT,
        manifestIv: VALID_IV,
        manifestVersion: 1,
        manifestDownloadUrl: '/api/blob/download/opaque-token',
        totalBytes: 0,
        expiresAt: '2027-01-28T00:00:00.000Z',
        createdAt: '2026-12-29T00:00:00.000Z',
      }).success
    ).toBe(false);
  });

  it('formats TTL labels and slugifies folder names cleanly', () => {
    expect(formatTtlLabel(1)).toBe('24 hours');
    expect(formatTtlLabel(7)).toBe('7 days');
    expect(formatTtlLabel(30)).toBe('30 days');
    expect(slugifyFolderName('  Travel Documents 2026!  ')).toBe('travel-documents-2026');
    expect(slugifyFolderName('---My__Folder---')).toBe('my-folder');
  });

  it('supports optional encrypted note in vaultManifestSchema', () => {
    expect(
      vaultManifestSchema.safeParse({
        version: 1,
        canary: CANARY_VALUE,
        vaultName: 'Quick Note',
        note: 'API_KEY=secret',
        files: [],
      }).success
    ).toBe(true);

    expect(
      vaultManifestSchema.safeParse({
        version: 1,
        canary: CANARY_VALUE,
        vaultName: 'Too Long',
        note: 'x'.repeat(50_001),
        files: [],
      }).success
    ).toBe(false);
  });

  it('validates email magic-link, passkey label schemas, and reserved auth slugs', () => {
    const emailOk = emailMagicLinkRequestSchema.safeParse({ email: '  User@Example.COM ' });
    expect(emailOk.success).toBe(true);
    if (emailOk.success) expect(emailOk.data.email).toBe('user@example.com');
    expect(emailMagicLinkRequestSchema.safeParse({ email: 'not-an-email' }).success).toBe(false);

    expect(passkeyLabelSchema.safeParse({ label: 'MacBook Touch ID' }).success).toBe(true);
    expect(passkeyLabelSchema.safeParse({ label: '   ' }).success).toBe(false);

    for (const reserved of ['signup', 'forgot-password', 'register', 'reset-password', 'login']) {
      expect(
        createVaultRequestSchema.safeParse({
          salt: VALID_SALT,
          manifestIv: VALID_IV,
          editTokenHash: VALID_HASH,
          ttlDays: 30,
          customSlug: reserved,
        }).success
      ).toBe(false);
    }
  });
});
