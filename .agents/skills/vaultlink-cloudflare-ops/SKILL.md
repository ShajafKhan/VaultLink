---
name: vaultlink-cloudflare-ops
description: >-
  Runbook for deploying, verifying, and auditing VaultLink's split-origin
  Cloudflare Pages + Workers + D1 + R2 stack. Use when updating
  worker/wrangler.jsonc, public/_headers, API URLs, running live E2E checks,
  or preparing a VaultLink release.
---

# VaultLink Cloudflare Ops & Verification

## 1. Pre-Deploy Parity Checks
1. Confirm `git status` is clean and `worker/wrangler.jsonc` matches production (`database_id`, `ENVIRONMENT: "production"`, `APP_URL`).
2. Confirm `public/_headers` exists and includes:
   - `Strict-Transport-Security: max-age=31536000; includeSubDomains`
   - `Referrer-Policy: no-referrer`
   - `Content-Security-Policy` with `connect-src` listing the Worker API origin and `https://challenges.cloudflare.com`, plus `frame-src`/`object-src` `blob:` for PDF previews.
3. Run `npm run lint`, `npm run worker:typecheck`, `npm test`, and `npm run build` (with `VITE_API_BASE_URL` set to the Worker URL for Pages builds).

## 2. Live Verification (Read-Only / Zero Leftover Data)
1. API checks (`curl -sS -D -`):
   - `GET /health` -> `200` (`d1: "ok"`, `r2: "ok"`), `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.
   - `OPTIONS /api/vaults` -> `204` for `APP_URL`, `403` for an untrusted origin.
   - `DELETE /api/admin/vaults/nonexistent` (no auth) -> `401` (confirms `ADMIN_API_KEY` is bound; `503` means unset).
   - `GET /api/blob/download/invalidtoken123` -> `403` with `instance` redacted (`[redacted]`).
2. Pages checks (`curl -sS -D - -o /dev/null`):
   - Confirm `/`, `/v/test123`, and `/robots.txt` return CSP, HSTS, `Referrer-Policy: no-referrer`, and `X-Content-Type-Options: nosniff`.
3. Live E2E browser checks:
   - Test create, wrong passphrase, decrypt, preview, rename, replace, 2-tab `409 Conflict` + reload, Lock Vault, and delete.
   - **Never submit** the Report modal against production D1 (`abuse_reports` has no `ON DELETE CASCADE`); open and cancel only.
   - Delete every test vault at the end and confirm `POST /api/vaults/<id>/access` returns `404`.

## 3. Data & D1 Timestamp Rules
- Always pass `.toISOString()` on D1 `created_at` / `expires_at` inserts; never rely on SQLite `DEFAULT CURRENT_TIMESTAMP` (`YYYY-MM-DD HH:MM:SS`), because `cleanup.ts` compares strings against ISO-8601 (`' ' < 'T'`).
- After `03:00 UTC`, check Workers Observability logs for `scheduled_cleanup_complete` with zero errors or leaked tokens.
