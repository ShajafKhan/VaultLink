import { describe, expect, it } from 'vitest';
import {
  deriveVaultKeys,
  encryptManifest,
  generateSaltBase64,
} from '../src/crypto/engine';
import {
  CANARY_VALUE,
  MAX_ENCRYPTED_FILE_BYTES,
  MAX_MANIFEST_BYTES,
} from '../src/shared/schemas';
import type { Env } from '../worker/src/env';
import worker from '../worker/src/index';

interface VaultRec {
  id: string;
  salt: string;
  manifest_iv: string;
  manifest_version: number;
  manifest_ready: number;
  edit_token_hash: string;
  total_bytes: number;
  expires_at: string;
  created_at: string;
}

interface FileRec {
  id: string;
  vault_id: string;
  size_bytes: number;
  status: string;
  created_at: string;
}

interface TokenRec {
  token: string;
  mode: string;
  kind: string;
  vault_id: string;
  file_id: string | null;
  expected_size_bytes: number | null;
  manifest_iv: string | null;
  base_version: number | null;
  committed_file_ids: string | null;
  removed_file_ids: string | null;
  is_initial_manifest: number;
  used: number;
  expires_at_ms: number;
}

function createMockEnv(options?: { failNextManifestPut?: boolean }) {
  const vaults = new Map<string, VaultRec>();
  const files = new Map<string, FileRec>();
  const tokens = new Map<string, TokenRec>();
  const rateLimits = new Map<string, { count: number; reset_at_ms: number }>();
  const r2Objects = new Map<string, ArrayBuffer>();
  let failNextManifestPut = options?.failNextManifestPut ?? false;

  function makeStatement(sql: string, params: unknown[] = []): D1PreparedStatement {
    const normalized = sql.replace(/\s+/g, ' ').trim();

    const execRun = (): D1Result => {
      if (normalized.startsWith('INSERT INTO vaults')) {
        const [id, salt, manifest_iv, edit_token_hash, expires_at, created_at] = params as string[];
        vaults.set(id, {
          id,
          salt,
          manifest_iv,
          manifest_version: 1,
          manifest_ready: 0,
          edit_token_hash,
          total_bytes: 0,
          expires_at,
          created_at,
        });
        return { success: true, meta: { changes: 1 } } as D1Result;
      }

      if (normalized.startsWith('INSERT INTO blob_tokens')) {
        if (normalized.includes('is_initial_manifest, used, expires_at_ms') && !normalized.includes('base_version')) {
          const [token, vault_id, manifest_iv, expires_at_ms] = params as [string, string, string, number];
          tokens.set(token, {
            token,
            mode: 'upload',
            kind: 'manifest',
            vault_id,
            file_id: null,
            expected_size_bytes: null,
            manifest_iv,
            base_version: null,
            committed_file_ids: null,
            removed_file_ids: null,
            is_initial_manifest: 1,
            used: 0,
            expires_at_ms,
          });
        } else if (normalized.includes('expected_size_bytes')) {
          const [token, vault_id, file_id, expected_size_bytes, expires_at_ms] = params as [
            string,
            string,
            string,
            number,
            number,
          ];
          tokens.set(token, {
            token,
            mode: 'upload',
            kind: 'file',
            vault_id,
            file_id,
            expected_size_bytes,
            manifest_iv: null,
            base_version: null,
            committed_file_ids: null,
            removed_file_ids: null,
            is_initial_manifest: 0,
            used: 0,
            expires_at_ms,
          });
        } else if (normalized.includes('base_version')) {
          const [token, vault_id, manifest_iv, base_version, committed_file_ids, removed_file_ids, expires_at_ms] =
            params as [string, string, string, number, string, string, number];
          tokens.set(token, {
            token,
            mode: 'upload',
            kind: 'manifest',
            vault_id,
            file_id: null,
            expected_size_bytes: null,
            manifest_iv,
            base_version,
            committed_file_ids,
            removed_file_ids,
            is_initial_manifest: 0,
            used: 0,
            expires_at_ms,
          });
        }
        return { success: true, meta: { changes: 1 } } as D1Result;
      }

      if (normalized.startsWith('INSERT INTO files')) {
        const [id, vault_id, size_bytes, created_at] = params as [string, string, number, string];
        const existing = files.get(id);
        if (!existing) {
          files.set(id, { id, vault_id, size_bytes, status: 'pending', created_at });
          return { success: true, meta: { changes: 1 } } as D1Result;
        }
        if (existing.vault_id === vault_id && existing.status !== 'committed') {
          files.set(id, { id, vault_id, size_bytes, status: 'pending', created_at });
          return { success: true, meta: { changes: 1 } } as D1Result;
        }
        return { success: true, meta: { changes: 0 } } as D1Result;
      }

      if (normalized.startsWith('UPDATE blob_tokens SET used = 1')) {
        const [token, nowMs] = params as [string, number];
        const rec = tokens.get(token);
        if (rec && rec.used === 0 && rec.expires_at_ms > nowMs) {
          rec.used = 1;
          return { success: true, meta: { changes: 1 } } as D1Result;
        }
        return { success: true, meta: { changes: 0 } } as D1Result;
      }

      if (normalized.startsWith('DELETE FROM blob_tokens WHERE token = ?')) {
        const [token] = params as [string];
        const existed = tokens.delete(token);
        return { success: true, meta: { changes: existed ? 1 : 0 } } as D1Result;
      }

      if (normalized.startsWith('UPDATE vaults SET manifest_iv = ?, manifest_version = ?, total_bytes = ?, manifest_ready = ? WHERE id = ? AND manifest_version = ?')) {
        const [manifest_iv, manifest_version, total_bytes, manifest_ready, id, expectedVersion] = params as [
          string,
          number,
          number,
          number,
          string,
          number,
        ];
        const rec = vaults.get(id);
        if (rec && rec.manifest_version === expectedVersion) {
          rec.manifest_iv = manifest_iv;
          rec.manifest_version = manifest_version;
          rec.total_bytes = total_bytes;
          rec.manifest_ready = manifest_ready;
          return { success: true, meta: { changes: 1 } } as D1Result;
        }
        return { success: true, meta: { changes: 0 } } as D1Result;
      }

      if (normalized.startsWith('UPDATE vaults SET manifest_iv = ?, manifest_version = ?, total_bytes = ?, manifest_ready = 1 WHERE id = ? AND manifest_version = ?')) {
        const [manifest_iv, manifest_version, total_bytes, id, expectedVersion] = params as [
          string,
          number,
          number,
          string,
          number,
        ];
        const rec = vaults.get(id);
        if (rec && rec.manifest_version === expectedVersion) {
          rec.manifest_iv = manifest_iv;
          rec.manifest_version = manifest_version;
          rec.total_bytes = total_bytes;
          rec.manifest_ready = 1;
          return { success: true, meta: { changes: 1 } } as D1Result;
        }
        return { success: true, meta: { changes: 0 } } as D1Result;
      }

      return { success: true, meta: { changes: 0 } } as D1Result;
    };

    const execFirst = <T>(): T | null => {
      if (normalized === 'SELECT 1 AS ok') return { ok: 1 } as T;
      if (normalized.startsWith('INSERT INTO rate_limits')) {
        const [bucket, nextReset, now] = params as [string, number, number];
        const existing = rateLimits.get(bucket);
        if (!existing || existing.reset_at_ms <= now) {
          rateLimits.set(bucket, { count: 1, reset_at_ms: nextReset });
          return { count: 1 } as T;
        }
        existing.count += 1;
        return { count: existing.count } as T;
      }
      if (normalized.startsWith('SELECT id FROM vaults WHERE id = ?')) {
        const [id] = params as [string];
        return vaults.has(id) ? ({ id } as T) : null;
      }
      if (normalized.startsWith('SELECT * FROM vaults WHERE id = ?')) {
        const [id] = params as [string];
        const rec = vaults.get(id);
        return (rec ? { ...rec } : null) as T | null;
      }
      if (normalized.startsWith("SELECT * FROM blob_tokens WHERE token = ? AND mode = 'upload'")) {
        const [token] = params as [string];
        const rec = tokens.get(token);
        return (rec && rec.mode === 'upload' ? { ...rec } : null) as T | null;
      }
      if (normalized.startsWith('SELECT id, status FROM files WHERE id = ? AND vault_id = ?')) {
        const [id, vaultId] = params as [string, string];
        const rec = files.get(id);
        return (rec && rec.vault_id === vaultId ? { id: rec.id, status: rec.status } : null) as T | null;
      }
      if (normalized.startsWith('SELECT COALESCE(SUM(size_bytes), 0) AS total FROM files')) {
        const [vaultId, excludeId] = params as [string, string];
        let total = 0;
        for (const f of files.values()) {
          if (f.vault_id === vaultId && f.status === 'committed' && f.id !== excludeId) {
            total += f.size_bytes;
          }
        }
        return { total } as T;
      }
      return null;
    };

    const execAll = <T>(): D1Result<T> => {
      if (normalized.startsWith('SELECT * FROM files WHERE vault_id = ?')) {
        const [vaultId] = params as [string];
        const rows = [...files.values()].filter((f) => f.vault_id === vaultId).map((f) => ({ ...f }));
        return { success: true, results: rows as T[], meta: { changes: 0 } } as D1Result<T>;
      }
      return { success: true, results: [], meta: { changes: 0 } } as D1Result<T>;
    };

    const stmt = {
      bind(...nextParams: unknown[]) {
        return makeStatement(sql, nextParams);
      },
      async first<T>() {
        return execFirst<T>();
      },
      async all<T>() {
        return execAll<T>();
      },
      async run() {
        return execRun();
      },
      _execRun: execRun,
    };
    return stmt as unknown as D1PreparedStatement;
  }

  const DB = {
    prepare: (sql: string) => makeStatement(sql),
    async batch(statements: D1PreparedStatement[]) {
      return statements.map((s) => (s as unknown as { _execRun: () => D1Result })._execRun());
    },
  } as unknown as D1Database;

  const VAULT_BUCKET = {
    async list() {
      return { objects: [], truncated: false };
    },
    async head(key: string) {
      const obj = r2Objects.get(key);
      return obj ? { key, size: obj.byteLength } : null;
    },
    async put(key: string, value: ArrayBuffer) {
      if (failNextManifestPut && key.endsWith('/manifest.enc')) {
        failNextManifestPut = false;
        throw new Error('Simulated R2 outage');
      }
      r2Objects.set(key, value);
    },
    async get(key: string) {
      const obj = r2Objects.get(key);
      if (!obj) return null;
      return { size: obj.byteLength, body: obj };
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        r2Objects.delete(k);
      }
    },
  } as unknown as R2Bucket;

  const env: Env = {
    DB,
    VAULT_BUCKET,
    ENVIRONMENT: 'production',
    APP_URL: 'https://vaultlink-app.pages.dev',
  };

  return {
    env,
    vaults,
    files,
    tokens,
    r2Objects,
    setFailNextManifestPut(val: boolean) {
      failNextManifestPut = val;
    },
  };
}

async function createSeededVault(env: Env, passphrase = 'worker-test-passphrase-1') {
  const salt = generateSaltBase64();
  const keys = await deriveVaultKeys(passphrase, salt);
  const enc = await encryptManifest(keys.encryptionKey, {
    version: 1,
    canary: CANARY_VALUE,
    vaultName: 'Worker Test Vault',
    files: [],
  });
  const createRes = await worker.fetch(
    new Request('https://vaultlink-api.example/api/vaults', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '203.0.113.10',
      },
      body: JSON.stringify({
        salt,
        manifestIv: enc.ivBase64,
        editTokenHash: keys.editTokenHashHex,
        ttlDays: 7,
      }),
    }),
    env
  );
  expect(createRes.status).toBe(201);
  const body = (await createRes.json()) as {
    vaultId: string;
    manifestUploadUrl: string;
    manifestVersion: number;
  };
  return { ...body, keys, enc };
}

describe('Cloudflare Worker hardening', () => {
  it('sets strict API-only CSP and X-Frame-Options: DENY', async () => {
    const { env } = createMockEnv();
    const res = await worker.fetch(
      new Request('https://vaultlink-api.example/health', { method: 'GET' }),
      env
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'"
    );
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('strict-transport-security')).toContain('max-age=31536000');
  });

  it('rejects oversized or mismatched Content-Length before reading upload body', async () => {
    const { env } = createMockEnv();
    const created = await createSeededVault(env);

    let readCalled = false;
    const oversizedReq = new Request(`https://vaultlink-api.example${created.manifestUploadUrl}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(MAX_MANIFEST_BYTES + 1),
        'CF-Connecting-IP': '203.0.113.10',
      },
      body: 'tiny',
    });
    Object.defineProperty(oversizedReq, 'arrayBuffer', {
      value: async () => {
        readCalled = true;
        return new ArrayBuffer(4);
      },
    });

    const oversizedRes = await worker.fetch(oversizedReq, env);
    expect(oversizedRes.status).toBe(413);
    expect(readCalled).toBe(false);

    const fileId = crypto.randomUUID();
    const presignRes = await worker.fetch(
      new Request(`https://vaultlink-api.example/api/vaults/${created.vaultId}/files/presign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Edit-Token': created.keys.editTokenHex,
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({ fileId, sizeBytes: 128 }),
      }),
      env
    );
    expect(presignRes.status).toBe(201);
    const presignBody = (await presignRes.json()) as { uploadUrl: string };

    const mismatchReq = new Request(`https://vaultlink-api.example${presignBody.uploadUrl}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(MAX_ENCRYPTED_FILE_BYTES + 1),
        'CF-Connecting-IP': '203.0.113.10',
      },
      body: 'tiny',
    });
    Object.defineProperty(mismatchReq, 'arrayBuffer', {
      value: async () => {
        readCalled = true;
        return new ArrayBuffer(4);
      },
    });
    const overFileRes = await worker.fetch(mismatchReq, env);
    expect(overFileRes.status).toBe(413);
    expect(readCalled).toBe(false);

    const badLenReq = new Request(`https://vaultlink-api.example${presignBody.uploadUrl}`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': '64',
        'CF-Connecting-IP': '203.0.113.10',
      },
      body: 'tiny',
    });
    Object.defineProperty(badLenReq, 'arrayBuffer', {
      value: async () => {
        readCalled = true;
        return new ArrayBuffer(4);
      },
    });
    const badLenRes = await worker.fetch(badLenReq, env);
    expect(badLenRes.status).toBe(400);
    expect(readCalled).toBe(false);
  });

  it('rolls back D1 manifest state and deletes upload token if R2 put fails', async () => {
    const mock = createMockEnv({ failNextManifestPut: false });
    const created = await createSeededVault(mock.env);

    // Initial manifest upload succeeds
    const initRes = await worker.fetch(
      new Request(`https://vaultlink-api.example${created.manifestUploadUrl}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: created.enc.ciphertext,
      }),
      mock.env
    );
    expect(initRes.status).toBe(200);
    const before = { ...mock.vaults.get(created.vaultId)! };

    // Second manifest commit fails during R2 put
    const nextEnc = await encryptManifest(created.keys.encryptionKey, {
      version: 1,
      canary: CANARY_VALUE,
      vaultName: 'Renamed Vault',
      files: [],
    });
    const commitRes = await worker.fetch(
      new Request(`https://vaultlink-api.example/api/vaults/${created.vaultId}/manifest`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-Edit-Token': created.keys.editTokenHex,
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({
          expectedVersion: before.manifest_version,
          manifestIv: nextEnc.ivBase64,
          committedFileIds: [],
        }),
      }),
      mock.env
    );
    expect(commitRes.status).toBe(200);
    const commitBody = (await commitRes.json()) as { manifestUploadUrl: string };
    const uploadToken = commitBody.manifestUploadUrl.split('/').pop()!;

    mock.setFailNextManifestPut(true);
    const failedRes = await worker.fetch(
      new Request(`https://vaultlink-api.example${commitBody.manifestUploadUrl}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/octet-stream',
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: nextEnc.ciphertext,
      }),
      mock.env
    );
    expect(failedRes.status).toBe(500);

    const after = mock.vaults.get(created.vaultId)!;
    expect(after.manifest_version).toBe(before.manifest_version);
    expect(after.manifest_iv).toBe(before.manifest_iv);
    expect(after.manifest_ready).toBe(before.manifest_ready);
    expect(mock.tokens.has(uploadToken)).toBe(false);
  });

  it('returns 409 when presigning a fileId that collides with another vault', async () => {
    const mock = createMockEnv();
    const vaultA = await createSeededVault(mock.env, 'vault-a-passphrase-1');
    const vaultB = await createSeededVault(mock.env, 'vault-b-passphrase-2');
    const sharedFileId = crypto.randomUUID();

    const first = await worker.fetch(
      new Request(`https://vaultlink-api.example/api/vaults/${vaultA.vaultId}/files/presign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Edit-Token': vaultA.keys.editTokenHex,
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({ fileId: sharedFileId, sizeBytes: 64 }),
      }),
      mock.env
    );
    expect(first.status).toBe(201);
    const tokenCountAfterFirst = mock.tokens.size;

    const collision = await worker.fetch(
      new Request(`https://vaultlink-api.example/api/vaults/${vaultB.vaultId}/files/presign`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Edit-Token': vaultB.keys.editTokenHex,
          'CF-Connecting-IP': '203.0.113.10',
        },
        body: JSON.stringify({ fileId: sharedFileId, sizeBytes: 64 }),
      }),
      mock.env
    );
    expect(collision.status).toBe(409);
    expect(mock.tokens.size).toBe(tokenCountAfterFirst);
  });
});
