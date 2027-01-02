# VaultLink Rebrand Assessment, Name Directions & File-by-File Migration Checklist

> **As of:** January 1, 2027  
> **Primary subject:** VaultLink (`https://vaultlink-app.pages.dev`)  
> **Grounded in:** `DECISIONS.md` (ADR-001 to ADR-004), `SEO_STRATEGY.md`, `01-benchmarking.md`, `02-positioning.md`, attached Deep Research report, and live web-collision checks (Jan 1, 2027).  
> **Caveat:** Every candidate name below passed a preliminary live Google sweep only. Formal **USPTO / EUIPO / IP India trademark, WHOIS registrar, GitHub, and App Store / Play Store clearance** remains `[UNVERIFIED]` and must be run before purchasing domains or shipping.

---

## 1. The Case Against Keeping the "VaultLink" Name

Keeping "VaultLink" is not a minor marketing handicap — it is a compounding **legal, conversion, trust, and anti-phishing liability** that directly sabotages an otherwise strong cryptographic architecture (`ADR-002`, `ADR-004`).

1. **Active Federal Class 042 Trademark Encumbrance**  
   USPTO Registration **`6512923`** (Serial `90191675`, filed Sept 18, 2020, registered Oct 5, 2021) covers the exact word mark **`VAULTLINK`** in **International Class 042** (PaaS / computer software platforms), owned by VaultLink Inc. (`https://trademarks.justia.com/901/91/vaultlink-90191675.html`; post-2026 Section 8 maintenance filing `[UNVERIFIED]`). Investing brand equity or paid tiers into an exact-match Class 042 mark invites cease-and-desist friction or a forced rebrand under pressure later.
2. **Direct-Type & Word-of-Mouth Referral Leakage to Live Competitors**  
   Two live zero-knowledge secret sharers already occupy exact-match root domains: `https://vaultlink.io` and `https://www.usevaultlink.com`. A user who hears *"I put those files in VaultLink"* and types the obvious URL lands on a **text-only** secret box, sees no file upload, and concludes your product cannot handle files. Meanwhile, the Polish private beta at `https://vault-link-xi.vercel.app/` literally mocks up **`vaultlink.app/your-vault`** — the exact domain example previously cited in `PRD.md`.
3. **Unfixable Negative Trust Spillover in Search Results**  
   Security-conscious recipients vetting a cold passphrase prompt routinely Google the brand name. Today, `"VaultLink encryption"` / `"VaultLink safe"` surfaces:
   - *VaultLink: Password Vault* on iOS (`https://apps.apple.com/si/app/vaultlink-password-vault/id6833557739`; privacy policy `https://kennyhacrt.github.io/vaultlink-privacy/`) warning *"VaultLink's encryption is experimental and has not been independently audited. Use test credentials only."*
   - *Save Link Vault* on Android (`com.vaultlink.savelater`, `https://play.google.com/store/apps/details?id=com.vaultlink.savelater&hl=en_IN`) disclosing *"Data isn't encrypted"* and *"Data can't be deleted."*
   - `vaultlink.com` rated **21.6/100 ("Suspicious. Unsafe. Doubtful.")** on Scam Detector (`https://www.scam-detector.com/validator/vaultlink-com-review/`).
   - Mandō's satirical SSH parody (`https://mando.mattbierner.com/portfolio/ssh/`) mocking spoofed SOC 2 / FedRAMP badges directly in `"VaultLink"` + `"zero-knowledge"` search results.
4. **Unwinnable Organic & Developer-Ecosystem SERPs**  
   General and qualified queries are captured by established, high-authority domains: Console Vault (`VaultLink™` automotive safe, `https://www.consolevault.com/products/vaultlink-automated-locking-modual`), Waukesha State Bank (`VaultLink Online Banking`, `https://www.waukeshabank.com/vaultlink-online-banking-faqs`), and HomeFirst Finance India (`https://vaultlink.homefirstindia.com/`). On GitHub, `"vaultlink"` surfaces `Dream-Mosaic/mattermost-plugin-vaultlink` (which uses the *same* `PBKDF2-SHA-256 → HKDF-SHA-256 → AES-256-GCM` sequence), OpenROAD broken-email-auth complaints (`vaultlink.precisioninno.com`), and 2026 web-exploit CTF writeups (`Web8_vaultlink`, `Web9_vaultlink_revenge`).
5. **The `*.pages.dev` Phishing Multiplier**  
   Without owning `vaultlink.com` / `.io` / `.app`, your passphrase prompt sits on `vaultlink-app.pages.dev` (and API on `vaultlink-api.vaultlink.workers.dev`). In a late-2026 threat-feed analysis summarized by Secure.com (Dec 2026, per Deep Research report), Cloudflare Pages ranked **#2** among individual free hosting services for tracked phishing indicators (1,985 of 29,300 indicators), following Fortra's 104% surge (2024), LevelBlue SpiderLabs' 65,000 `pages.dev` / 60,000 `workers.dev` URLs, and EclecticIQ's 600+ impersonating subdomains (Nov 2025). Enterprise security-awareness training explicitly tells employees **not** to type passphrases on `*.pages.dev`.
6. **You Will Never Have a Cheaper Moment to Rebrand**  
   Evidence directly from `SEO_STRATEGY.md`: Google Search Console verification/sitemap submission is still a manual checklist item, **optional Google OAuth on `/dashboard` is currently disabled**, no Show HN launch or backlink campaign has executed yet, and no paid tiers exist. Moving *before* building SEO equity, backlinks, and paying customers cuts migration cost to a fraction of what a post-launch forced rebrand costs.

---

## 2. Rename vs. Reframe: Strategic Comparison

| Criterion | Option A: **Rename + Custom Domain** (Recommended) | Option B: **Reframe** (Keep "VaultLink" + descriptor, e.g., *"VaultLink Folders"*, move to custom domain) |
| :--- | :--- | :--- |
| **USPTO Class 042 (`6512923`) Risk** | **Eliminated** (assuming fresh mark clears search). | **Persists** — adding a descriptive word like "Folders" or "Files" rarely eliminates likelihood-of-confusion risk against an identical lead mark in IC 042. |
| **Referral & Direct-Type Leakage** | **Eliminated** — users searching the name find only you. | **High** — people drop descriptors in speech ("check my VaultLink") and type `vaultlink.io` or `usevaultlink.com`. |
| **Negative Trust Spillover** | **Eliminated** — clean SERP free of "experimental encryption", Scam Detector 21.6/100, and Mandō parody. | **Persists** — Google searches for `"VaultLink"` still surface those exact artifacts above or beside you. |
| **`*.pages.dev` Phishing Penalty** | **Eliminated** (via new custom root domain + custom API subdomain). | **Eliminated** *only* if paired with a non-`vaultlink.*` domain — which creates a confusing mismatch between URL and brand name. |
| **Backlink & SEO Equity Lost** | **Minimal right now** (pre-backlink-campaign per `SEO_STRATEGY.md`; preserve `301` redirect on marketing routes). | Slightly lower short-term, but caps long-term organic brand authority. |
| **Engineering & Repo Effort** | **Small & bounded** — ~15 frontend/SEO/test files + domain/Turnstile config (see §5). | Slightly smaller copy change, yet still requires custom domain + Turnstile + SEO migration anyway. |
| **Existing Vault Compatibility** | **100% preserved** if v1 crypto constants stay frozen (see §3). | 100% preserved. |

**Verdict:** **Rename + migrate to an owned custom domain + custom API subdomain now.** Reframing retains the worst risks (trademark exposure, referral leakage, SERP pollution) while paying nearly the same infrastructure migration cost.

---

## 3. Critical Architectural Guardrail: Do **NOT** Rename Crypto Domain-Separation Labels

Per `DECISIONS.md` (**ADR-002** and **ADR-004**):
- Encryption key HKDF info string: `vaultlink-enc-v1`
- Edit token HKDF info string: `vaultlink-edit-v1`
- Decryption canary string: `"vaultlink:ok"` (per Deep Research report)
- Edit token hashing rule: `SHA-256` of **UTF-8 bytes of the lowercase 64-char hex string** (`editTokenHashHex` / `verifyEditToken`)

> **Rule:** **Keep `vaultlink-enc-v1`, `vaultlink-edit-v1`, and `"vaultlink:ok"` frozen verbatim for v1 vaults** even after renaming the product! Renaming those strings in place will silently make every existing vault permanently undecryptable and cause `403` errors on valid edit tokens. If you want brand-neutral crypto strings later, introduce an explicit version field (e.g., `cryptoVersion: 2`) in the vault manifest/D1 schema and keep v1 fallback paths indefinitely until v1 vaults expire.

Also keep **`localStorage` key `'vaultlink-theme'`** migration-safe (read old key or fall back gracefully to system preference).

---

## 4. Candidate Name & Tagline Directions (Non-Cliché)

### Clichés & Collided Names Explicitly Ruled Out
- **Overused security prefixes/suffixes avoided:** `Vault`, `Link`, `Cipher`, `Lock`, `Crypt`, `Drop`, `Safe`, `Secret`, `Send`.
- **Ruled out via live Google check (Jan 1, 2027) due to existing apps/brands:** `DeadDrop` (Play Store app + sysctl AB appliance + OSS repos), `Tuckbox` (Apple App Store encrypted file vault + game), `StowKit` (open-source Mac mail archive engine), `FolderLock` (desktop/mobile suite), `HushBox` (`hushbox.ai` E2EE AI), `Keepsake` (ZKE document vault), `ClaspFolder` (macOS file-lock app), `Latchfolio` (token/3D), `Cairnbox` (studio folder UI block), `Dossiera` (Canadian accounting doc app), `Dispatchly` (`dispatch.ly`), `Bindle Box` (Play Store storage app), `Slipcase` (Play Store app), `Quietfolio` (game + Framer template), `Briefseal` (`briefseal.co.za` hotline platform), `Blindfolio` (`blindfolio.com` + GitHub CLI), `Keepshut` (UK fire-door firm).

### 7 Distinct Directions to Shortlist

| # | Name Direction | Suggested Tagline | Core Metaphor & Strategic Fit | Live Google Check (Jan 1, 2027) & Clearance Status |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Shutfolio** | *"A closed folder for files you can't leave on a shared drive."* | Crisp, easy to say aloud on a call (*"I put the PDFs in Shutfolio"*). Nails **folder** + **privacy** without clichés. | 0 exact-match hits in web sweep. Formal trademark/domain/store clearance `[UNVERIFIED]`. |
| **2** | **Blindbundle** | *"Send a sealed bundle of files, not a chain of passwords."* | Directly owns our **multi-file encrypted bundle** edge over one-time text sharers and single-file Bitwarden Send. | 0 exact-match hits in web sweep. Formal clearance `[UNVERIFIED]`. |
| **3** | **Foldshut** | *"Drop a folder, lock it in your browser, set its expiry."* | Punchy 2-syllable action verb/noun; strong wordmark ergonomics for compact nav & favicon. | 0 exact-match hits in web sweep. Formal clearance `[UNVERIFIED]`. |
| **4** | **Blindparcel** | *"Encrypted folders that vanish on schedule."* | Evokes an opaque courier parcel — the host moves the box without seeing the label, filename, or contents (`manifest.enc`). | 0 exact-match hits in web sweep. Formal clearance `[UNVERIFIED]`. |
| **5** | **Valisekit** | *"Carry sensitive docs anywhere without signing in."* | Leans directly into the **borrowed-device / travel / print-shop briefcase** JTBD (visa, ID, resume). | 0 exact-match hits in web sweep. Formal clearance `[UNVERIFIED]`. |
| **6** | **Tiedfolio** | *"Living folders sealed in your browser, open only with the phrase."* | Tactile stationery metaphor (tied string dossier) pairing naturally with **mutable 30–360-day client/accountant bundles** and your `IBM Plex` editorial aesthetic (`ADR-001`). | 0 exact-match hits in web sweep. Formal clearance `[UNVERIFIED]`. |
| **7** | **Satchelfold** | *"Private working folders — no account, no trace after expiry."* | Warm, memorable, anti-scareware feel; differentiates from cold "hacker/terminal" aesthetics like `vaultlink.io`. | 0 exact-match hits in web sweep. Formal clearance `[UNVERIFIED]`. |

> **Selection filter before buying:** Test finalists against (a) exact `.com` / `.app` / `.dev` availability (avoiding hyphenated or `get-` prefixes), (b) **USPTO TESS (IC 042 & IC 009)**, EUIPO, and IP India trademark registries, (c) GitHub org/repo + npm/app-store handles, (d) the **"phone call test"** (spell it aloud once without clarifying), and (e) **zero confusion** with financial/banking/phishing keywords.

---

## 5. Exact File-by-File Migration Checklist *(Cross-checked vs. repo, Jan 2, 2027)*

Replace `<OLD_ORIGIN>` = `https://vaultlink-app.pages.dev`, `<NEW_ORIGIN>` = `https://<newdomain>`, `<NEW_API_ORIGIN>` = `https://api.<newdomain>`, `<NEW_BRAND>` = chosen name. All `[verify in repo]` tags below have been verified directly against the repository without implementing the rebrand yet.

### A. Core 11 Requested Repo Files

| File | Exact Verified Changes Required | Verification Check |
| :--- | :--- | :--- |
| **`public/_redirects`** | Currently contains a single rule: `/v/* /vault 200` (no absolute URLs). Preserve that rewrite routing `/v/*` → `/vault.html` (`200`) and genuine `404.html` behavior (per `SEO_STRATEGY.md`). If keeping the old `vaultlink-app.pages.dev` deployment temporarily as a legacy host, configure **`301` redirects** for marketing routes (`/`, `/new`, `/security`, `/status`, `/privacy`, `/terms` → `<NEW_ORIGIN>/*`) while deciding explicitly whether legacy `/v/*` paths redirect to `<NEW_ORIGIN>/v/:splat` or remain readable in place. | Confirm `/v/test-slug` returns HTTP `200` (`vault.html`), unknown paths return HTTP `404` (`404.html`), and marketing routes on old host `301` cleanly. |
| **`src/shared/seo.ts`** | Replace brand name (`VaultLink` → `<NEW_BRAND>`) and `SITE_URL` (`'https://vaultlink-app.pages.dev'` → `<NEW_ORIGIN>`, line 1), which feeds `OG_IMAGE_URL`, `OG_IMAGE_ALT`, title templates, meta descriptions, `FAQ_ITEMS`, `getRouteMeta()`, and `buildStructuredData()`. Update `AUTHOR_PROFILE.repoUrl` (`line 10`) once GitHub repo is renamed (or rely on GitHub redirect). *Note:* `PRD.md` / `SEO_STRATEGY.md` spec drift (`8-char` min, `24h–360d`, `0002_multi_auth.sql` multi-auth code status) has already been reconciled in repo; re-check live provider enablement before launch. | Run `rg -i "vaultlink|pages\.dev|workers\.dev" src/shared/seo.ts` → 0 stale brand/host hits (except intentional author/legacy notes). |
| **`scripts/prerender.mjs`** | Verified `ROUTES` writes flat HTML files: `/ → index.html`, `/new → new.html`, `/dashboard → dashboard.html`, `/login → login.html`, `/signup → signup.html`, `/forgot-password → forgot-password.html`, `/security → security.html`, `/status → status.html`, `/privacy → privacy.html`, `/terms → terms.html`, `/__404__ → 404.html`. Update hardcoded `id="vaultlink-ld-json"` (line 82, match `src/App.tsx:134`) and the hardcoded `vault.html` shell metadata (`ogUrl: 'https://vaultlink-app.pages.dev/v/'`, `ogImage: 'https://vaultlink-app.pages.dev/og-image.png'`, `title`, `description`, `ogImageAlt` at lines 121–130). Confirm `/404.html` omits `<link rel="canonical">` and `/dashboard`, `/login`, `/signup`, `/forgot-password` keep `noindex, follow`. | Run `npm run build` and inspect generated `dist/index.html`, `dist/new.html`, `dist/security.html`, `dist/status.html`, `dist/vault.html`, and `dist/404.html` for `<NEW_ORIGIN>` canonicals and zero old strings. |
| **`public/sitemap.xml`** | Update every `<loc>` from `https://vaultlink-app.pages.dev/...` to `<NEW_ORIGIN>/...` for all public indexable routes (`/`, `/new`, `/security`, `/status`, `/privacy`, `/terms`). Keep `/dashboard`, `/login`, `/signup`, `/forgot-password`, `/v/*`, and `/404.html` **excluded** (per `SEO_STRATEGY.md`). Update `<lastmod>` to migration date. | Validate XML syntax + confirm zero `pages.dev` URLs + submit `<NEW_ORIGIN>/sitemap.xml` in Search Console. |
| **`public/robots.txt`** | Verified two blocks (`User-agent: Googlebot` and `User-agent: *`), each allowing `/` and disallowing `/v/`, `/vault`, `/api/`. Update `Sitemap:` directive (line 13) from `https://vaultlink-app.pages.dev/sitemap.xml` to `<NEW_ORIGIN>/sitemap.xml`. Keep `Disallow: /v/` (and keep the `Disallow: /v/` vs. `noindex` nuance documented on `/security`). | Confirm `curl -s <NEW_ORIGIN>/robots.txt` serves exact updated `Sitemap:` line. |
| **`public/llms.txt`** | Replace brand name, live URLs (`vaultlink-app.pages.dev`), and GitHub repo link. Already includes `/security`, `/status`, `8-char` min, `50 MB/file`, `250 MB/vault`, `24h–360d`, audit disclaimer, and `0002_multi_auth.sql` status. Preserve the intentional note that v1 HKDF labels (`vaultlink-enc-v1`, `vaultlink-edit-v1`) remain frozen. | Read top-to-bottom for zero stale `VaultLink` / `pages.dev` / `workers.dev` leftovers (outside frozen v1 crypto labels). |
| **`public/llms-full.txt`** | Replace brand name, `Canonical URL: https://vaultlink-app.pages.dev/` (line 5), Cloudflare Pages URL (line 65), and Worker API URL `https://vaultlink-api.vaultlink.workers.dev` (line 66) with `<NEW_ORIGIN>` and `<NEW_API_ORIGIN>`. **Preserve** the protocol labels `vaultlink-enc-v1` (line 27), `vaultlink-edit-v1` (line 28), and `"canary": "vaultlink:ok"` (line 30) with an explicit backwards-compatibility note (`ADR-002`, `ADR-004`). | Confirm spec parity with `HomePage.tsx`, `SecurityPage.tsx`, `LegalPages.tsx`, and `DECISIONS.md`. |
| **`public/manifest.webmanifest`** | Verified exact keys: `name`, `short_name`, `description`, `start_url` (`"/"`), `display` (`"standalone"`), `background_color` (`"#0d1118"`), `theme_color` (`"#161a24"`), and `icons` (`/favicon.svg`, `/apple-touch-icon.png`). Currently has no `scope` or `id` fields. Update `name`, `short_name`, and `description`; optionally add `"scope": "/"` and `"id": "/"`. | Validate JSON via browser DevTools → Application → Manifest with zero warnings. |
| **`public/og-image.png`** | Verified current asset: **`21,208 bytes` (21 KB)**, **`1200×630`**, 8-bit colormap PNG. Combined favicon size is **`4,760 bytes`** (`favicon.svg` 335 B + `favicon.ico` 3,263 B + `apple-touch-icon.png` 1,162 B) — both strictly within budget. Regenerate `og-image.png` with `<NEW_BRAND>` wordmark, updated tagline, and `<NEW_DOMAIN>` URL keeping size **under `50 KB`**. | Verify `og-image.png` `< 50 KB` (`1200×630`), favicons `< 5 KB` combined, and preview card renders cleanly on social/chat unfurlers. |
| **`public/googlee6b232d26116f068.html`** | Verified present (53 bytes). **Do NOT blindly copy this token to the new domain expecting it to verify automatically.** Keep it **on the legacy `vaultlink-app.pages.dev` deployment** while you retain that GSC property for change-of-address/monitoring. On the **new domain property**, prefer **DNS TXT Domain Property verification** (covers both `https://<newdomain>` and subdomains cleanly) OR generate a **fresh HTML verification file** from Search Console for `<NEW_ORIGIN>` and delete `googlee6b232d26116f068.html` from the new property's deploy once verified. | Confirm GSC verifies `<NEW_DOMAIN>` as a **Domain property** (and old `vaultlink-app.pages.dev` property stays verified during transition). |
| **`tests/seo.test.ts`** | Currently tests `normalizePathname`, `matchRoute`, `getRouteMeta().robots`/`canonicalPath`, and `buildStructuredData()` graph types across `/`, `/new`, `/security`, `/status`, `/privacy`, `/terms`, `/dashboard`, `/login`, `/signup`, `/forgot-password`, `/v/*`, and 404 (no hardcoded `vaultlink-app.pages.dev` assertions yet). Keep tests green and **add regression assertions** failing the suite if `vaultlink-app.pages.dev` or unintended `VaultLink` brand strings reappear in `dist/` (allowlisting frozen v1 crypto strings where appropriate). | Run `npm test` — all SEO assertions pass cleanly against the fresh `dist/` build. |

### B. Companion Repo, Security & Infrastructure Items (Do Not Forget)

| Area / File | Exact Verified Action Required |
| :--- | :--- |
| **`src/api/client.ts`** *(CRITICAL — added in cross-check)* | Update `PRODUCTION_API_BASE_URL` (`'https://vaultlink-api.vaultlink.workers.dev'`, line 60) and the hostname check (`host === 'vaultlink-app.pages.dev' \|\| host.endsWith('.vaultlink-app.pages.dev')`, line 67) to `<NEW_API_ORIGIN>` and `<newdomain>` (or set `VITE_API_BASE_URL` at Pages build time and update the fallback). |
| **`public/_headers`** | Update CSP `connect-src` (line 7) to allow `<NEW_API_ORIGIN>` instead of `https://vaultlink-api.vaultlink.workers.dev`. Keep `X-Robots-Tag` rules (including `/security` and `/status`) and `Referrer-Policy: no-referrer`. Re-run the header audit in `vaultlink-cloudflare-ops`. |
| **`public/.well-known/security.txt`** *(added in `e95d71a`)* | Update `Canonical:` (`https://vaultlink-app.pages.dev/.well-known/security.txt`, line 4) and `Policy:` (`https://vaultlink-app.pages.dev/security`, line 5) to `<NEW_ORIGIN>`, and update `Contact:` if repo URL changes or once `security@<newdomain>` is live. |
| **`index.html`** | Replace hardcoded title/description/OG/Twitter URLs (`lines 6, 12–14, 20–21, 27, 30, 35, 38`). Keep `localStorage.getItem('vaultlink-theme')` (line 55) migration-safe. |
| **`src/App.tsx`** | Replace header/footer brand text (`VaultLink`), `id="vaultlink-ld-json"` (line 134, matching `scripts/prerender.mjs`), and keep `localStorage.setItem('vaultlink-theme', theme)` migration-safe. |
| **`src/pages/HomePage.tsx`** | Replace `VaultLink` prose, update lookup input placeholder from `vaultlink-app.pages.dev/v/...` (line 128) to `<newdomain>/v/...`, and optionally rename FAQ `<details name="vaultlink-faq">` (line 189). |
| **`src/pages/CreateVaultPage.tsx`** *(added in cross-check)* | Update hardcoded `previewHost` default `'vaultlink-app.pages.dev'` (lines 146 & 149) to `<newdomain>`. |
| **`src/pages/SecurityPage.tsx`, `src/pages/StatusPage.tsx`, `src/pages/LegalPages.tsx`** | Replace `VaultLink` copy in prose. Keep `vaultlink-enc-v1`, `vaultlink-edit-v1`, `"vaultlink:ok"`, and `vaultlink-theme` references verbatim until v2/migration. |
| **`src/components/FeedbackModal.tsx` & `src/components/VaultCreatedModal.tsx`** *(added/updated in `47513df` / `9d27870`)* | Replace `VaultLink` copy in modal title/description/receipt `.txt`/`.ics` `PRODID`/`SUMMARY`/`UID`/filenames and feedback prompt text. |
| **`src/crypto/engine.ts` & Worker `verifyEditToken`** | **DO NOT modify** `vaultlink-enc-v1`, `vaultlink-edit-v1`, `"vaultlink:ok"`, or UTF-8 hex hashing (`ADR-002`, `ADR-004`). |
| **`docs/SEO_STRATEGY.md` & `docs/DECISIONS.md`** | Update `docs/SEO_STRATEGY.md` URLs (lines 9, 13, 29); append a new **`ADR-005: Brand Rename & Custom Domain Migration`** (do *not* rewrite ADR-001–004, since `DECISIONS.md` is append-only!). |
| **Cloudflare Pages + Workers + Turnstile** | Attach `<newdomain>` (frontend) and `api.<newdomain>` (Worker custom domain, removing `*.workers.dev` exposure in browser). Add `<newdomain>` to **Cloudflare Turnstile allowed hostnames** (forgetting this breaks vault creation/unlock!). Update Worker `CORS` `ALLOWED_ORIGINS` (`APP_URL`). Never expose `ADMIN_API_KEY`, `TURNSTILE_SECRET_KEY`, or `CLOUDFLARE_API_TOKEN` with `VITE_` prefix. |
| **GitHub Repo (`ShajafKhan/VaultLink`)** | Rename repo (GitHub auto-redirects old repo URLs/clones until claimed), update Website URL, topics, and README; verify public crawlability (previously `[UNVERIFIED]` in automated retrieval). |

---

## 6. Cutover & Verification Gate

Run all checks from `SEO_STRATEGY.md` before cutting DNS:

1. `npm run lint` — zero lint errors.
2. `npm run worker:typecheck` — zero Worker type errors.
3. `npm test` — passes updated `tests/seo.test.ts` + Worker/crypto parity tests (verify v1 vaults using frozen `vaultlink-enc-v1` / `vaultlink-edit-v1` still decrypt and edit with `200`, not `403`).
4. `npm run build` — verify `dist/og-image.png` `< 50 KB`, favicons `< 5 KB` combined, zero `VITE_` secrets leaked into `dist/`.
5. Run header audit (`vaultlink-cloudflare-ops`) against deployed `<NEW_ORIGIN>` and verify live Turnstile widget loads on `/new` and `/v/<test>`.
6. Submit `<NEW_ORIGIN>/sitemap.xml` in Google Search Console; inspect `/`, `/new`, `/privacy`, `/terms`, `/v/example-test`, and `/nonexistent-path` (confirm HTTP `404`).