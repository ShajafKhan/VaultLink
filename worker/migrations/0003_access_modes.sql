-- VaultLink access control modes and per-vault email allowlist
-- Additive migration: existing vaults default to 'guest' access mode.

ALTER TABLE vaults ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'guest';

CREATE TABLE IF NOT EXISTS vault_access_grants (
  vault_id TEXT NOT NULL,
  email TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (vault_id, email),
  FOREIGN KEY (vault_id) REFERENCES vaults(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_vault_access_grants_email ON vault_access_grants(LOWER(email));
