# Backlog

## Now (Active Slice: Handoff Audit Fixes, Automated Tests & Cloudflare Persistence)
- [x] **Handoff Security & Hygiene Fixes (From Audit)**
  - [x] Fix non-atomic manifest commit ordering in `server.ts:340-370` (validate `MAX_VAULT_BYTES` before mutating file statuses or deleting blobs).
  - [x] Redact `/api/blob/(upload|download)/<token>` paths in structured logs (`server.ts:255-286`).
  - [x] Fix `X-Forwarded-For` rate-limit spoofing (`server.ts:208-214`) and add rate limits to `presign`, `PUT /manifest`, `GET /files/:fileId`, `DELETE` routes, and `DELETE /api/admin/vaults/:id`.
  - [x] Add `Cache-Control: no-store` on all `/api/*` JSON responses, enforce `APP_URL` CORS allowlist, and add CSP + HSTS headers.
  - [x] Add 12-byte IV length check in `src/crypto/engine.ts:164-178`.
  - [x] Add `.gitignore`, clean `metadata.json`, remove duplicate root `favicon.ico`, add `public/robots.txt`, remove em dashes in `index.html` and `src/App.tsx`, and bump sub-44px touch targets to `min-h-[44px]`.
  - [x] Wire Cloudflare Turnstile widget into `CreateVaultPage.tsx` and `VaultPage.tsx` conditionally via `GET /api/config`.
- [x] **Automated Crypto & API Test Suite**
  - [x] Add Vitest unit tests for `src/crypto/engine.ts` (PBKDF2 600k + HKDF separation, UTF-8 hex `editTokenHashHex`, unique 12-byte IVs, `"vaultlink:ok"` canary rejection vs corrupted data, safe preview MIME allowlist).
  - [x] Add Vitest unit tests for `src/shared/schemas.ts` validation boundaries.
  - [x] Add API integration tests covering create, decrypt, `403` bad edit token, `409 Conflict` version race, `413` quota overflow rollback safety, report, and admin takedown.
- [x] **Cloudflare Workers + D1 + R2 Migration (`docs/ARCHITECTURE.md`)**
  - [x] Scaffold `worker/` with `wrangler.toml` / `wrangler.jsonc` and D1 migration `migrations/0001_init.sql` (including indexes on `expires_at`, `(vault_id, status)`, and `abuse_reports.vault_id`).
  - [x] Port all API endpoints and RFC 7807 error helpers from `server.ts` to Cloudflare Worker + D1 transactions + R2 blob storage (`50 MB/file`, `250 MB/vault`).
  - [x] Update `GET /health` to verify live D1 and R2 bindings.
  - [x] Implement daily Cloudflare Cron Trigger (`0 3 * * *`) to purge expired vaults, abandoned uninitialized vaults, and orphaned `'pending'` R2 blobs.
  - [x] Provision live D1 (`vaultlink-db`), R2 (`vaultlink-blobs`), Worker (`vaultlink-api`), and Pages (`vaultlink-app`) with `public/_headers` security headers and verified live E2E flows.
  - [ ] Retain `server.ts` + Express for `tests/api.test.ts` until test cutover is explicitly approved.

## Next (Release Gates & Optional Dashboard)
- [ ] **End-to-End Verification & Release Gates**
  - [x] Live browser verification across create, wrong passphrase, decrypt, text/PNG/PDF `blob:` previews, add/rename/replace, 2-tab `409 Conflict` + reload, theme toggle, mobile `390x844`, Report modal render, and delete.
  - [x] Add Worker integration tests (`tests/worker.test.ts`) covering API CSP, `Content-Length` pre-check, compensating D1 rollback on R2 failure, and cross-vault `fileId` collision `409`.
  - [ ] Add checked-in Playwright E2E suite for CI, enable Turnstile (`VITE_TURNSTILE_SITE_KEY` + `TURNSTILE_SECRET_KEY`), bind custom domain + `workers_dev: false`, confirm `03:00 UTC` cron log (`scheduled_cleanup_complete`), and tag `v1.0.0`.
  - [x] Run `npm audit --omit=dev` (0 vulnerabilities after `zod` v4 upgrade), add GitHub Actions CI (`.github/workflows/ci.yml`), and verify production builds.
- [x] **Multi-Provider Optional Dashboard & Auth Pages**
  - [x] Implement `/api/auth/google`, `/api/auth/github`, `/api/auth/email/{request,verify}`, `/api/auth/passkeys/*`, `/api/auth/logout`, `GET /api/dashboard/vaults`, and `POST /api/dashboard/vaults/:id/link`.
  - [x] Add conflict-free D1 migration `worker/migrations/0002_multi_auth.sql` (`auth_identities`, `email_login_tokens`, `webauthn_credentials`, `webauthn_challenges`) linking verified emails across providers.
  - [x] Add dedicated prerendered `/login`, `/signup`, and `/forgot-password` pages separating passwordless account access from non-recoverable vault passphrases.
  - [x] Update `/dashboard` with linked-provider badges, Passkey device management, Link Existing Vault modal, mobile cards, and caution delete modal with hold-to-delete.

## Later / Parking Lot
- [x] Client-side "Download All as ZIP" (`fflate`) decrypting files sequentially in browser memory.
- [ ] Chunked streaming AES-GCM encryption if file size caps are raised above 50 MB.

## Completed (Built in Google AI Studio Prototype)
- [x] Vite 6 + React 19 + TypeScript (`strict: true`) + Tailwind v4 setup with `oklch()` dark/light tokens, `IBM Plex Sans` / `IBM Plex Mono`, and zero-FOUC theme script.
- [x] `src/crypto/engine.ts` (`PBKDF2-SHA-256` 600k + `HKDF-SHA-256` key/`edit_token` separation, `AES-256-GCM`, `"vaultlink:ok"` canary, passphrase generator & strength meter, MIME/filename sanitization).
- [x] `src/shared/schemas.ts` (Zod API & manifest contracts) and `src/api/client.ts` (`AbortController` timeouts, GET backoff retries, RFC 7807 `ApiError`).
- [x] Home (`/`) upload flow, `VaultCreatedModal` with scannable SVG QR code, and `/v/:vaultId` decryption gate + decrypted workspace (Add, Preview with `URL.revokeObjectURL()`, Download, Rename, Replace, Delete, URL-synced search/sort, `409 Conflict` banner, Lock Vault, Report Modal, Delete Vault).
- [x] Supporting pages (`/dashboard` disabled state, `/privacy`, `/terms`, branded `404`, `ErrorBoundary`, focus-trapped accessible `Modal` + `ConfirmModal`).
