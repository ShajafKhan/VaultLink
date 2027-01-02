import { fileBlobKey, manifestBlobKey } from './crypto';
import type { Env } from './env';

const ORPHAN_PENDING_TTL_MS = 60 * 60 * 1000;

export async function deleteVaultBlobsFromR2(
  bucket: R2Bucket,
  vaultId: string,
  fileIds: string[]
): Promise<void> {
  const keys = [manifestBlobKey(vaultId), ...fileIds.map((id) => fileBlobKey(vaultId, id))];
  for (let i = 0; i < keys.length; i += 1000) {
    await bucket.delete(keys.slice(i, i + 1000));
  }
  // Also sweep any leftover objects under vaults/{id}/ in case of partial uploads
  let cursor: string | undefined;
  do {
    const listed = await bucket.list({ prefix: `vaults/${vaultId}/`, cursor });
    if (listed.objects.length > 0) {
      await bucket.delete(listed.objects.map((o) => o.key));
    }
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
}

export async function purgeVault(env: Env, vaultId: string): Promise<boolean> {
  const existing = await env.DB.prepare('SELECT id FROM vaults WHERE id = ?')
    .bind(vaultId)
    .first<{ id: string }>();
  if (!existing) return false;

  const files = await env.DB.prepare('SELECT id FROM files WHERE vault_id = ?')
    .bind(vaultId)
    .all<{ id: string }>();
  const fileIds = (files.results ?? []).map((r) => r.id);

  await deleteVaultBlobsFromR2(env.VAULT_BUCKET, vaultId, fileIds);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM vault_access_grants WHERE vault_id = ?').bind(vaultId),
    env.DB.prepare('DELETE FROM blob_tokens WHERE vault_id = ?').bind(vaultId),
    env.DB.prepare('DELETE FROM files WHERE vault_id = ?').bind(vaultId),
    env.DB.prepare('DELETE FROM vaults WHERE id = ?').bind(vaultId),
  ]);
  return true;
}

export async function runScheduledCleanup(env: Env): Promise<{
  expiredVaultsPurged: number;
  abandonedVaultsPurged: number;
  orphanFilesPurged: number;
}> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const orphanCutoffIso = new Date(nowMs - ORPHAN_PENDING_TTL_MS).toISOString();

  // 1. Expired vaults
  const expired = await env.DB.prepare('SELECT id FROM vaults WHERE expires_at < ? LIMIT 200')
    .bind(nowIso)
    .all<{ id: string }>();
  let expiredVaultsPurged = 0;
  for (const row of expired.results ?? []) {
    if (await purgeVault(env, row.id)) expiredVaultsPurged += 1;
  }

  // 2. Abandoned uninitialized vaults older than 1 hour
  const abandoned = await env.DB.prepare(
    'SELECT id FROM vaults WHERE manifest_ready = 0 AND created_at < ? LIMIT 200'
  )
    .bind(orphanCutoffIso)
    .all<{ id: string }>();
  let abandonedVaultsPurged = 0;
  for (const row of abandoned.results ?? []) {
    if (await purgeVault(env, row.id)) abandonedVaultsPurged += 1;
  }

  // 3. Orphaned pending file rows and blobs older than 1 hour
  const orphans = await env.DB.prepare(
    "SELECT id, vault_id FROM files WHERE status = 'pending' AND created_at < ? LIMIT 500"
  )
    .bind(orphanCutoffIso)
    .all<{ id: string; vault_id: string }>();
  let orphanFilesPurged = 0;
  for (const row of orphans.results ?? []) {
    await env.VAULT_BUCKET.delete(fileBlobKey(row.vault_id, row.id));
    await env.DB.prepare("DELETE FROM files WHERE id = ? AND status = 'pending'")
      .bind(row.id)
      .run();
    orphanFilesPurged += 1;
  }

  // 4. Expired blob tokens, rate-limit buckets, and sessions
  await env.DB.batch([
    env.DB.prepare('DELETE FROM blob_tokens WHERE expires_at_ms <= ? OR used = 1').bind(nowMs),
    env.DB.prepare('DELETE FROM rate_limits WHERE reset_at_ms <= ?').bind(nowMs),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(nowIso),
  ]);

  // 5. Expired/used multi-auth tokens and WebAuthn challenges (guarded if migration 0002 is pending)
  try {
    await env.DB.batch([
      env.DB.prepare('DELETE FROM email_login_tokens WHERE expires_at_ms <= ? OR used = 1').bind(nowMs),
      env.DB.prepare('DELETE FROM webauthn_challenges WHERE expires_at_ms <= ? OR used = 1').bind(nowMs),
    ]);
  } catch {
    // Migration 0002 tables not present yet
  }

  return { expiredVaultsPurged, abandonedVaultsPurged, orphanFilesPurged };
}
