<div align="center">

<h1>VaultLink</h1>

<p><strong>Zero-knowledge, passphrase-encrypted cloud folders built on Cloudflare.</strong></p>

<p>Files, filenames, MIME types, and folder labels are encrypted inside the browser with the native Web Crypto API before upload. The server stores only opaque ciphertext and minimal metadata.</p>

<p>
  <a href="https://vaultlink-app.pages.dev"><strong>Live App</strong></a>
  &middot;
  <a href="#features">Features</a>
  &middot;
  <a href="#architecture">Architecture</a>
  &middot;
  <a href="#cryptographic-model">Security</a>
  &middot;
  <a href="#quick-start">Quick Start</a>
  &middot;
  <a href="#api-reference">API</a>
  &middot;
  <a href="#documentation">Docs</a>
</p>

<p>
  <img src="https://img.shields.io/badge/Encryption-AES--256--GCM-2ea07d?style=flat-square" alt="AES-256-GCM Encryption" />
  <img src="https://img.shields.io/badge/KDF-PBKDF2%20600k%20%2B%20HKDF-2ea07d?style=flat-square" alt="PBKDF2 600k + HKDF" />
  <img src="https://img.shields.io/badge/Cloudflare-Pages%20%7C%20Workers%20%7C%20D1%20%7C%20R2-22272e?style=flat-square&logo=cloudflare&logoColor=f38020" alt="Cloudflare Stack" />
  <img src="https://img.shields.io/badge/React-19-22272e?style=flat-square&logo=react&logoColor=61dafb" alt="React 19" />
  <img src="https://img.shields.io/badge/TypeScript-5.8%20strict-22272e?style=flat-square&logo=typescript&logoColor=3178c6" alt="TypeScript 5.8 strict" />
  <img src="https://img.shields.io/badge/Tests-Vitest-22272e?style=flat-square&logo=vitest&logoColor=6e9f18" alt="Vitest" />
</p>

</div>

---

## Overview

VaultLink lets you share an encrypted folder via a single URL (`/v/:vaultId`) and a passphrase. No account is required to create or open a vault. Every byte of plaintext stays inside your browser memory, and the server never receives your passphrase, encryption key, original filenames, or file contents.

| Constraint | Value |
| :--- | :--- |
| Max file size | `50 MB` (`+ 16 B` AES-GCM authentication tag) |
| Max vault quota | `250 MB` encrypted payload per vault |
| Expiration windows | `24 hours`, `7 days`, `30 days` (default), `90 days`, `360 days` |
| Passphrase minimum | `8` characters (no recovery or reset) |
| Custom URL slug | Optional `6-48` lowercase alphanumeric / hyphen ID (reserved names blocked) |
| Manifest cap | `4 MB` encrypted JSON (`manifest.enc`) |

---

## Features

| Route | Capabilities |
| :--- | :--- |
| **`/`** | Editorial landing page with vault lookup, security specifications, FAQ, and creator attribution. |
| **`/new`** | Drag-and-drop uploader, encrypted folder label, optional custom URL slug with auto-slugify, passphrase input/generator with strength meter, TTL selector, Turnstile support, and shareable link modal with scannable SVG QR code. |
| **`/v/:vaultId`** | In-memory decryption and management: inline preview for images (`png`, `jpg`, `webp`, `gif`), PDFs, text/markdown, audio, and video; single-file download; add/rename/replace/delete files; URL-synced search and sort; `409 Conflict` handling with latest-manifest reload; abuse reporting; permanent vault deletion; immediate `Lock Vault` memory wipe. |
| **`/dashboard`** | Account dashboard route (optional Google OAuth session storage when configured; marked `noindex, follow`). |
| **`/privacy`**, **`/terms`**, **`404`** | Legal documentation and a genuine HTTP `404` page (`404.html`) with SSR prerendering, JSON-LD structured data, breadcrumbs, and `llms.txt`. |

**UI and accessibility highlights:** Semantic `oklch()` color tokens with Obsidian-Slate dark mode and Warm-Paper light mode (zero theme flash), `IBM Plex Sans` + `IBM Plex Mono`, `44x44px` minimum touch targets, keyboard focus trapping in modals, `aria-live` status updates, skip-to-content link, SSR prerendering, and route-level code splitting.

---

## Architecture

VaultLink runs as a split-origin Cloudflare application in production (Pages + Workers + D1 + R2 + daily Cron Trigger) and ships with an Express + Vite in-memory dev server for rapid local iteration.

```mermaid
flowchart LR
    subgraph Client["Browser (Zero-Knowledge Boundary)"]
        UI["React 19 + Vite UI"]
        WC["Web Crypto API<br/>PBKDF2 -> HKDF -> AES-256-GCM"]
        UI <--> WC
    end

    subgraph Edge["Cloudflare Edge (Production)"]
        Pages["Cloudflare Pages<br/>Prerendered SPA + _headers"]
        Worker["Cloudflare Worker API<br/>Zod + Rate Limits + CORS"]
        D1[("Cloudflare D1<br/>SQLite Metadata & Locks")]
        R2[("Cloudflare R2<br/>Opaque Encrypted Blobs")]
        Cron["Cron Trigger<br/>03:00 UTC Cleanup"]
    end

    Pages -. "Serves SPA" .-> UI
    WC -- "Ciphertext, salt, IV, SHA-256(edit_token)" --> Worker
    Worker <--> D1
    Worker <--> R2
    Cron -- "Purges expired vaults & orphan blobs" --> D1
    Cron --> R2
```

### Key Derivation and Atomic Commit Flow

```mermaid
sequenceDiagram
    actor User
    participant Browser as Browser (Web Crypto)
    participant API as Worker API
    participant DB as D1 Database
    participant Store as R2 Bucket

    User->>Browser: Select files + enter passphrase
    Browser->>Browser: Random 16B salt -> PBKDF2 (600,000 iter, SHA-256)
    Browser->>Browser: HKDF("vaultlink-enc-v1") -> non-extractable AES-256-GCM key
    Browser->>Browser: HKDF("vaultlink-edit-v1") -> 256-bit edit_token
    Browser->>Browser: Encrypt files + manifest.enc ("canary": "vaultlink:ok")
    Browser->>API: POST /api/vaults (salt, manifestIv, SHA-256(edit_token), ttlDays)
    API->>DB: Reserve vault row (manifest_version = 1)
    API-->>Browser: vaultId + one-time manifestUploadUrl
    Browser->>API: PUT /api/blob/upload/:token (encrypted manifest.enc)
    API->>Store: Write ciphertext blob
    API->>DB: Mark manifest_ready = 1 (optimistic version lock)
    API-->>Browser: 200 OK -> Shareable /v/:vaultId + QR code
```

---

## Cryptographic Model

- **Key derivation:** `PBKDF2` (`SHA-256`, `600,000` iterations) with a fresh 16-byte random salt per vault, expanded via `HKDF-SHA-256` with domain separation:
  - `info = "vaultlink-enc-v1"` produces a non-extractable 256-bit `AES-GCM` `CryptoKey` held strictly in volatile memory.
  - `info = "vaultlink-edit-v1"` produces a 256-bit `edit_token`, transmitted in `X-Edit-Token` on mutating requests.
- **Authenticated encryption:** Every file blob and `manifest.enc` uses `AES-256-GCM` with a fresh cryptographically random 12-byte IV.
- **Verification canary:** The decrypted manifest must contain `"canary": "vaultlink:ok"`, separating wrong passphrases from corrupted blobs.
- **Authorization and optimistic locking:** The server stores only `SHA-256(edit_token)` and checks it in constant time. Updates require `expectedVersion`; stale or racing commits return `409 Conflict` (RFC 7807 Problem Details).
- **No passphrase recovery:** Lost passphrases cannot be reset, recovered, or bypassed.
- **Memory hygiene:** Decrypted object URLs are revoked via `URL.revokeObjectURL()` on preview close, download completion, vault lock, and unmount.

---

## Quick Start

Requires **Node.js 22+** and **npm**.

```bash
git clone https://github.com/ShajafKhan/VaultLink.git
cd VaultLink
npm install
npm run dev
```

The development server mounts Vite middleware on Express and listens at `http://localhost:3000`.

### Scripts

| Command | Purpose |
| :--- | :--- |
| `npm run dev` | Start the local Express API + Vite dev server on port `3000` |
| `npm run build` | Build the production bundle, SSR bundle, and prerendered static HTML into `dist/` |
| `npm start` | Start the Node/Express server (`tsx server.ts`) |
| `npm run lint` | Run TypeScript type checking for the frontend (`tsc --noEmit`) |
| `npm run test` | Execute the Vitest suite (crypto, schemas, SEO, API, and Worker tests) |
| `npm run test:watch` | Run Vitest in interactive watch mode |
| `npm run worker:typecheck` | Type-check the Cloudflare Worker (`worker/tsconfig.json`) |
| `npm run worker:migrate:local` | Apply D1 migrations locally via Wrangler |
| `npm run worker:dev` | Run the Cloudflare Worker locally with `wrangler dev --local` |

<details>
<summary><strong>Running with local Cloudflare Worker + D1 + R2 emulation</strong></summary>

```bash
npm run worker:migrate:local
npm run worker:dev
```

This uses `worker/wrangler.jsonc` and applies `worker/migrations/0001_init.sql` to your local D1 database.

</details>

<details>
<summary><strong>Local Express vs Cloudflare Worker runtime comparison</strong></summary>

| Concern | Local Express (`server.ts`) | Cloudflare Worker (`worker/src/index.ts`) |
| :--- | :--- | :--- |
| Metadata store | In-memory `Map` (clears on restart) | Cloudflare D1 (`vaultlink-db`) |
| Encrypted blob store | In-memory `Map` | Cloudflare R2 (`vaultlink-blobs`) |
| Expiration cleanup | On-access / in-memory checks | Daily Cron Trigger (`0 3 * * *`) |
| Frontend serving | Vite dev middleware on `:3000` | Cloudflare Pages (prerendered `dist/`, `_headers`, `_redirects`) |
| Use case | Fast UI and API iteration | Production edge deployment |

</details>

---

## API Reference

All error responses use **RFC 7807 Problem Details** with a correlation `requestId` (`X-Request-Id`). Blob URLs are short-lived, single-use tokens (`Cache-Control: no-store`).

<details>
<summary><strong>View all 13 endpoints</strong></summary>

| Method | Path | Auth | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Liveness and readiness check (exercises D1/R2 in Worker) |
| `GET` | `/api/config` | Public | Feature flags (`turnstileEnabled`, `googleOAuthEnabled`) and byte limits |
| `POST` | `/api/vaults` | Public (+ Turnstile) | Create a vault record and issue an upload URL for `manifest.enc` |
| `POST` | `/api/vaults/:id/access` | Public (+ Turnstile) | Return vault salt, IV, `manifestVersion`, and manifest download URL |
| `POST` | `/api/vaults/:id/files/presign` | `X-Edit-Token` | Reserve a file slot (enforces `50 MB` file / `250 MB` vault caps) |
| `PUT` | `/api/vaults/:id/manifest` | `X-Edit-Token` | Prepare an atomic manifest commit guarded by `expectedVersion` |
| `GET` | `/api/vaults/:id/files/:fileId` | Public | Issue a short-lived download URL for an encrypted file blob |
| `DELETE` | `/api/vaults/:id/files/:fileId` | `X-Edit-Token` | Delete an individual encrypted file blob |
| `DELETE` | `/api/vaults/:id` | `X-Edit-Token` | Permanently delete a vault and all associated blobs |
| `POST` | `/api/vaults/:id/report` | Public (rate-limited) | Submit an abuse report (`malware`, `illegal_content`, `harassment`, `phishing`, `other`) |
| `DELETE` | `/api/admin/vaults/:id` | `Bearer <ADMIN_API_KEY>` | Admin takedown route (returns `503` when key is unset) |
| `PUT` | `/api/blob/upload/:token` | One-time token | Upload encrypted file or manifest bytes (commits manifest atomically) |
| `GET` | `/api/blob/download/:token` | One-time token | Stream encrypted bytes with `Cache-Control: no-store` |

</details>

---

## Configuration

Copy `.env.example` to `.env` for local development, or configure secrets via `wrangler secret put` in production:

<details>
<summary><strong>Environment variables and bindings</strong></summary>

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `ADMIN_API_KEY` | Worker / Server secret | Optional bearer token protecting `DELETE /api/admin/vaults/:id` |
| `TURNSTILE_SECRET_KEY` | Worker / Server secret | Optional Cloudflare Turnstile server-side verification key |
| `VITE_TURNSTILE_SITE_KEY` | Frontend build env | Optional Cloudflare Turnstile public site key |
| `APP_URL` | Worker / Server var | Allowed CORS origin and share link base (`http://localhost:3000` locally, `https://vaultlink-app.pages.dev` in production) |
| `DB` | Worker D1 binding | Bound to `vaultlink-db` (`worker/migrations/`) |
| `VAULT_BUCKET` | Worker R2 binding | Bound to `vaultlink-blobs` |

</details>

---

## Project Structure

<details>
<summary><strong>Expand repository tree</strong></summary>

```text
/
├── AGENTS.md                  # Engineering contract and non-negotiable security invariants
├── TODO.md                    # Living backlog (Now / Next / Later)
├── HANDOFF.md                 # Deployment and handoff notes
├── server.ts                  # Local Express API, in-memory store, Vite dev middleware
├── scripts/
│   └── prerender.mjs          # SSR prerendering for static routes and 404.html
├── docs/
│   ├── PRD.md                 # Product requirements and non-goals
│   ├── ARCHITECTURE.md        # System diagram, crypto spec, D1 schema, API contracts
│   ├── DESIGN.md              # oklch() design tokens, typography, spacing, UI states
│   ├── DEPLOY.md              # Pre-flight, Cloudflare setup, verification, rollback plan
│   ├── SEO_STRATEGY.md        # SSR prerendering, JSON-LD, and crawlability plan
│   ├── DECISIONS.md           # Append-only architecture decision log
│   └── PROMPTS.md             # Phase prompts
├── public/
│   ├── _headers               # Cloudflare Pages CSP and security headers
│   ├── _redirects             # Pages routing and 404 handling
│   ├── llms.txt               # Concise LLM site summary
│   ├── llms-full.txt          # Extended LLM documentation index
│   ├── og-image.png           # Open Graph social preview card
│   ├── apple-touch-icon.png
│   ├── favicon.ico
│   ├── favicon.svg
│   ├── robots.txt
│   └── sitemap.xml
├── src/
│   ├── entry-server.tsx       # SSR entry point for static route prerendering
│   ├── api/client.ts          # Typed fetch client (timeouts, retries, RFC 7807 errors)
│   ├── crypto/engine.ts       # Web Crypto engine (PBKDF2, HKDF, AES-256-GCM, canary)
│   ├── shared/
│   │   ├── schemas.ts         # Zod schemas, size/TTL/slug constants, API types
│   │   └── seo.ts             # Route metadata, canonical URLs, JSON-LD schemas
│   ├── components/            # Breadcrumb, Modal, PreviewModal, QrCode, ReportModal, TurnstileWidget, UI primitives
│   └── pages/                 # HomePage, CreateVaultPage, VaultPage, DashboardPage, LegalPages, NotFoundPage
├── tests/
│   ├── crypto.test.ts         # KDF, HKDF separation, canary, IV uniqueness tests
│   ├── schemas.test.ts        # Zod boundary validation tests
│   ├── seo.test.ts            # SEO metadata and JSON-LD schema tests
│   ├── api.test.ts            # Express API integration tests
│   └── worker.test.ts         # Cloudflare Worker hardening and concurrency tests
└── worker/
    ├── wrangler.jsonc         # Worker bindings (D1, R2, Cron trigger, vars)
    ├── migrations/
    │   └── 0001_init.sql      # D1 schema and indexes
    └── src/
        ├── index.ts           # Worker HTTP router, CORS, headers, rate limits
        ├── crypto.ts          # Constant-time checks, hashing, opaque token helpers
        ├── cleanup.ts         # Scheduled purge for expired vaults and orphan blobs
        └── env.ts             # Typed Worker bindings
```

</details>

---

## Documentation

| Document | Contents |
| :--- | :--- |
| [`AGENTS.md`](AGENTS.md) | Security invariants, UI/UX rules, and release gates |
| [`docs/PRD.md`](docs/PRD.md) | Scope, user flows, and explicit non-goals |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Cryptographic format, D1 schema, and optimistic locking |
| [`docs/DESIGN.md`](docs/DESIGN.md) | `oklch()` theme tokens, typography, and layout rules |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Cloudflare Pages + Workers + D1 + R2 checklist and rollback plan |
| [`docs/SEO_STRATEGY.md`](docs/SEO_STRATEGY.md) | SSR prerendering, JSON-LD, and crawlability strategy |
| [`docs/DECISIONS.md`](docs/DECISIONS.md) | Architecture Decision Records |
| [`TODO.md`](TODO.md) | Living backlog |

---

## Verification Checklist

- [x] Zero-knowledge client-side encryption (`PBKDF2` + `HKDF` + `AES-256-GCM`)
- [x] Atomic manifest commits with `409 Conflict` optimistic locking
- [x] Cloudflare Worker, D1 schema migrations, R2 bucket binding, and `03:00 UTC` Cron cleanup
- [x] SSR prerendering, JSON-LD structured data, genuine `404.html`, and `llms.txt`
- [x] Automated Vitest suites across crypto, schemas, SEO, Express API, and Worker hardening
- [x] Restrictive CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store`
- [ ] Optional Google OAuth dashboard authentication
- [ ] Optional Cloudflare Turnstile keys for broad public traffic