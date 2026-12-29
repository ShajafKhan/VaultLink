import { describe, expect, it } from 'vitest';
import {
  bytesToBase64,
  CorruptedDataError,
  decryptBytes,
  decryptManifest,
  deriveVaultKeys,
  encryptBytes,
  encryptManifest,
  evaluatePassphraseStrength,
  formatBytes,
  generateIv,
  generateSaltBase64,
  generateStrongPassphrase,
  getPreviewKind,
  getSafePreviewMime,
  getShortMimeLabel,
  InvalidPassphraseError,
  sanitizeFilename,
  sanitizeMimeType,
  sha256Hex,
} from '../src/crypto/engine';
import { CANARY_VALUE, type VaultManifest } from '../src/shared/schemas';

const SAMPLE_PASSPHRASE = 'correct-horse-battery-staple-99';

function makeManifest(overrides: Partial<VaultManifest> = {}): VaultManifest {
  return {
    version: 1,
    canary: CANARY_VALUE,
    vaultName: 'Test Vault',
    files: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        name: 'notes.txt',
        mimeType: 'text/plain',
        size: 12,
        iv: bytesToBase64(generateIv()),
        uploadedAt: '2026-12-29T00:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('src/crypto/engine', () => {
  it('derives non-extractable AES-256-GCM key and separated UTF-8 hex edit token hash (ADR-004)', async () => {
    const salt = generateSaltBase64();
    const keys = await deriveVaultKeys(SAMPLE_PASSPHRASE, salt);

    expect(keys.encryptionKey.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 });
    expect(keys.encryptionKey.extractable).toBe(false);
    expect(keys.editTokenHex).toMatch(/^[0-9a-f]{64}$/);
    expect(keys.editTokenHashHex).toMatch(/^[0-9a-f]{64}$/);

    // ADR-004: server hashes UTF-8 bytes of lowercase 64-char hex editTokenHex
    const expectedHash = await sha256Hex(new TextEncoder().encode(keys.editTokenHex));
    expect(keys.editTokenHashHex).toBe(expectedHash);

    // Raw 32-byte token hash must differ from UTF-8 hex string hash
    const rawBytes = new Uint8Array(
      keys.editTokenHex.match(/.{2}/g)!.map((h) => parseInt(h, 16))
    );
    const rawHash = await sha256Hex(rawBytes);
    expect(keys.editTokenHashHex).not.toBe(rawHash);

    // edit_token cannot decrypt ciphertext encrypted with encryptionKey
    const plaintext = new TextEncoder().encode('zero-knowledge secret');
    const enc = await encryptBytes(keys.encryptionKey, plaintext);
    const editAsAesKey = await crypto.subtle.importKey(
      'raw',
      rawBytes,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    await expect(decryptBytes(editAsAesKey, enc.ciphertext, enc.ivBase64)).rejects.toThrow();

    // Same passphrase + salt reproduces identical edit token deterministically
    const again = await deriveVaultKeys(SAMPLE_PASSPHRASE, salt);
    expect(again.editTokenHex).toBe(keys.editTokenHex);
    expect(again.editTokenHashHex).toBe(keys.editTokenHashHex);
  });

  it('rejects invalid base64 and non-16-byte salts or non-12-byte IVs with CorruptedDataError', async () => {
    await expect(deriveVaultKeys(SAMPLE_PASSPHRASE, '!!!not-base64!!!')).rejects.toBeInstanceOf(
      CorruptedDataError
    );
    await expect(
      deriveVaultKeys(SAMPLE_PASSPHRASE, bytesToBase64(new Uint8Array(15)))
    ).rejects.toBeInstanceOf(CorruptedDataError);
    await expect(
      deriveVaultKeys(SAMPLE_PASSPHRASE, bytesToBase64(new Uint8Array(17)))
    ).rejects.toBeInstanceOf(CorruptedDataError);

    const salt = generateSaltBase64();
    const { encryptionKey } = await deriveVaultKeys(SAMPLE_PASSPHRASE, salt);
    const enc = await encryptBytes(encryptionKey, new TextEncoder().encode('hello'));

    await expect(decryptBytes(encryptionKey, enc.ciphertext, '!!!bad!!!')).rejects.toBeInstanceOf(
      CorruptedDataError
    );
    await expect(
      decryptBytes(encryptionKey, enc.ciphertext, bytesToBase64(new Uint8Array(11)))
    ).rejects.toBeInstanceOf(CorruptedDataError);
    await expect(
      decryptBytes(encryptionKey, enc.ciphertext, bytesToBase64(new Uint8Array(16)))
    ).rejects.toBeInstanceOf(CorruptedDataError);
  });

  it('uses fresh random 12-byte IVs per encryption and roundtrips plaintext', async () => {
    const { encryptionKey } = await deriveVaultKeys(SAMPLE_PASSPHRASE, generateSaltBase64());
    const payload = new TextEncoder().encode('identical payload');

    const a = await encryptBytes(encryptionKey, payload);
    const b = await encryptBytes(encryptionKey, payload);
    expect(a.ivBase64).not.toBe(b.ivBase64);
    expect(a.ivBase64).toMatch(/^[A-Za-z0-9+/]{16}$/);

    const decA = new Uint8Array(await decryptBytes(encryptionKey, a.ciphertext, a.ivBase64));
    const decB = new Uint8Array(await decryptBytes(encryptionKey, b.ciphertext, b.ivBase64));
    expect(decA).toEqual(payload);
    expect(decB).toEqual(payload);
  });

  it('distinguishes wrong passphrase / bad canary from corrupted manifest payload', async () => {
    const salt = generateSaltBase64();
    const { encryptionKey } = await deriveVaultKeys(SAMPLE_PASSPHRASE, salt);
    const { encryptionKey: wrongKey } = await deriveVaultKeys('wrong-passphrase-value-123', salt);

    const manifest = makeManifest();
    const enc = await encryptManifest(encryptionKey, manifest);

    const decrypted = await decryptManifest(encryptionKey, enc.ciphertext, enc.ivBase64);
    expect(decrypted).toEqual(manifest);

    // Wrong key -> InvalidPassphraseError
    await expect(decryptManifest(wrongKey, enc.ciphertext, enc.ivBase64)).rejects.toBeInstanceOf(
      InvalidPassphraseError
    );

    // Tampered ciphertext -> InvalidPassphraseError (OperationError during AES-GCM auth)
    const tampered = enc.ciphertext.slice(0);
    new Uint8Array(tampered)[0] ^= 0xff;
    await expect(decryptManifest(encryptionKey, tampered, enc.ivBase64)).rejects.toBeInstanceOf(
      InvalidPassphraseError
    );

    // Wrong canary encrypted under valid key -> InvalidPassphraseError
    const wrongCanaryEnc = await encryptBytes(
      encryptionKey,
      new TextEncoder().encode(JSON.stringify({ ...manifest, canary: 'wrong:canary' }))
    );
    await expect(
      decryptManifest(encryptionKey, wrongCanaryEnc.ciphertext, wrongCanaryEnc.ivBase64)
    ).rejects.toBeInstanceOf(InvalidPassphraseError);

    // Valid canary but corrupted schema under valid key -> CorruptedDataError
    const badSchemaEnc = await encryptBytes(
      encryptionKey,
      new TextEncoder().encode(JSON.stringify({ version: 2, canary: CANARY_VALUE }))
    );
    await expect(
      decryptManifest(encryptionKey, badSchemaEnc.ciphertext, badSchemaEnc.ivBase64)
    ).rejects.toBeInstanceOf(CorruptedDataError);

    // Non-JSON plaintext under valid key -> CorruptedDataError
    const badJsonEnc = await encryptBytes(
      encryptionKey,
      new TextEncoder().encode('not-json{{{')
    );
    await expect(
      decryptManifest(encryptionKey, badJsonEnc.ciphertext, badJsonEnc.ivBase64)
    ).rejects.toBeInstanceOf(CorruptedDataError);

    // Invalid IV length -> CorruptedDataError
    await expect(
      decryptManifest(encryptionKey, enc.ciphertext, bytesToBase64(new Uint8Array(8)))
    ).rejects.toBeInstanceOf(CorruptedDataError);
  });

  it('enforces safe preview MIME allowlist and filename/MIME sanitization', () => {
    expect(getPreviewKind('image/png', 'photo.png')).toBe('image');
    expect(getPreviewKind('image/svg+xml', 'xss.svg')).toBe('none');
    expect(getPreviewKind('text/html', 'renamed.pdf')).toBe('pdf');
    expect(getSafePreviewMime('pdf', 'text/html')).toBe('application/pdf');
    expect(getSafePreviewMime('image', 'image/svg+xml')).toBe('application/octet-stream');
    expect(getSafePreviewMime('image', 'image/webp')).toBe('image/webp');
    expect(getSafePreviewMime('text', 'text/html')).toBe('application/octet-stream');
    expect(getSafePreviewMime('audio', 'audio/mpeg')).toBe('audio/mpeg');
    expect(getSafePreviewMime('video', 'video/mp4')).toBe('video/mp4');

    expect(sanitizeFilename('  ../../evil\0name.txt  ')).toBe('.._.._evil_name.txt');
    expect(sanitizeFilename('')).toBe('untitled');
    expect(sanitizeFilename('a'.repeat(400)).length).toBe(255);
    expect(sanitizeMimeType('')).toBe('application/octet-stream');
    expect(sanitizeMimeType('  APPLICATION/PDF ')).toBe('application/pdf');
    expect(getShortMimeLabel('image/jpeg', 'pic.jpg')).toBe('JPG');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
  });

  it('generates strong passphrases and scores strength boundaries', () => {
    const p1 = generateStrongPassphrase(4);
    const p2 = generateStrongPassphrase(4);
    expect(p1).not.toBe(p2);
    expect(p1.length).toBeGreaterThanOrEqual(8);
    expect(evaluatePassphraseStrength('').meetsMin).toBe(false);
    expect(evaluatePassphraseStrength('1234567').meetsMin).toBe(false);
    expect(evaluatePassphraseStrength('12345678').meetsMin).toBe(true);
    expect(evaluatePassphraseStrength(p1).meetsMin).toBe(true);
    expect(evaluatePassphraseStrength('aA1!'.repeat(6)).score).toBe(4);
  });
});
