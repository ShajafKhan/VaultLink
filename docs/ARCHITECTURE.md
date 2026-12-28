# System Architecture: VaultLink

## 1. High-Level Overview
VaultLink uses a **Zero-Knowledge Client-Side Encryption** architecture running exclusively on Cloudflare (Pages, Workers, D1, R2, and Turnstile).

```text
[ User Browser (Client) ]
   │  1. Derives Master Key (PBKDF2) -> HKDF -> AES-256-GCM Key + edit_token
   │  2. Encrypts file bytes, canary, & JSON manifest locally via Web Crypto API
   │
   ├──► [ Cloudflare Worker (API) ] ──► [ Cloudflare D1 (SQLite DB) ]
   │         (Zod, Turnstile, rate limits, Google OAuth, R2 signer, /health)
   │
   └──► [ Cloudflare R2 (Object Storage) ]
             (Stores opaque encrypted binary blobs, $0 egress)
```

---

## 2. Cryptographic Specification

### 2.1 Key Derivation & Domain Separation
1. **Master Secret:** `PBKDF2` with `SHA-256`, `600,000` iterations, and a per-vault 16-byte random `salt` (`crypto.getRandomValues(new Uint8Array(16))`).
2. **HKDF Expansion:** Expand the master secret with `HKDF-SHA-256` using two distinct info strings:
   - `info = "vaultlink-enc-v1"` -> 256-bit `AES-GCM` `CryptoKey` (`extractable: false`), held strictly in volatile memory.
   - `info = "vaultlink-edit-v1"` -> 256-bit raw `edit_token` (hex-encoded and sent in `X-Edit-Token` on mutating requests).

### 2.2 Encryption Format
Every file and manifest is encrypted independently with `AES-256-GCM`:
- **IV (Nonce):** 12 bytes (`Uint8Array(12)`), freshly generated via `crypto.getRandomValues()` for every encryption operation. Never reuse an IV with the same key.
- **Ciphertext:** `AES-GCM` output including the 128-bit authentication tag.

### 2.3 Encrypted Manifest & Verification Canary
Filenames, MIME types, and file sizes are encrypted inside a single JSON manifest (`manifest.enc`) stored in R2. The server only sees random UUIDs and byte lengths. The manifest includes a fixed verification canary (`"vaultlink:ok"`) so the client can distinguish an invalid passphrase from a corrupted file blob:
```json
{
  "version": 1,
  "canary": "vaultlink:ok",
  "vaultName": "Personal Documents",
  "files": [
    {
      "id": "uuid-v4",
      "name": "passport_scan.pdf",
      "mimeType": "application/pdf",
      "size": 1048576,
      "iv": "base64-encoded-12-bytes",
      "uploadedAt": "2026-12-29T00:00:00Z"
    }
  ]
}
```

### 2.4 Authorization & Optimistic Locking
- **Read Verification:** Client downloads `manifest.enc` and decrypts it. `OperationError` or missing `"vaultlink:ok"` canary indicates an invalid passphrase.
- **Write/Delete Authorization:** Worker hashes incoming `X-Edit-Token` with `SHA-256` and compares it against `vaults.edit_token_hash` using constant-time comparison before issuing upload/delete presigned URLs or committing manifest updates.
- **Optimistic Locking:** Every vault tracks a `manifest_version` integer (starts at `1`). Any manifest commit must supply `expectedVersion`. The Worker executes `UPDATE vaults SET manifest_iv = ?, manifest_version = manifest_version + 1 WHERE id = ? AND manifest_version = ?`. If `changes === 0`, the Worker returns `409 Conflict` (RFC 7807) so the client can reload the latest manifest instead of overwriting concurrent edits.

---

## 3. Database Schema (Cloudflare D1)
All schema changes live in versioned SQL migration files under `worker/migrations/`. Multi-step writes execute inside D1 batch/transactions.

### Table: `users` (Optional Google OAuth Dashboard)
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `google_sub` | `TEXT UNIQUE NOT NULL` | Google OAuth subject identifier |
| `email` | `TEXT NOT NULL` | User email for display in dashboard |
| `created_at` | `TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP` | Account creation timestamp |

### Table: `sessions`
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `TEXT PRIMARY KEY` | Cryptographically random session ID (`HttpOnly; Secure; SameSite=Lax` cookie) |
| `user_id` | `TEXT NOT NULL` | Foreign key to `users.id` (`ON DELETE CASCADE`) |
| `expires_at` | `TEXT NOT NULL` | ISO-8601 session expiration |

### Table: `vaults`
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `TEXT PRIMARY KEY` | 10-char URL-safe random ID |
| `owner_user_id` | `TEXT NULL` | Optional FK to `users.id` (`ON DELETE SET NULL`) for dashboard listing |
| `salt` | `TEXT NOT NULL` | Base64-encoded 16-byte PBKDF2 salt |
| `manifest_iv` | `TEXT NOT NULL` | Base64-encoded 12-byte IV for `manifest.enc` |
| `manifest_version` | `INTEGER NOT NULL DEFAULT 1` | Optimistic locking version counter |
| `edit_token_hash` | `TEXT NOT NULL` | Hex-encoded SHA-256 hash of `edit_token` |
| `total_bytes` | `INTEGER NOT NULL DEFAULT 0` | Enforces 250 MB free-tier quota |
| `expires_at` | `TEXT NOT NULL` | Mandatory ISO-8601 TTL (7, 30, 90, or 360 days) |
| `created_at` | `TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP` | Creation timestamp |

### Table: `files`
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `TEXT PRIMARY KEY` | UUID matching R2 key (`vaults/{vault_id}/{file_id}`) |
| `vault_id` | `TEXT NOT NULL` | Foreign key to `vaults.id` (`ON DELETE CASCADE`) |
| `size_bytes` | `INTEGER NOT NULL` | Encrypted blob size in bytes (max 50 MB) |
| `status` | `TEXT NOT NULL DEFAULT 'pending'` | `'pending'` until committed, `'committed'` once uploaded |
| `created_at` | `TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP` | Upload timestamp |

### Table: `abuse_reports`
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `TEXT PRIMARY KEY` | UUID |
| `vault_id` | `TEXT NOT NULL` | Reported vault ID |
| `reason` | `TEXT NOT NULL` | Categorized reason + optional note |
| `created_at` | `TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP` | Report timestamp |

### Indexes
- `CREATE INDEX idx_files_vault_id ON files(vault_id);`
- `CREATE INDEX idx_files_pending ON files(status, created_at) WHERE status = 'pending';`
- `CREATE INDEX idx_vaults_expires_at ON vaults(expires_at);`
- `CREATE INDEX idx_vaults_owner ON vaults(owner_user_id) WHERE owner_user_id IS NOT NULL;`

---

## 4. API Contracts & Resilience (Cloudflare Worker)

### Public & Vault Endpoints
| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/health` | Liveness and readiness check (verifies D1 connectivity). |
| `POST` | `/api/vaults` | Verify Turnstile + Zod schema (TTL 7/30/90/360d), create vault row (attaching `owner_user_id` if signed in), return `vaultId` + presigned `PUT` URL for `manifest.enc`. |
| `POST` | `/api/vaults/:id/access` | Verify Turnstile token, return `salt`, `manifest_iv`, `manifest_version`, and short-lived presigned `GET` URL for `manifest.enc`. |
| `POST` | `/api/vaults/:id/files/presign` | Verify `X-Edit-Token`, enforce 50 MB file / 250 MB vault quota, insert `'pending'` file row, return presigned `PUT` URL. |
| `PUT` | `/api/vaults/:id/manifest` | Verify `X-Edit-Token` + `expectedVersion`, mark uploaded files `'committed'`, increment `manifest_version` (or return `409 Conflict`), return presigned `PUT` URL for `manifest.enc`. |
| `GET` | `/api/vaults/:id/files/:fileId` | Return short-lived presigned `GET` URL for the encrypted file blob. |
| `DELETE` | `/api/vaults/:id/files/:fileId` | Verify `X-Edit-Token`, delete blob from R2 and update D1 in a transaction. |
| `DELETE` | `/api/vaults/:id` | Verify `X-Edit-Token` (or authenticated `owner_user_id`), purge all R2 objects and D1 rows. |
| `POST` | `/api/vaults/:id/report` | Unauthenticated abuse report submission (rate-limited, Zod validated). |

### Optional Auth & Admin Endpoints
| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/auth/google` | Redirects to Google OAuth 2.0 consent screen with PKCE + CSRF `state`. |
| `GET` | `/api/auth/google/callback` | Exchanges code, upserts `users`, creates `sessions` row, sets `HttpOnly; Secure; SameSite=Lax` cookie. |
| `POST` | `/api/auth/logout` | Deletes session row and clears cookie. |
| `GET` | `/api/dashboard/vaults` | Returns vaults where `owner_user_id = current_user` (never returns keys or filenames). |
| `DELETE` | `/api/admin/vaults/:id` | Admin Kill-Switch (requires `Authorization: Bearer <ADMIN_API_KEY>`). Immediately purges R2 blobs and D1 rows. |

### Error Envelope (RFC 7807 Problem Details)
All API errors return `Content-Type: application/problem+json`:
```json
{
  "type": "https://vaultlink.app/errors/version-conflict",
  "title": "Vault was modified elsewhere",
  "status": 409,
  "detail": "Reload the vault to fetch the latest file list before saving changes.",
  "instance": "/api/vaults/8f92kLmP/manifest",
  "requestId": "req_01J..."
}
```

### Scheduled Cleanup (Cloudflare Cron Trigger)
A daily cron worker runs two cleanup passes:
1. **Expired Vaults:** Queries `vaults WHERE expires_at < CURRENT_TIMESTAMP`, deletes all associated R2 objects under `vaults/{id}/`, and deletes the D1 rows.
2. **Orphaned Blobs:** Queries `files WHERE status = 'pending' AND created_at < datetime('now', '-1 hour')`, removes the abandoned R2 objects, and deletes the pending rows.

### Security, Timeouts & Observability
- **Validation & SQL:** Zod validates all inputs at the Worker boundary. All D1 queries use bound parameters exclusively.
- **Security Headers:** Strict `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `X-Frame-Options: DENY`.
- **Client Resilience:** `src/api/` enforces `AbortController` timeouts and exponential backoff with jitter on idempotent `GET` retries.
- **Structured Logging:** Worker emits structured JSON logs with `requestId`, route, status, and duration. Passphrases, `edit_token` values, session IDs, and raw PII are never logged.
