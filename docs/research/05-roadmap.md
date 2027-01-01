# VaultLink Prioritized Roadmap: Quick Wins vs. Deeper Differentiators

> **As of:** January 1, 2027  
> **Cross-checked against:** `TODO.md`, `DECISIONS.md` (`ADR-001`–`ADR-004`), `SEO_STRATEGY.md`, `HomePage.tsx`, `LegalPages.tsx`, `VaultCreatedModal.tsx`, `ReportModal.tsx`, and `01-benchmarking.md`–`04-blind-spots.md`.  
> **Rules:** Nothing already checked `[x]` in `TODO.md` is re-pitched as new work. Open items already tracked in `TODO.md` are explicitly tagged **`[Already in TODO.md]`** so there is zero backlog duplication. No fabricated time estimates, pricing, or uptime SLAs.

---

## 0. Already Shipped — Do **Not** Duplicate

Per `TODO.md`, the following items are **already built (`[x]`)** and are excluded from new backlog proposals below:
- Atomic manifest commit ordering, blob-path log redaction, rate limits + `X-Forwarded-For` spoofing fix, `Cache-Control: no-store`, `APP_URL` CORS allowlist, CSP + HSTS, 12-byte IV check, `min-h-[44px]` touch targets.
- Conditional Turnstile UI wiring in `CreateVaultPage.tsx` and `VaultPage.tsx` via `GET /api/config` *(live keys still open — see §1)*.
- Vitest crypto/schema/API/Worker test suites, `npm audit --omit=dev` (0 vulnerabilities after `zod` v4 upgrade), GitHub Actions CI (`.github/workflows/ci.yml`).
- Live Cloudflare D1 (`vaultlink-db`), R2 (`vaultlink-blobs`), Worker (`vaultlink-api`), Pages (`vaultlink-app`), `GET /health` binding check, and daily `03:00 UTC` Cron Trigger code *(cron log check still open — see §1)*.
- Client-side **sequential** ZIP export (`fflate`) decrypting files sequentially in browser memory.
- Passphrase generator & strength meter inside `src/crypto/engine.ts`.
- SVG QR code (`size={132}`), `Copy` share link button, expiry formatter, and non-recoverable passphrase disclaimer in `VaultCreatedModal.tsx`.
- **Multi-provider optional dashboard & auth code:** `worker/migrations/0002_multi_auth.sql` (`auth_identities`, `email_login_tokens`, `webauthn_credentials`, `webauthn_challenges`), `/api/auth/{google,github,email,passkeys,logout}`, `/login`, `/signup`, `/forgot-password`, and upgraded `/dashboard` *(see critical doc-drift item in §1!)*.

> **ADR Compliance Guardrail (`DECISIONS.md`):** `DECISIONS.md` is **append-only**. Any future change to brand/domain (`ADR-003`), v2 split passphrases (`ADR-002`), or drop-box crypto must be recorded as a **new superseding/additive ADR** — never overwrite `ADR-001`–`ADR-004`. Keep `vaultlink-enc-v1`, `vaultlink-edit-v1`, `"vaultlink:ok"`, and UTF-8 hex hashing (`ADR-004`) frozen for v1 vaults.

---

## 1. Quick Wins (Low Effort, High Trust / Conversion Impact)

Items ordered by leverage. Items without a tag are **net-new** (not yet listed in `TODO.md`).

### A. Brand, Domain & Release-Gate Alignment
| # | Item | Status vs. `TODO.md` | Why It Matters & Exact Scope |
| :--- | :--- | :--- | :--- |
| **Q1** | **Pick uncollided name + bind custom domain + `workers_dev: false` + enable live Turnstile keys** | **Partial `[Already in TODO.md]`** *(infra/Turnstile/domain already open; **rebrand** is net-new)* | Eliminates USPTO Class 042 (`6512923`) risk, `vaultlink.io` / `usevaultlink.com` referral leakage, and `*.pages.dev` enterprise phishing blocks simultaneously (`03-rebrand.md`). Remember to add `<newdomain>` to Cloudflare Turnstile allowed hostnames, update `public/_redirects`, `public/_headers`, `src/shared/seo.ts`, `scripts/prerender.mjs`, `sitemap.xml`, `robots.txt`, `llms*.txt`, `manifest.webmanifest`, `og-image.png` (`< 50 KB`), `googlee6b232d26116f068.html`, and `tests/seo.test.ts`. Log as **`ADR-005`**. |
| **Q2** | **Reconcile critical multi-auth & spec drift across docs & UI** | **Net-new** | `TODO.md` marks Google, GitHub, email magic links, and passkeys (`0002_multi_auth.sql`) as `[x]` built — **yet** `SEO_STRATEGY.md` still says Google OAuth is disabled, `HomePage.tsx`/live `/` FAQ mentions only *"optional Google sign-in"*, `LegalPages.tsx` mentions zero auth tables, and `PRD.md` conflicts on `8` vs `12` char min & `24h` vs `7d` TTL floor. Audit live prod state (`[UNVERIFIED]`) and align **every** public doc, FAQ, and `llms*.txt` to one truth. |
| **Q3** | **Confirm `03:00 UTC` cron log (`scheduled_cleanup_complete`) + tag `v1.0.0` + Playwright E2E CI** | **`[Already in TODO.md]`** | Closes operational verification before public Show HN / community launch. |
| **Q4** | **Verify public crawlability of GitHub repo + live `/privacy`, `/terms`, `/login`, `/signup`, `/forgot-password`** | **Net-new** | Automated retrieval in the Deep Research report could not verify the GitHub repo or subpages (`[UNVERIFIED]`). Confirm HTTP `200`, clean rendering, license file, and Website URL pointing to `<newdomain>`. |

### B. Trust Cues & Security Transparency (Closing the `usevaultlink.com/security` Gap)
| # | Item | Status vs. `TODO.md` | Exact Scope |
| :--- | :--- | :--- | :--- |
| **Q5** | **Ship dedicated `/security` page (candid, no marketing)** | **Net-new** | Match `https://www.usevaultlink.com/security`'s technical rigor: sender/recipient crypto flow (`PBKDF2-SHA-256` 600k → `HKDF-SHA-256` `vaultlink-enc-v1` / `vaultlink-edit-v1` → `AES-256-GCM` + `manifest.enc` + `"vaultlink:ok"` canary), **Data-at-Rest table** (including `0002_multi_auth.sql` tables), `Protects against` vs `Does not protect against` matrix (explicitly noting single-passphrase edit coupling + client-bundle trust + `robots.txt` `Disallow: /v/` nuance from `SEO_STRATEGY.md`), **explicit non-audited / no-compliance-certs disclaimer**, repo links, and a 3-step *"Verify it in DevTools"* self-check. |
| **Q6** | **Upgrade `LegalPages.tsx` (`PrivacyPage` & `TermsPage`)** | **Net-new** | Add effective/last-updated date, operator entity & jurisdiction, governing law, contact email (`security@` / `privacy@`), Cloudflare Workers/D1/R2 + Turnstile disclosure, **`0002_multi_auth.sql` account data** (`auth_identities`, `email_login_tokens`, `webauthn_credentials`), `abuse_reports` payload & takedown criteria, clarification that `localStorage` holds UI theme (`vaultlink-theme`) only (zero secrets), daily `03:00 UTC` purge cadence, limitation of liability, and explicit note that v1 passphrase holders share edit/delete rights. |
| **Q7** | **Public status page wrapping `GET /health` + `/.well-known/security.txt`** | **Net-new** | Turn existing live JSON `/health` (`d1`, `r2`) into a simple human-readable status page linked from footer + `/security` (matching `https://status.bitwarden.com/` & `https://status.tresorit.com`; **do not** invent an uptime SLA). Add `/.well-known/security.txt` with responsible disclosure contact. |

### C. Zero-Crypto-Change UX Friction Fixes (`ADR-001` Compatible)
| # | Item | Status vs. `TODO.md` | Exact Scope |
| :--- | :--- | :--- | :--- |
| **Q8** | **Upgrade `VaultCreatedModal.tsx`: Two-Step Share + Save Receipt / `.ics` Expiry Reminder** | **Net-new** | Keep existing QR/copy/warning layout intact; add (1) concise cue *"Send the passphrase in a separate app (e.g., SMS/Signal vs. email)"*, (2) one-click **Save Vault Receipt** (`.txt` — URL + expiry, **no passphrase**) and **`.ics` calendar reminder** (3 days pre-expiry) for accountless users, and (3) quiet 1-line feedback trigger (see `06-community.md`). |
| **Q9** | **Unlock & Create Guardrails: Whitespace / Caps Lock / Custom-Slug PII Warning / Kiosk Strip** | **Net-new** | On unlock (`VaultPage.tsx`): Caps Lock indicator, password visibility toggle, warning + one-tap trim for pasted leading/trailing spaces (never mutate silently!), and calm local-decryption trust strip. On create (`CreateVaultPage.tsx`): warn when typing descriptive custom slugs (appear in URLs/browser history), pre-flight encrypted quota bar accounting for **16-byte AES-GCM tags + manifest overhead**, and compact shared-PC hygiene note (*"Use incognito, preview inline, click Lock Vault"*). |
| **Q10** | **Verify PBKDF2 execution & passphrase generator style `[verify in src/crypto/engine.ts]`** | **Net-new** | Confirm `600,000`-iter PBKDF2 runs off the main thread in a Web Worker with phase progress (`Deriving key → Encrypting → Uploading`) so low-end mobile browsers never look frozen. Also check whether the existing passphrase generator offers memorable Diceware words (easier to type on hotel/kiosk keyboards than random punctuation) and verify `fflate` ZIP warns on large mobile bundles (>100 MB). |

---

## 2. Deeper Differentiators (Next Ships — Structural Moats)

Once Quick Wins Q1–Q9 and `v1.0.0` are live, invest in capabilities that directly lock down our **Living External Document Bundles** & **Intake** quadrants (`02-positioning.md`, `04-blind-spots.md`):

| # | Differentiator | Solves / Competitive Advantage | Crypto & Schema Impact | Repo Touchpoints |
| :--- | :--- | :--- | :--- | :--- |
| **D1** | **Split Read-Only vs. Edit Passphrases** *(Highest-priority product ship)* | Unlocks safe external client/accountant/contractor handoffs: recipients can preview & ZIP-download without risk of accidentally wiping or overwriting files. Beats immutable `https://send.tresorit.com` and single-file `https://bitwarden.com/en-gb/products/send/`. | **Additive `cryptoVersion: 2`** — wrap master file key separately under Read & Edit KEKs; derive `edit_token` **exclusively** from the Edit passphrase. **Record `ADR-006`; keep v1 fallback intact.** | `src/crypto/engine.ts`, `src/shared/schemas.ts`, Worker auth/manifest routes, new D1 migration `0003_*`. |
| **D2** | **Auto-Refresh & Non-Conflicting Manifest Merge on `409 Conflict`** | Turns `ADR-004` optimistic locking from a disruptive error reload into silent multi-user collaboration when two people add/rename *different* files simultaneously. | None — builds directly on existing `expectedVersion` (`ADR-004`). | `src/api/client.ts`, `VaultPage.tsx` state controller, Vitest + Playwright tests. |
| **D3** | **Append-Only "Collect Docs" Intake Mode** *(Blind Spot JTBD #5)* | Lets an accountant, landlord, or hiring manager share a **drop-only** link so clients upload ID scans/W-9s/signed PDFs *without* seeing or deleting anything already inside — replacing plaintext email attachments. | **Asymmetric public-key wrapping (`cryptoVersion: 2+`)** + upload-only scoped token. | New crypto envelope + Worker route + D1 migration + `/new` mode toggle. |
| **D4** | **Positioning Shift + Optional Pro Tier Exploration** *(Post-rebrand only)* | Once uncollided domain, `/security`, and D1 (Read/Edit split) are live, explore sustainable paid tiers (higher per-vault capacity, longer retention, audit/custom branding) grounded in real demand — **do not price or promise tiers yet (`[UNVERIFIED]`)**. | Pairs naturally with **`chunked streaming AES-GCM`** **`[Already in TODO.md — Later]`** if file caps move above 50 MB. | Landing copy, billing/quota layer (future ADR). |
| **D5** | **Independent Third-Party Security Review / Bug Bounty** | Moves from *"candidly unaudited"* (indie baseline, `usevaultlink.com`) toward Wormhole's verifiable posture (`https://wormhole.app/security` — SSL Labs A+, Observatory A+, $1,000 bug bounty) and eventually Bitwarden's gold standard (`https://bitwarden.com/help/is-bitwarden-audited/`). | Potential fixes surfaced by external audit; publish scope & report link honestly on `/security`. | `/security`, `/.well-known/security.txt`, GitHub Advisories. |
| **D6** | **Express / `server.ts` Test Cutover** | **`[Already in TODO.md]`** — migrate `tests/api.test.ts` fully to Worker runtime tests and drop Express dependencies once explicitly approved, shrinking attack surface & maintenance drag. | None. | `server.ts`, `tests/api.test.ts`, `package.json`. |
| **D7** | **Opt-In Private Vault History (Zero-Knowledge Sync)** | Evaluates how optional authenticated `/dashboard` (`0002_multi_auth.sql`) tracks vault URLs *without* storing plaintext folder labels or passphrases server-side (store client-encrypted title hints + opaque IDs if added). | Audit current `0002_multi_auth.sql` vault-link schema `[verify in repo]` to verify zero plaintext metadata leaks via dashboard linking. | `worker/migrations/`, `/dashboard`, `/security`. |
| **D8** | **Mobile-to-Laptop Short Bridge UX** *(Blind Spot JTBD #6)* | Streamlines moving 3–10 phone photos/PDFs to a locked-down desktop where personal cloud sync/USB/AirDrop are blocked: instant camera capture → auto-generated Diceware phrase → clean 1-screen short link. | None. | `CreateVaultPage.tsx`, `VaultCreatedModal.tsx`, `HomePage.tsx`. |

---

## 3. Recommended Sequencing Snapshot

1. **Before public launch (`v1.0.0`):** `Q1` (rebrand + custom domain + Turnstile) → `Q2` (fix `0002_multi_auth.sql` & spec drift) → `Q4`–`Q7` (crawlability check, `/security`, upgraded `LegalPages.tsx`, status page, `security.txt`) → `Q3` (cron log, Playwright CI, tag `v1.0.0`).
2. **Immediately post-launch (fast UX wins):** `Q8` (`VaultCreatedModal.tsx` upgrades + feedback trigger from `06-community.md`) → `Q9` (slug/whitespace/Caps Lock/quota/kiosk cues) → `Q10` (Worker PBKDF2 + Diceware audit).
3. **Next major release (`v1.1` / `v2.0`):** `D1` (split Read/Edit passphrases via `ADR-006`) → `D2` (`409` auto-merge) → `D3` (append-only intake drop-box) → `D5` (external review / bounty).