# AGENTS.md: VaultLink Development Contract

Always-loaded rules, commands, and hard guardrails for AI coding agents and human contributors working on **VaultLink** (a zero-knowledge, password-encrypted cloud folder web app on Cloudflare).

---

## 0. Agent Execution Protocol
1. **Scope Gate:** Apply Frontend Standards (Sections 2 to 5) to all UI work. Apply Backend & Observability Standards (Sections 7 and 8) to the Cloudflare Worker API, D1 database, and R2 storage. Never invent unused infrastructure (no Redis, no Supabase, no external databases).
2. **Design Brief Before Code:** Before writing UI code, follow the 3-line aesthetic thesis and semantic `oklch()` design tokens defined in `docs/DESIGN.md`. Never invent unrequested sections.
3. **Audit Mode:** When auditing existing code, report exact `file:line` violations ranked by impact, then deliver concrete patches. Skip praise and filler commentary.
4. **No Fake Data:** Never fabricate metrics ("99.9% uptime", "10,000+ users"), fake testimonials, placeholder company logos, or broken image URLs.

---

## 1. Core Security Invariants (NON-NEGOTIABLE)
1. **Zero-Knowledge Guarantee:** Plaintext files, plaintext filenames, MIME types, and user passphrases MUST NEVER leave the client browser. All encryption and decryption happen strictly client-side via the native Web Crypto API (`crypto.subtle`).
2. **No Passphrase Storage:** Never store the user's plaintext passphrase or raw encryption key in `localStorage`, `sessionStorage`, cookies, URL query parameters, or any backend database (even for signed-in dashboard users). Keep the derived `CryptoKey` in volatile memory only, and clear it on tab close or manual lock.
3. **Authenticated Encryption Only:** Use `AES-256-GCM` for all file and manifest encryption, with a fresh cryptographically random 12-byte IV per encryption operation and a 16-byte random salt per vault.
4. **Key Derivation & Edit Authorization:** Use `PBKDF2` (`SHA-256`, `600,000` iterations) + `HKDF` domain separation to derive both the `AES-256-GCM` encryption key and a separate 256-bit `edit_token`. Hash `edit_token` with `SHA-256` on the server and verify with constant-time comparison on all mutating requests.
5. **No Password Recovery:** Do not implement password recovery or password changes in v1. Clearly state that lost passphrases result in permanent data loss.

---

## 2. Hard Anti-Slop Bans (Zero Tolerance)
Never generate or ship any of the following:
- **Gradients & Surface Gimmicks:** Purple-to-blue gradients, gradient hero text, grain overlays over gradients, rainbow gradients, radial glow orbs, dot grids, glassmorphism blur spam, heavy drop shadows.
- **Color Cliches:** Pure `#FFFFFF` or `#000000` default canvases, neon accents, basic pastel palettes, low-contrast dark mode text, competing multi-accent colors, raw uncustomized Tailwind palette defaults (`slate-900`, `zinc-800`, `indigo-500`).
- **Card & Component Cliches:** Colored border cards, colored left accent stripes, untouched default `shadcn/ui` styling, 3 icon boxes in a row, bento grids, fake terminal windows, 3-column pricing tiers, eyebrow pill badges above headlines.
- **Structural Slop:** Centered-everything vertical stacks, uniform `p-6 gap-6` monotony, symmetrical 50/50 split repetition, unrequested filler sections (fake "Trusted by" bars, generic "How It Works 1-2-3" strips, boilerplate FAQ accordions, forced footer newsletters).
- **Typography & Icon Cliches:** `Inter` everywhere, `Geist` defaults, `Space Grotesk + Instrument Serif` pairings, gratuitous serif italic accents, emojis in headings or UI chrome, sparkle icons, checkmark bullets, animated arrows, uncalibrated stock icons.
- **Motion Cliches:** Blanket fade-in on scroll, cursor-following beams/spotlights, buttons that only fade opacity on hover.
- **Copy Cliches:** Em dashes, "It's not X, it's Y" framing, generic AI buzzwords ("Unlock", "Seamless", "Next-gen", "Elevate", "Supercharge", "Delve", "Crafted").

---

## 3. Typography, Color & Spatial Rules
- **Color Tokens:** Author all color tokens in `oklch()`. Commit to one primary brand accent supported by calibrated neutral surfaces and distinct semantic status colors (success, warning, danger).
- **Typography:** Use `IBM Plex Sans` + `IBM Plex Mono` with `font-display: swap`, `font-kerning: normal`, `font-variant-numeric: tabular-nums` on sizes/counts/dates, `text-wrap: balance` on headings, `text-wrap: pretty` on body copy, and `50ch` to `72ch` prose width.
- **Spatial Discipline:** Drive all spacing from a strict 4px/8px token scale. Standardize border radii on one cohesive token (`--radius: 6px`). Use whitespace, grid alignment, and hairline dividers instead of boxing every group into a card.
- **Zero Theme Flash (FOUC):** Resolve theme preference before first paint via an inline blocking script.

---

## 4. Motion, Controls & Accessibility
- **GPU-Only Motion:** Animate only `transform`, `opacity`, and `clip-path`. Honor `@media (prefers-reduced-motion: reduce)`. Keep transitions interruptible and origin-aware.
- **Ergonomics:** Enforce at least `44x44px` touch targets, `env(safe-area-inset-*)` on fixed bars, visible `:focus-visible` rings, Zod form validation on blur/submit, double-submit prevention, and proper `type`/`autocomplete`/`inputmode` attributes.
- **Modal & Scroll Discipline:** Trap keyboard focus inside open modals/drawers, close on `Escape`, restore focus to the trigger on close, and set `overscroll-behavior: contain`.
- **Accessibility (WCAG AA):** Semantic landmarks (`<header>`, `<nav>`, `<main>`, `<footer>`), single `<h1>` per page, skip-to-content link, `aria-live` for dynamic status updates, and complete state coverage (empty states, skeleton loaders, React Error Boundaries, custom 404).

---

## 5. Performance & Metadata
- **Core Web Vitals:** Explicit `width`/`height` or `aspect-ratio` to prevent CLS, route-level code splitting, tree-shaken bundles, and debounced/throttled handlers.
- **SEO & Hygiene:** Unique per-route `<title>`, `<meta name="description">`, canonical URLs, Open Graph/Twitter tags, `robots.txt`, crisp favicon set, and accessible Privacy Policy / Terms links.

---

## 6. Repo Control Structure & Tech Stack (Cloudflare Only)
- **Frontend:** TypeScript (`strict: true`, no `any`) + React + Vite + CSS custom properties (`oklch()`) on **Cloudflare Pages**.
- **Backend / API:** **Cloudflare Workers** (TypeScript) + Zod validation.
- **Database & Storage:** **Cloudflare D1** (SQLite with versioned migrations and indexes) + **Cloudflare R2** (presigned URLs).
- **Optional Auth:** Third-party OAuth (Google) with `HttpOnly`/`Secure`/`SameSite=Lax` cookie sessions stored in D1.
- **Abuse Prevention:** **Cloudflare Turnstile** + Worker rate limiting + report/kill-switch routes.

```text
/
├── AGENTS.md                 # Always-loaded rules, commands, and hard guardrails
├── docs/
│   ├── PRD.md                # What we are building and what we are NOT building
│   ├── ARCHITECTURE.md       # System diagram, DB schema, API contracts, data flow
│   ├── DESIGN.md             # Visual tokens, typography, spacing, and UI states
│   ├── PROMPTS.md            # (Planned) Copy-paste prompts for each phase
│   ├── DEPLOY.md             # (Planned) Pre-flight security, env vars, rollback
│   └── DECISIONS.md          # (Planned) Append-only ADR log
├── TODO.md                   # Living backlog split into Now / Next / Later
├── src/                      # Frontend (crypto/, api/, components/, pages/)
└── worker/                   # Cloudflare Worker API, D1 migrations, R2 signer, Cron
```

---

## 7. Backend, API & Security Rules
- **Secrets:** Keep all API keys, OAuth secrets, `ADMIN_API_KEY`, and bindings in environment variables. Validate env vars on startup.
- **Validation & Queries:** Validate all params, headers, and bodies with Zod at the API boundary. Use parameterized SQL queries exclusively.
- **Optimistic Locking:** Enforce `manifest_version` checks on manifest mutations and return `409 Conflict` on stale writes.
- **Security Headers & CORS:** Enforce restrictive CORS, CSRF protection on cookie-authenticated routes, rate limiting on public endpoints, and strict headers (CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`).
- **API Resilience:** Return RFC 7807 Problem Details on errors. Enforce `AbortController` timeouts and exponential backoff with jitter for idempotent retries.
- **Database:** Index queried columns, wrap multi-step writes in D1 batch/transactions, and manage schema via versioned migrations.

---

## 8. Observability, Testing & Release Gates
- **Structured Logging:** Emit structured JSON logs with request/correlation IDs. Never log passphrases, `edit_token` values, session tokens, keys, or raw PII.
- **Health Endpoint:** Expose `GET /health` for liveness and readiness checks.
- **Memory Management:** Always call `URL.revokeObjectURL()` when closing file previews or locking a vault.
- **Testing Pyramid:** Unit tests (Vitest) for `src/crypto/` and Zod schemas, integration tests for Worker routes and D1 transactions, and Playwright E2E tests for critical user flows.
- **Release Gate:** Zero TypeScript errors, zero console warnings, `npm audit` pass, and Lighthouse/accessibility verification before shipping.
