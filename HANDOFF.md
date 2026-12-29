# Handoff: VaultLink

This document gives the next engineering session complete context to continue **VaultLink** without losing decisions or re-introducing fixed bugs.

## 1. Current State

- The imported GitHub repository (`ShajafKhan/VaultLink`) originally contained only documentation (`AGENTS.md`, `README.md`, `TODO.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DESIGN.md`) and no source code.
- A working full-stack **React 19 + Vite 6 + TypeScript (`strict: true`) + Express 4** app has been built and verified on port `3000` (`0.0.0.0`).
- Verification status:
  - `npm run lint` (`tsc --noEmit`): passing.
  - `npm run build` (`vite build`): passing.
  - Live end-to-end API + Web Crypto test suite against `http://127.0.0.1:3000`: passing (create vault, encrypt/decrypt manifest & files, wrong passphrase rejection, concurrent race `409`, stale version `409`, duplicate committed `fileId` `409`, bad `X-Edit-Token` `403`, atomic replace/delete, report vault, delete vault).
- **Important runtime caveat:** `server.ts` currently uses in-memory `Map` storage for vaults, files, blobs, tokens, reports, and rate limits. Data resets on server restart.

## 2. File Map

```text
/
├── AGENTS.md                  # Always-loaded security, anti-slop, and engineering contract
├── HANDOFF.md                 # This handoff document
├── README.md                  # Updated docs for the runnable app
├── TODO.md                    # Original backlog (checkboxes not yet synced)
├── docs/
│   ├── PRD.md                 # Product requirements
│   ├── ARCHITECTURE.md        # Target Cloudflare Worker + D1 + R2 architecture
│   └── DESIGN.md              # oklch() palette, typography, spacing, and screen specs
├── .env.example               # Optional ADMIN_API_KEY, TURNSTILE_*, APP_URL
├── index.html                 # Zero-FOUC theme script, IBM Plex fonts, meta tags
├── package.json               # npm scripts: dev (tsx server.ts), build, start, lint
├── tsconfig.json              # Strict TS config covering src/ and server.ts
├── vite.config.ts             # Vite + React + Tailwind v4 plugin
├── server.ts                  # Express API + in-memory store + Vite dev middleware
├── public/favicon.ico         # Static favicon (root favicon.ico also present)
└── src/
    ├── index.css              # Tailwind v4 + @custom-variant dark + oklch() tokens
    ├── main.tsx               # React 19 entry point
    ├── App.tsx                # History API SPA router, theme toggle, header/footer
    ├── shared/schemas.ts      # Zod schemas, constants (50MB/250MB/TTL), API types
    ├── crypto/engine.ts       # Web Crypto (PBKDF2 600k + HKDF + AES-256-GCM + helpers)
    ├── api/client.ts          # Typed fetch client (AbortController, GET retries, RFC 7807)
    ├── components/
    │   ├── ConfirmModal.tsx   # Confirmation modal replacing native dialogs
    │   ├── ErrorBoundary.tsx  # React error boundary fallback
    │   ├── Icons.tsx          # Minimal monochrome stroke SVG icons
    │   ├── Modal.tsx          # Focus-trapped, Escape-closing modal using useId()
    │   ├── PreviewModal.tsx   # Inline preview (image, pdf, text, audio, video)
    │   ├── QrCode.tsx         # XSS-safe SVG QR code from qrcode module matrix
    │   ├── ReportModal.tsx    # Abuse report modal (POST /api/vaults/:id/report)
    │   └── VaultCreatedModal.tsx
    └── pages/
        ├── CreateVaultPage.tsx
        ├── VaultPage.tsx
        ├── DashboardPage.tsx  # Honest placeholder while Google OAuth is disabled
        ├── LegalPages.tsx     # /privacy and /terms
        └── NotFoundPage.tsx   # Branded 404
```

## 3. Non-Negotiable Contracts

Read `AGENTS.md` before changing code:

- **Zero-Knowledge:** Plaintext files, filenames, MIME types, folder labels, and passphrases must never leave the browser. Encryption/decryption use native `crypto.subtle` only.
- **No Passphrase/Key Storage:** Keep derived `CryptoKey` (`extractable: false`) and `editTokenHex` strictly in volatile React memory. Never store them in `localStorage`, `sessionStorage`, cookies, URLs, or backend DBs.
- **Crypto Parameters:** `PBKDF2` (`SHA-256`, `600,000` iterations, 16-byte random salt) -> `HKDF-SHA-256` (`vaultlink-enc-v1` and `vaultlink-edit-v1`) -> `AES-256-GCM` with a fresh 12-byte IV per encryption.
- **Design Rules:** `oklch()` semantic tokens, `IBM Plex Sans` + `IBM Plex Mono`, `--radius: 6px`, `tabular-nums`, `>= 44x44px` touch targets, no static pill badges, no gradients/blur spam/emojis/em dashes/buzzwords.
- **No Fake Data:** Do not add fake logged-in users, fake metrics, or broken external URLs.

## 4. Critical Details & Fixed Bugs (Do Not Regress)

1. **`edit_token` Hash Convention (`src/crypto/engine.ts` + `server.ts`):**
   - Both client (`editTokenHashHex`) and server (`verifyEditToken`) hash the **UTF-8 bytes of the lowercase 64-char hex string** with `SHA-256` and compare with `crypto.timingSafeEqual`. Previously client hashed raw 32 bytes while server hashed the hex string, causing `403` on every mutation.
2. **QR Code Orientation (`src/components/QrCode.tsx`):**
   - `qrcode`'s `modules.get(row, col)` is row-major, so rendering uses `modules.get(y, x)` (not `x, y`).
3. **Atomic Manifest Commits (`server.ts` + `src/api/client.ts` + `src/pages/VaultPage.tsx`):**
   - `PUT /api/vaults/:id/manifest` validates `expectedVersion` and projects quota, but does **not** bump `manifestVersion` or mutate file statuses until `PUT /api/blob/upload/:token` receives the encrypted `manifest.enc` bytes.
   - Inside `PUT /api/blob/upload/:token`, the server re-checks `record.baseVersion === vault.manifestVersion` (`409 Conflict` if raced), then atomically applies `committedFileIds`, deletes `removedFileIds` (blobs + metadata), recomputes `totalBytes`, updates `manifestIv`, increments `manifestVersion` (unless `isInitialManifest`), and returns JSON `{ manifestVersion, totalBytes }`.
   - Duplicate committed `fileId` on `POST /api/vaults/:id/files/presign` returns `409`.
4. **Safe Preview MIME Enforcement (`src/crypto/engine.ts` + `src/pages/VaultPage.tsx`):**
   - `getSafePreviewMime()` forces `'application/pdf'` for PDF previews and allowlists image/audio/video MIME types so renamed `.pdf` files with `text/html` MIME cannot execute HTML inside an iframe.
   - Downloads always use `application/octet-stream` and `sanitizeFilename()`.
5. **Client Quota, Cleanup & Race Guards:**
   - Client quota checks include `GCM_TAG_OVERHEAD_BYTES` (16 bytes per file) so 5 x 50 MB files match server `250 MB` checks.
   - `CreateVaultPage.tsx` uses a `dragDepthRef` counter to prevent drag-leave flicker, sanitizes filenames/MIME types, and performs best-effort `deleteVault()` rollback if creation fails mid-upload.
   - `VaultPage.tsx` uses `activeObjectUrlRef` (revoked directly in unmount cleanup, `closePreview`, and `lockVault`), monotonic `previewRequestIdRef` and `metaRequestIdRef` to discard stale async responses, transparent one-time refresh if the manifest download token returns `403`, a quota check before file replace, and a Cancel button on inline rename.
   - `Modal.tsx` uses `useId()` for unique ARIA IDs and checks `previousFocusRef.current?.isConnected` before restoring focus.
   - `server.ts` omits `X-Frame-Options` intentionally so embedded preview iframes continue to work; `runCleanup()` purges expired vaults, abandoned uninitialized vaults (`!manifestReady` older than 1 hour), orphaned pending files, expired tokens, and stale rate-limit buckets.

## 5. Known Gaps & Gotchas

- **Volatile storage:** Replace the in-memory `Map` store in `server.ts` with persistent storage. If migrating to the target architecture in `docs/ARCHITECTURE.md`, port API routes to a Cloudflare Worker with D1 (`0001_init.sql`), R2 presigned URLs, and a daily Cron trigger.
- **Production start script (`package.json`):** `"start": "node server.ts"` may fail under plain Node without `tsx` or a compiled server build because of TypeScript syntax / import resolution. Verify and fix before deploying outside dev.
- **Turnstile frontend widget:** `server.ts` verifies `TURNSTILE_SECRET_KEY` if set, and `GET /api/config` exposes `turnstileEnabled` / `turnstileSiteKey`, but the frontend does not render a Turnstile widget or send `turnstileToken` yet.
- **Optional Google OAuth dashboard:** `/api/auth/google`, callback, logout, D1 sessions, and `/api/dashboard/vaults` are not implemented. `/dashboard` currently renders an honest disabled state.
- **`TODO.md` out of sync:** Update checkboxes to reflect completed slices.
- **Favicon note:** `dist/favicon.ico` was removed outside this session; `favicon.ico` (root) and `public/favicon.ico` exist, and `index.html` also defines an inline SVG data-URI favicon.

## 6. Recommended Next Steps (Priority Order)

1. **Persistence / Cloudflare Migration:** Decide whether to keep a single Node backend with persistent DB/blob storage or split out `worker/` for Cloudflare Workers + D1 + R2 + Cron per `docs/ARCHITECTURE.md`.
2. **Checked-in Automated Tests:** Add Vitest unit tests for `src/crypto/engine.ts` and `src/shared/schemas.ts`, API integration tests (including `409` race tests), and Playwright E2E coverage for create, decrypt, preview, rename, replace, delete, and lock flows.
3. **Production Start & Ops Docs:** Verify/fix `npm start` for production, run `npm audit` against the active lockfile (`bun.lock` -> `bun audit` or generate lockfile), and create `docs/DEPLOY.md`, `docs/DECISIONS.md`, and `docs/PROMPTS.md`.
4. **Client-Side "Download All as ZIP":** Add `fflate` and stream decrypted files into a client-side ZIP download.
5. **Turnstile UI & Optional Google OAuth:** Render the Turnstile widget conditionally when `GET /api/config` reports `turnstileEnabled: true`, and implement Google OAuth dashboard routes only if user accounts are desired for v1.
6. **Sync `TODO.md`:** Check off completed Vertical Slice 1 & 2 items.

## 7. Quick Verification Commands

```bash
npm run dev    # Start Express + Vite dev server on http://0.0.0.0:3000
npm run lint   # Run tsc --noEmit
npm run build  # Build production frontend bundle to dist/
```

Health check:

```bash
curl -s http://127.0.0.1:3000/health
curl -s http://127.0.0.1:3000/api/config
```
