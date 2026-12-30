# VaultLink Deployment Checklist (Cloudflare Workers + D1 + R2)

## Pre-Flight (Local)
- [x] `.gitignore` exists and ignores `node_modules/`, `dist/`, `.env`, `.env.*` (except `.env.example`), `.dev.vars`, and `.wrangler/`
- [x] `git status` is clean; zero secrets or `localhost` URLs remain in client or Worker code
- [x] `metadata.json` AI Studio artifact removed or cleaned; duplicate root `favicon.ico` removed
- [x] Automated Vitest crypto tests pass (PBKDF2 600k + HKDF separation, `"vaultlink:ok"` canary failure vs corruption, unique 12-byte IVs, UTF-8 hex `edit_token` hash parity)
- [x] API integration tests pass (atomic manifest commits, `409 Conflict` race, `413` quota rejection without data loss, `403` invalid `X-Edit-Token`, Worker hardening tests)
- [x] `npm run lint` (`tsc --noEmit`), `npm run worker:typecheck`, `npm run build`, and dependency audit (`npm audit --omit=dev`) reviewed

## Cloudflare Setup
- [x] D1 database created (`vaultlink-db`) and `0001_init.sql` (including indexes on `vaults.expires_at`, `files(vault_id, status)`, and `abuse_reports.vault_id`) applied via `wrangler d1 migrations apply --local` and `--remote`
- [x] R2 bucket created (`vaultlink-blobs`) and bound to Worker; `50 MB/file` and `250 MB/vault` caps enforced server-side
- [x] Daily Cron Trigger (`0 3 * * *`) configured in `worker/wrangler.jsonc` for expired vault and orphaned `'pending'` blob cleanup
- [x] `ADMIN_API_KEY` secret uploaded via `wrangler secret put` (never committed in Git)
- [ ] Optional secrets uploaded via `wrangler secret put`:
  - `TURNSTILE_SECRET_KEY`
  - `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` (if signing R2 URLs via S3 API)
  - Optional Google OAuth: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (and optional `GOOGLE_REDIRECT_URI`, defaults to `<worker-origin>/api/auth/google/callback`)
- [ ] Frontend build env var `VITE_TURNSTILE_SITE_KEY` configured in Cloudflare Pages project settings
- [x] `compatibility_date` pinned in `worker/wrangler.jsonc` (`2026-01-01`)
- [ ] Production `workers_dev = false` (and preview URLs disabled or access-protected) once bound to custom domain so attackers cannot bypass WAF/rate limits
- [x] Restrictive CORS origin allowlist (`APP_URL: "https://vaultlink-app.pages.dev"`) and Pages `public/_headers` active; enable Turnstile/WAF before broad public launch

## Post-Deploy Verification (Live URL)
- [x] `GET /health` exercises live D1 and R2 bindings and returns `200`
- [x] `GET /api/config` returns expected `turnstileEnabled` and size limits
- [x] End-to-end check on mobile (`390x844`) and desktop: Create vault -> upload file -> open `/v/:vaultId` -> test wrong passphrase (distinct canary error) -> decrypt -> preview (text/PNG/PDF `blob:`) -> add/rename/replace/delete -> trigger `409 Conflict` across two tabs + Reload latest -> Lock Vault
- [x] Verify security headers on live responses: `Content-Security-Policy`, `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on `/api/*`
- [ ] Verify Worker logs after `03:00 UTC` show `scheduled_cleanup_complete` with request IDs and zero raw passphrases, edit tokens, or `/api/blob/*` tokens
- [ ] Tag release: `git tag v1.0.0 && git push --tags`

## Rollback Plan
- Previous known-good Git tag / Cloudflare deployment ID: `[record before deploy]`
- Worker rollback: `wrangler rollback`
- Pages rollback: Promote previous deployment in Cloudflare Pages dashboard
- D1 recovery: Restore via Cloudflare D1 Time Travel (7-day window on Free tier) or scheduled `wrangler d1 export`
