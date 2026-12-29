# VaultLink Deployment Checklist (Cloudflare Workers + D1 + R2)

## Pre-Flight (Local)
- [ ] `.gitignore` exists and ignores `node_modules/`, `dist/`, `.env`, `.env.*` (except `.env.example`), `.dev.vars`, and `.wrangler/`
- [ ] `git status` is clean; zero secrets or `localhost` URLs remain in client or Worker code
- [ ] `metadata.json` AI Studio artifact removed or cleaned; duplicate root `favicon.ico` removed
- [ ] Automated Vitest crypto tests pass (PBKDF2 600k + HKDF separation, `"vaultlink:ok"` canary failure vs corruption, unique 12-byte IVs, UTF-8 hex `edit_token` hash parity)
- [ ] API integration tests pass (atomic manifest commits, `409 Conflict` race, `413` quota rejection without data loss, `403` invalid `X-Edit-Token`)
- [ ] `npm run lint` (`tsc --noEmit`), `npm run build`, and dependency audit (`npm audit`) pass cleanly

## Cloudflare Setup
- [ ] D1 database created (`vaultlink-db`) and `0001_init.sql` (including indexes on `vaults.expires_at`, `vault_files(vault_id, status)`, and `abuse_reports.vault_id`) validated via `wrangler d1 migrations apply --local` before `--remote`
- [ ] R2 bucket created (`vaultlink-blobs`) and bound to Worker; `50 MB/file` and `250 MB/vault` caps enforced server-side
- [ ] Daily Cron Trigger (`0 3 * * *`) configured in `wrangler.toml` / `wrangler.jsonc` for expired vault and orphaned `'pending'` blob cleanup
- [ ] Secrets uploaded via `wrangler secret put` (never committed in `wrangler.toml`, `wrangler.jsonc`, or Git):
  - `ADMIN_API_KEY`
  - `TURNSTILE_SECRET_KEY`
  - `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` (if signing R2 URLs via S3 API)
  - Optional: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_SECRET`
- [ ] Frontend build env var `VITE_TURNSTILE_SITE_KEY` configured in Cloudflare Pages project settings
- [ ] `compatibility_date` pinned in Wrangler config and verified in preview before production
- [ ] Production `workers_dev = false` (and preview URLs disabled or access-protected) once bound to custom domain so attackers cannot bypass WAF/rate limits
- [ ] Restrictive CORS origin allowlist (`APP_URL`), Turnstile verification, and Cloudflare WAF/rate-limiting rules active

## Post-Deploy Verification (Live URL)
- [ ] `GET /health` exercises live D1 and R2 bindings and returns `200`
- [ ] `GET /api/config` returns expected `turnstileEnabled` and size limits
- [ ] End-to-end check on mobile and incognito desktop: Create vault -> upload file -> open `/v/:vaultId` -> test wrong passphrase (distinct canary error) -> decrypt -> preview -> rename/replace/delete -> trigger `409 Conflict` across two tabs -> Lock Vault
- [ ] Verify security headers on live responses: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on `/api/*`
- [ ] Verify Worker logs contain request IDs and zero raw passphrases, edit tokens, or `/api/blob/*` tokens
- [ ] Tag release: `git tag v1.0.0 && git push --tags`

## Rollback Plan
- Previous known-good Git tag / Cloudflare deployment ID: `[record before deploy]`
- Worker rollback: `wrangler rollback`
- Pages rollback: Promote previous deployment in Cloudflare Pages dashboard
- D1 recovery: Restore via Cloudflare D1 Time Travel (7-day window on Free tier) or scheduled `wrangler d1 export`
