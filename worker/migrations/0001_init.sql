-- VaultLink initial D1 schema (Cloudflare SQLite)
-- Matches docs/ARCHITECTURE.md + ADR-004 atomic manifest commit and rate limits

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  google_sub TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vaults (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NULL,
  salt TEXT NOT NULL,
  manifest_iv TEXT NOT NULL,
  manifest_version INTEGER NOT NULL DEFAULT 1,
  manifest_ready INTEGER NOT NULL DEFAULT 0,
  edit_token_hash TEXT NOT NULL,
  total_bytes INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS files (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS abuse_reports (
  id TEXT PRIMARY KEY,
  vault_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS blob_tokens (
  token TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  kind TEXT NOT NULL,
  vault_id TEXT NOT NULL,
  file_id TEXT NULL,
  expected_size_bytes INTEGER NULL,
  manifest_iv TEXT NULL,
  base_version INTEGER NULL,
  committed_file_ids TEXT NULL,
  removed_file_ids TEXT NULL,
  is_initial_manifest INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  expires_at_ms INTEGER NOT NULL,
  FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_files_vault_id ON files(vault_id);
CREATE INDEX IF NOT EXISTS idx_files_vault_status ON files(vault_id, status);
CREATE INDEX IF NOT EXISTS idx_files_pending ON files(status, created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_vaults_expires_at ON vaults(expires_at);
CREATE INDEX IF NOT EXISTS idx_vaults_owner ON vaults(owner_user_id) WHERE owner_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_abuse_reports_vault_id ON abuse_reports(vault_id);
CREATE INDEX IF NOT EXISTS idx_blob_tokens_expires_at ON blob_tokens(expires_at_ms);
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset_at ON rate_limits(reset_at_ms);
