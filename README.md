# VaultLink

VaultLink is a zero-knowledge, passphrase-encrypted cloud folder web application. Files, original filenames, MIME types, and folder labels are encrypted inside the browser using the Web Crypto API before upload, so the server only stores opaque encrypted blobs and minimal metadata.

## What Is Included

- **Home (`/`) & Create Vault (`/new`)**: Editorial landing page with vault lookup, security specifications, FAQ, and creator attribution, plus drag-and-drop file upload (up to 50 MB per file, 250 MB per vault), optional encrypted folder label and custom URL slug, passphrase generator (8-character minimum with strength indicator), expiration selector (24 hours, 7, 30, 90, or 360 days), and shareable `/v/:vaultId` link with a scannable SVG QR code.
- **Open & Manage Vault (`/v/:vaultId`)**: Decrypt the manifest and files strictly in browser memory, preview images (`png`, `jpg`, `webp`, `gif`), PDFs, text/markdown, audio, and video inline, download single files, add/rename/replace/delete files, search and sort (synced to URL query parameters), handle concurrent edit conflicts (`409 Conflict`), report abuse, permanently delete a vault, and lock immediately (`Lock Vault`).
- **Additional Routes**: `/dashboard` (optional account dashboard placeholder when Google OAuth is not configured, marked `noindex, follow`), `/privacy`, `/terms`, and a genuine HTTP `404` page (`404.html`).

## Security & Encryption Model

- **Key derivation:** `PBKDF2` (`SHA-256`, `600,000` iterations) with a random 16-byte salt per vault, expanded via `HKDF-SHA-256` into:
  - A non-extractable 256-bit `AES-GCM` `CryptoKey` held strictly in volatile memory (`info = "vaultlink-enc-v1"`).
  - A 256-bit `edit_token` (`info = "vaultlink-edit-v1"`), sent in `X-Edit-Token` on mutating requests.
- **Authenticated encryption:** Every file and manifest (`manifest.enc`) uses `AES-256-GCM` with a fresh random 12-byte IV.
- **Verification canary:** The encrypted manifest includes `"canary": "vaultlink:ok"` so wrong passphrases are distinguished from corrupted blobs.
- **Server authorization & locking:** The server stores only `SHA-256(edit_token)` (checked via `crypto.timingSafeEqual`). Manifest updates, file commits, and removals commit atomically when the encrypted manifest finishes uploading, guarded by `manifest_version` optimistic locking (`409 Conflict` on stale or racing writes).
- **No passphrase recovery:** Lost passphrases cannot be reset or recovered.
- **Memory & preview hygiene:** Decrypted object URLs are revoked via `URL.revokeObjectURL()` on preview close, download completion, vault lock, and unmount. Inline previews use allowlisted MIME types.

## Running Locally

Requires Node.js 22 and npm.

```bash
npm install
npm run dev
```

The Express server mounts Vite middleware in development and listens on `http://0.0.0.0:3000`.

### Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start the dev server (Express API + Vite middleware) on port 3000 |
| `npm run build` | Build the production frontend bundle into `dist/` |
| `npm run lint` | Run TypeScript type checking (`tsc --noEmit`) |
| `npm start` | Start the server via `node server.ts` |

## Environment Variables

See `.env.example`:

- `ADMIN_API_KEY`: Optional bearer token protecting `DELETE /api/admin/vaults/:id` (endpoint returns `503` when unset).
- `TURNSTILE_SECRET_KEY` and `VITE_TURNSTILE_SITE_KEY`: Optional Cloudflare Turnstile keys for bot verification on vault create/access.
- `APP_URL`: Public application origin (defaults to `http://localhost:3000`).

## API Endpoints

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/health` | Liveness and readiness check |
| `GET` | `/api/config` | Public feature/limit configuration |
| `POST` | `/api/vaults` | Create a vault and return an upload URL for `manifest.enc` |
| `POST` | `/api/vaults/:id/access` | Return vault salt, IV, version, and manifest download URL |
| `POST` | `/api/vaults/:id/files/presign` | Reserve a file slot (enforces 50 MB / 250 MB limits) |
| `PUT` | `/api/vaults/:id/manifest` | Prepare an atomic manifest commit with `expectedVersion` |
| `GET` | `/api/vaults/:id/files/:fileId` | Return a short-lived download URL for an encrypted blob |
| `DELETE` | `/api/vaults/:id/files/:fileId` | Delete an individual encrypted file |
| `DELETE` | `/api/vaults/:id` | Permanently delete a vault and all its blobs |
| `POST` | `/api/vaults/:id/report` | Submit a rate-limited abuse report |
| `DELETE` | `/api/admin/vaults/:id` | Admin takedown route (`Authorization: Bearer <ADMIN_API_KEY>`) |
| `PUT` | `/api/blob/upload/:token` | Upload encrypted file or manifest bytes (commits manifest atomically) |
| `GET` | `/api/blob/download/:token` | Stream encrypted file or manifest bytes (`Cache-Control: no-store`) |

## Project Structure

```text
/
├── AGENTS.md              # Engineering contract and security invariants
├── TODO.md                # Planned roadmap / backlog
├── docs/                  # PRD, architecture, and design specifications
├── server.ts              # Express API server, in-memory store, Vite dev integration
└── src/
    ├── api/client.ts      # Typed fetch client with timeouts, retries, and RFC 7807 errors
    ├── crypto/engine.ts   # Web Crypto engine (PBKDF2, HKDF, AES-256-GCM, manifest helpers)
    ├── shared/schemas.ts  # Zod schemas, size/TTL constants, and API types
    ├── components/        # Modal, QrCode, PreviewModal, ReportModal, ConfirmModal, ErrorBoundary
    └── pages/             # CreateVaultPage, VaultPage, DashboardPage, LegalPages, NotFoundPage
```

## Runtime Notes

- **Storage:** In this environment, vault metadata and encrypted blobs are held in server memory (`Map`) and clear when the server restarts.
- **Documentation:** The original design specifications for the planned Cloudflare (Pages, Workers, D1, R2) deployment live in `docs/PRD.md`, `docs/ARCHITECTURE.md`, and `docs/DESIGN.md`.
- **Optional Auth:** Google OAuth dashboard login is disabled until OAuth credentials and session storage are configured.