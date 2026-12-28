# Backlog

## Now (Active Slice)
- [ ] **Vertical Slice 1: Scaffolding + Crypto Engine + End-to-End Vault Create & Decrypt**
  - [ ] Initialize Vite + React + TypeScript (`strict: true`) frontend with `oklch()` tokens and FOUC-free theme script.
  - [ ] Initialize Cloudflare Worker (`wrangler`) with D1 migration `0001_init.sql`, R2 bindings, Zod validation, RFC 7807 error helper, structured JSON logger, security headers, and `GET /health`.
  - [ ] Implement `src/crypto/engine.ts` (`PBKDF2` + `HKDF` -> `AES-256-GCM` key + `edit_token`, fresh 12-byte IVs, `"vaultlink:ok"` canary manifest) with Vitest unit tests.
  - [ ] Implement `POST /api/vaults`, `POST /api/vaults/:id/files/presign`, `POST /api/vaults/:id/access`, and `GET /api/vaults/:id/files/:fileId` with Turnstile verification and 50 MB / 250 MB caps.
  - [ ] Build Home (`/`) upload flow (12-char min passphrase, TTL 7/30/90/360d, Turnstile, Created Modal with SVG QR) and Decryption Gate + File List (`/v/:vaultId`) with inline preview (`URL.revokeObjectURL()`) and `Lock Vault`.

## Next
- [ ] **Vertical Slice 2: Vault Modification, Optimistic Locking & Abuse Controls**
  - [ ] Implement `PUT /api/vaults/:id/manifest` (`manifest_version` optimistic locking returning `409 Conflict`), `DELETE /api/vaults/:id/files/:fileId`, and `DELETE /api/vaults/:id` with constant-time `X-Edit-Token` verification.
  - [ ] Add UI actions for Add Files, Rename, Replace, Delete, URL-synced search/sort, and non-destructive `409 Conflict` reload banner.
  - [ ] Implement `POST /api/vaults/:id/report`, `DELETE /api/admin/vaults/:id` (Admin Kill-Switch), and Report Vault modal.
  - [ ] Implement daily Cloudflare Cron Trigger for expired vaults and orphaned `'pending'` R2 blobs.
- [ ] **Vertical Slice 3: Optional Google OAuth Dashboard & Release Gates**
  - [ ] Implement `/api/auth/google`, `/api/auth/google/callback`, `/api/auth/logout` (`HttpOnly; Secure; SameSite=Lax`), and `GET /api/dashboard/vaults`.
  - [ ] Build `/dashboard` UI, React Error Boundary, custom `404` page, Privacy Policy, Terms of Service, and per-route SEO/OG metadata.
  - [ ] Add Playwright E2E tests, run `npm audit`, and verify Lighthouse / WCAG AA compliance.

## Later / Parking Lot
- [ ] Client-side "Download All as ZIP" (`fflate`).
- [ ] Create `docs/PROMPTS.md`, `docs/DEPLOY.md`, and `docs/DECISIONS.md` (ADR log).
- [ ] Additional third-party OAuth providers (GitHub / Apple) for the optional dashboard.
