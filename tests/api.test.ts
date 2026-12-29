import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../server';
import {
  decryptBytes,
  decryptManifest,
  deriveVaultKeys,
  encryptBytes,
  encryptManifest,
  generateSaltBase64,
} from '../src/crypto/engine';
import { CANARY_VALUE, MAX_FILE_BYTES, type VaultManifest } from '../src/shared/schemas';

let server: http.Server;
let baseUrl: string;
const prevAdminKey = process.env.ADMIN_API_KEY;
const prevAppUrl = process.env.APP_URL;

async function jsonRequest(
  path: string,
  init?: RequestInit
): Promise<{ status: number; headers: Headers; body: Record<string, unknown> }> {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  return { status: res.status, headers: res.headers, body };
}

async function createTestVault(passphrase = 'vault-integration-passphrase-1') {
  const salt = generateSaltBase64();
  const keys = await deriveVaultKeys(passphrase, salt);
  const initialManifest: VaultManifest = {
    version: 1,
    canary: CANARY_VALUE,
    vaultName: 'Integration Vault',
    files: [],
  };
  const initialEnc = await encryptManifest(keys.encryptionKey, initialManifest);

  const created = await jsonRequest('/api/vaults', {
    method: 'POST',
    body: JSON.stringify({
      salt,
      manifestIv: initialEnc.ivBase64,
      editTokenHash: keys.editTokenHashHex,
      ttlDays: 30,
    }),
  });
  expect(created.status).toBe(201);

  const uploadRes = await fetch(`${baseUrl}${String(created.body.manifestUploadUrl)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: initialEnc.ciphertext,
  });
  expect(uploadRes.status).toBe(200);

  return {
    vaultId: String(created.body.vaultId),
    manifestVersion: Number(created.body.manifestVersion),
    salt,
    keys,
    initialManifest,
  };
}

beforeAll(async () => {
  process.env.APP_URL = 'https://vaultlink.app';
  delete process.env.ADMIN_API_KEY;
  const app = await createApp({ mountStaticOrVite: false, listen: false });
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  if (prevAdminKey === undefined) delete process.env.ADMIN_API_KEY;
  else process.env.ADMIN_API_KEY = prevAdminKey;
  if (prevAppUrl === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = prevAppUrl;
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('VaultLink API integration', () => {
  it('sets security headers, Cache-Control: no-store, APP_URL CORS, and redacts blob tokens in error instance', async () => {
    const health = await jsonRequest('/health');
    expect(health.status).toBe(200);
    expect(health.headers.get('cache-control')).toBe('no-store');
    expect(health.headers.get('x-content-type-options')).toBe('nosniff');
    expect(health.headers.get('referrer-policy')).toBe('no-referrer');

    const allowed = await jsonRequest('/api/config', {
      headers: { Origin: 'https://vaultlink.app' },
    });
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('cache-control')).toBe('no-store');
    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://vaultlink.app');
    expect(allowed.headers.get('vary')).toBe('Origin');

    const disallowed = await jsonRequest('/api/config', {
      headers: { Origin: 'https://evil.example' },
    });
    expect(disallowed.status).toBe(200);
    expect(disallowed.headers.get('access-control-allow-origin')).toBeNull();

    const preflightOk = await fetch(`${baseUrl}/api/config`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://vaultlink.app' },
    });
    expect(preflightOk.status).toBe(204);

    const preflightBad = await fetch(`${baseUrl}/api/config`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    });
    expect(preflightBad.status).toBe(403);

    const badBlob = await fetch(`${baseUrl}/api/blob/download/super-secret-token-value`);
    expect(badBlob.status).toBe(403);
    const problem = (await badBlob.json()) as { instance: string };
    expect(problem.instance).toBe('/api/blob/download/[redacted]');
  });

  it('roundtrips encrypted file upload, access, decrypt, edit auth 403, duplicate fileId 409, and delete', async () => {
    const v = await createTestVault();
    const badToken = 'f'.repeat(64);
    const fileId = crypto.randomUUID();
    const fileBytes = new TextEncoder().encode('hello encrypted world');
    const encFile = await encryptBytes(v.keys.encryptionKey, fileBytes);

    // Wrong edit token -> 403
    const denied = await jsonRequest(`/api/vaults/${v.vaultId}/files/presign`, {
      method: 'POST',
      headers: { 'X-Edit-Token': badToken },
      body: JSON.stringify({ fileId, sizeBytes: encFile.ciphertext.byteLength }),
    });
    expect(denied.status).toBe(403);

    // Valid presign + upload
    const presign = await jsonRequest(`/api/vaults/${v.vaultId}/files/presign`, {
      method: 'POST',
      headers: { 'X-Edit-Token': v.keys.editTokenHex },
      body: JSON.stringify({ fileId, sizeBytes: encFile.ciphertext.byteLength }),
    });
    expect(presign.status).toBe(201);

    const uploadBlob = await fetch(`${baseUrl}${String(presign.body.uploadUrl)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: encFile.ciphertext,
    });
    expect(uploadBlob.status).toBe(204);

    // Commit manifest
    const nextManifest: VaultManifest = {
      ...v.initialManifest,
      files: [
        {
          id: fileId,
          name: 'secret.txt',
          mimeType: 'text/plain',
          size: fileBytes.byteLength,
          iv: encFile.ivBase64,
          uploadedAt: new Date().toISOString(),
        },
      ],
    };
    const nextEnc = await encryptManifest(v.keys.encryptionKey, nextManifest);
    const commitDenied = await jsonRequest(`/api/vaults/${v.vaultId}/manifest`, {
      method: 'PUT',
      headers: { 'X-Edit-Token': badToken },
      body: JSON.stringify({
        expectedVersion: v.manifestVersion,
        manifestIv: nextEnc.ivBase64,
        committedFileIds: [fileId],
      }),
    });
    expect(commitDenied.status).toBe(403);

    const commit = await jsonRequest(`/api/vaults/${v.vaultId}/manifest`, {
      method: 'PUT',
      headers: { 'X-Edit-Token': v.keys.editTokenHex },
      body: JSON.stringify({
        expectedVersion: v.manifestVersion,
        manifestIv: nextEnc.ivBase64,
        committedFileIds: [fileId],
      }),
    });
    expect(commit.status).toBe(200);

    const putManifest = await fetch(`${baseUrl}${String(commit.body.manifestUploadUrl)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: nextEnc.ciphertext,
    });
    expect(putManifest.status).toBe(200);
    const putBody = (await putManifest.json()) as { manifestVersion: number; totalBytes: number };
    expect(putBody.manifestVersion).toBe(2);
    expect(putBody.totalBytes).toBe(encFile.ciphertext.byteLength);

    // Duplicate committed fileId -> 409
    const dup = await jsonRequest(`/api/vaults/${v.vaultId}/files/presign`, {
      method: 'POST',
      headers: { 'X-Edit-Token': v.keys.editTokenHex },
      body: JSON.stringify({ fileId, sizeBytes: 10 }),
    });
    expect(dup.status).toBe(409);

    // Access + decrypt manifest and file
    const access = await jsonRequest(`/api/vaults/${v.vaultId}/access`, { method: 'POST' });
    expect(access.status).toBe(200);
    const dlManifest = await fetch(`${baseUrl}${String(access.body.manifestDownloadUrl)}`);
    expect(dlManifest.status).toBe(200);
    const decManifest = await decryptManifest(
      v.keys.encryptionKey,
      await dlManifest.arrayBuffer(),
      String(access.body.manifestIv)
    );
    expect(decManifest.files).toHaveLength(1);
    expect(decManifest.files[0].name).toBe('secret.txt');

    const fileUrlRes = await jsonRequest(`/api/vaults/${v.vaultId}/files/${fileId}`);
    expect(fileUrlRes.status).toBe(200);
    const dlFile = await fetch(`${baseUrl}${String(fileUrlRes.body.downloadUrl)}`);
    const decFile = new Uint8Array(
      await decryptBytes(v.keys.encryptionKey, await dlFile.arrayBuffer(), encFile.ivBase64)
    );
    expect(decFile).toEqual(fileBytes);

    // Delete file requires valid edit token + expectedVersion
    expect(
      (
        await jsonRequest(`/api/vaults/${v.vaultId}/files/${fileId}`, {
          method: 'DELETE',
          headers: { 'X-Edit-Token': v.keys.editTokenHex },
        })
      ).status
    ).toBe(400);
    expect(
      (
        await jsonRequest(`/api/vaults/${v.vaultId}/files/${fileId}?expectedVersion=1`, {
          method: 'DELETE',
          headers: { 'X-Edit-Token': v.keys.editTokenHex },
        })
      ).status
    ).toBe(409);
    expect(
      (
        await jsonRequest(`/api/vaults/${v.vaultId}/files/${fileId}?expectedVersion=2`, {
          method: 'DELETE',
          headers: { 'X-Edit-Token': badToken },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await jsonRequest(`/api/vaults/${v.vaultId}/files/${fileId}?expectedVersion=2`, {
          method: 'DELETE',
          headers: { 'X-Edit-Token': v.keys.editTokenHex },
        })
      ).status
    ).toBe(204);

    // Delete vault
    expect(
      (
        await jsonRequest(`/api/vaults/${v.vaultId}`, {
          method: 'DELETE',
          headers: { 'X-Edit-Token': badToken },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await jsonRequest(`/api/vaults/${v.vaultId}`, {
          method: 'DELETE',
          headers: { 'X-Edit-Token': v.keys.editTokenHex },
        })
      ).status
    ).toBe(204);
    expect((await jsonRequest(`/api/vaults/${v.vaultId}/access`, { method: 'POST' })).status).toBe(
      404
    );
  });

  it('enforces optimistic locking 409 on concurrent manifest upload tokens', async () => {
    const v = await createTestVault('concurrent-race-passphrase-1');
    const enc1 = await encryptManifest(v.keys.encryptionKey, {
      ...v.initialManifest,
      vaultName: 'Device A',
    });
    const enc2 = await encryptManifest(v.keys.encryptionKey, {
      ...v.initialManifest,
      vaultName: 'Device B',
    });

    const reqA = await jsonRequest(`/api/vaults/${v.vaultId}/manifest`, {
      method: 'PUT',
      headers: { 'X-Edit-Token': v.keys.editTokenHex },
      body: JSON.stringify({
        expectedVersion: 1,
        manifestIv: enc1.ivBase64,
        committedFileIds: [],
      }),
    });
    const reqB = await jsonRequest(`/api/vaults/${v.vaultId}/manifest`, {
      method: 'PUT',
      headers: { 'X-Edit-Token': v.keys.editTokenHex },
      body: JSON.stringify({
        expectedVersion: 1,
        manifestIv: enc2.ivBase64,
        committedFileIds: [],
      }),
    });
    expect(reqA.status).toBe(200);
    expect(reqB.status).toBe(200);

    // First upload commits version 2
    const putA = await fetch(`${baseUrl}${String(reqA.body.manifestUploadUrl)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: enc1.ciphertext,
    });
    expect(putA.status).toBe(200);

    // Second upload at stale baseVersion=1 returns 409 Conflict
    const putB = await fetch(`${baseUrl}${String(reqB.body.manifestUploadUrl)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: enc2.ciphertext,
    });
    expect(putB.status).toBe(409);

    // Stale PUT /manifest returns 409
    const stale = await jsonRequest(`/api/vaults/${v.vaultId}/manifest`, {
      method: 'PUT',
      headers: { 'X-Edit-Token': v.keys.editTokenHex },
      body: JSON.stringify({
        expectedVersion: 1,
        manifestIv: enc2.ivBase64,
        committedFileIds: [],
      }),
    });
    expect(stale.status).toBe(409);

    // Winner ("Device A") stays intact
    const access = await jsonRequest(`/api/vaults/${v.vaultId}/access`, { method: 'POST' });
    const dl = await fetch(`${baseUrl}${String(access.body.manifestDownloadUrl)}`);
    const dec = await decryptManifest(
      v.keys.encryptionKey,
      await dl.arrayBuffer(),
      String(access.body.manifestIv)
    );
    expect(dec.vaultName).toBe('Device A');
    expect(access.body.manifestVersion).toBe(2);

    await jsonRequest(`/api/vaults/${v.vaultId}`, {
      method: 'DELETE',
      headers: { 'X-Edit-Token': v.keys.editTokenHex },
    });
  });

  it('rejects 413 quota overflow without mutating committed files or version', async () => {
    const v = await createTestVault('quota-overflow-passphrase-1');
    const chunk = new Uint8Array(MAX_FILE_BYTES);
    const fileIds: string[] = [];

    try {
      // Commit 5 x 50 MB blobs = 250 MB exactly
      for (let i = 0; i < 5; i++) {
        const id = crypto.randomUUID();
        fileIds.push(id);
        const p = await jsonRequest(`/api/vaults/${v.vaultId}/files/presign`, {
          method: 'POST',
          headers: { 'X-Edit-Token': v.keys.editTokenHex },
          body: JSON.stringify({ fileId: id, sizeBytes: chunk.byteLength }),
        });
        expect(p.status).toBe(201);
        const up = await fetch(`${baseUrl}${String(p.body.uploadUrl)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: chunk,
        });
        expect(up.status).toBe(204);
      }

      const encManifest = await encryptManifest(v.keys.encryptionKey, v.initialManifest);
      const commit = await jsonRequest(`/api/vaults/${v.vaultId}/manifest`, {
        method: 'PUT',
        headers: { 'X-Edit-Token': v.keys.editTokenHex },
        body: JSON.stringify({
          expectedVersion: 1,
          manifestIv: encManifest.ivBase64,
          committedFileIds: fileIds,
        }),
      });
      expect(commit.status).toBe(200);
      const upManifest = await fetch(`${baseUrl}${String(commit.body.manifestUploadUrl)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: encManifest.ciphertext,
      });
      expect(upManifest.status).toBe(200);

      // 6th 1-byte file must fail with 413 and keep version=2 and totalBytes=250MB intact
      const overflow = await jsonRequest(`/api/vaults/${v.vaultId}/files/presign`, {
        method: 'POST',
        headers: { 'X-Edit-Token': v.keys.editTokenHex },
        body: JSON.stringify({ fileId: crypto.randomUUID(), sizeBytes: 1 }),
      });
      expect(overflow.status).toBe(413);

      const access = await jsonRequest(`/api/vaults/${v.vaultId}/access`, { method: 'POST' });
      expect(access.body.manifestVersion).toBe(2);
      expect(access.body.totalBytes).toBe(5 * MAX_FILE_BYTES);
    } finally {
      await jsonRequest(`/api/vaults/${v.vaultId}`, {
        method: 'DELETE',
        headers: { 'X-Edit-Token': v.keys.editTokenHex },
      });
    }
  });

  it('supports abuse reporting and admin kill-switch takedown', async () => {
    const v = await createTestVault('report-admin-passphrase-1');

    // Missing vault report -> 404
    expect(
      (
        await jsonRequest('/api/vaults/NoSuchVlt1/report', {
          method: 'POST',
          body: JSON.stringify({ reason: 'phishing' }),
        })
      ).status
    ).toBe(404);

    // Invalid reason -> 400
    expect(
      (
        await jsonRequest(`/api/vaults/${v.vaultId}/report`, {
          method: 'POST',
          body: JSON.stringify({ reason: 'invalid' }),
        })
      ).status
    ).toBe(400);

    // Valid report -> 201
    expect(
      (
        await jsonRequest(`/api/vaults/${v.vaultId}/report`, {
          method: 'POST',
          body: JSON.stringify({ reason: 'malware', note: 'Suspicious executable' }),
        })
      ).status
    ).toBe(201);

    // Admin unconfigured -> 503
    expect(
      (
        await jsonRequest(`/api/admin/vaults/${v.vaultId}`, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer wrong' },
        })
      ).status
    ).toBe(503);

    process.env.ADMIN_API_KEY = 'test-admin-secret-key';

    // Wrong admin token -> 401
    expect(
      (
        await jsonRequest(`/api/admin/vaults/${v.vaultId}`, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer wrong' },
        })
      ).status
    ).toBe(401);

    // Valid admin token -> 204 and vault purged
    expect(
      (
        await jsonRequest(`/api/admin/vaults/${v.vaultId}`, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer test-admin-secret-key' },
        })
      ).status
    ).toBe(204);

    expect((await jsonRequest(`/api/vaults/${v.vaultId}/access`, { method: 'POST' })).status).toBe(
      404
    );
  });

  it('supports custom URL slugs with 409 conflict handling and 24h expiration', async () => {
    const salt = generateSaltBase64();
    const keys = await deriveVaultKeys('eight123', salt);
    const manifest = {
      version: 1 as const,
      canary: CANARY_VALUE as typeof CANARY_VALUE,
      vaultName: 'Quick Share',
      files: [],
    };
    const enc = await encryptManifest(keys.encryptionKey, manifest);
    const slug = 'quick-share-24h';

    const beforeCreate = Date.now();
    const created = await jsonRequest('/api/vaults', {
      method: 'POST',
      body: JSON.stringify({
        salt,
        manifestIv: enc.ivBase64,
        editTokenHash: keys.editTokenHashHex,
        ttlDays: 1,
        customSlug: slug,
      }),
    });
    expect(created.status).toBe(201);
    expect(created.body.vaultId).toBe(slug);

    const expiresMs = Date.parse(String(created.body.expiresAt));
    const hoursUntilExpiry = (expiresMs - beforeCreate) / (1000 * 60 * 60);
    expect(hoursUntilExpiry).toBeGreaterThan(23.5);
    expect(hoursUntilExpiry).toBeLessThan(24.5);

    const uploadRes = await fetch(`${baseUrl}${String(created.body.manifestUploadUrl)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: enc.ciphertext,
    });
    expect(uploadRes.status).toBe(200);

    // Duplicate custom slug must fail with 409 Conflict
    const dup = await jsonRequest('/api/vaults', {
      method: 'POST',
      body: JSON.stringify({
        salt,
        manifestIv: enc.ivBase64,
        editTokenHash: keys.editTokenHashHex,
        ttlDays: 1,
        customSlug: slug,
      }),
    });
    expect(dup.status).toBe(409);

    // Accessing vault by custom slug succeeds
    const accessed = await jsonRequest(`/api/vaults/${slug}/access`, { method: 'POST' });
    expect(accessed.status).toBe(200);
    expect(accessed.body.vaultId).toBe(slug);

    // Cleanup via delete
    const deleted = await jsonRequest(`/api/vaults/${slug}`, {
      method: 'DELETE',
      headers: { 'X-Edit-Token': keys.editTokenHex },
    });
    expect(deleted.status).toBe(204);
  });
});
