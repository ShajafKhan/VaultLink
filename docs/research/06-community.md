# VaultLink Community Home, Non-Intrusive Feedback Loop & Launch Kit

> **As of:** January 1, 2027  
> **Grounded in:** `VaultCreatedModal.tsx`, `ReportModal.tsx`, `DECISIONS.md` (`ADR-001`, `ADR-002`), `SEO_STRATEGY.md`, `02-positioning.md`, and `03-rebrand.md`.  
> **Privacy rule:** Zero third-party analytics popups, zero NPS widgets, zero cookies, and **never** auto-attach a vault URL, `vaultId`, filename, or passphrase to feedback. Launch drafts use `<NEW_BRAND>` / `<NEW_DOMAIN>` placeholders so they stay decoupled from the collided "VaultLink" name (`03-rebrand.md`).

---

## 1. Non-Intrusive In-Product Feedback Loop

Most privacy tools ruin trust by slapping Intercom bubbles, PostHog surveys, or cookie banners onto an encryption workflow. Keep feedback **pull-based, optional, keyboard-accessible, and consistent with `ADR-001`**.

### Placement Map (3 Quiet Touchpoints)

| Touchpoint | Exact UI Placement | Behavior & Privacy Guardrail |
| :--- | :--- | :--- |
| **1. `VaultCreatedModal.tsx` (Primary Moment of Delight)** | Single muted text row *below* the `Close` / `Open Vault` action divider (never competing with QR code or `Copy` button). Example copy: *"First time using `<NEW_BRAND>`? Share quick feedback"* (opens `FeedbackModal`). | Zero auto-popup. Zero delay. **Does not pass `vaultId`** into `FeedbackModal` props (unlike `ReportModal`, which genuinely requires `vaultId` for abuse triage!). |
| **2. Global Footer & `/security` Page** | Quiet `Feedback & Ideas` link beside `Privacy Policy`, `Terms of Service`, `Security`, and `Status`. | Always reachable without hunting; keeps `/v/:vaultId` uncluttered until unlocked or locked. |
| **3. Non-Fatal Recovery Moments** | Tiny `Tell us what went wrong` link inside `409 Conflict` / browser ZIP memory warning / upload retry error banners. | Captures high-signal friction right where it happens; attaches **only** an optional static error code enum (e.g., `conflict_409`), never URL path or file metadata. |

> **Where NOT to place feedback prompts:** Never on the `/v/:vaultId` passphrase unlock screen (looks phishy to cold recipients), never inside `ReportModal.tsx` (keep abuse reporting clean for `malware`/`phishing`/`illegal_content` moderation), and never as a forced modal on exit.

### Reusing `ReportModal.tsx` → `FeedbackModal.tsx`

Your existing `ReportModal.tsx` already implements the exact accessible, focus-trapped `Modal` pattern (`ADR-001`): `<select>` category, `<textarea rows={3} maxLength={500}>`, `min-h-[44px]` controls, `var(--bg-canvas)` / `var(--border-hairline)` tokens, error display, and inline `submitted` confirmation state.

Clone that layout cleanly into `src/components/FeedbackModal.tsx`:

- **Title:** `Share feedback`
- **Description:** `Help improve <NEW_BRAND>. Do not include vault links, passphrases, or filenames.`
- **Category `<select>` (replaces `REASON_OPTIONS`):**
  - `bug` — `Something broke or felt slow`
  - `idea` — `Feature idea or workflow request`
  - `trust` — `Security, privacy, or wording question`
  - `confusing` — `Confusing step or UI friction`
  - `other` — `Other feedback`
- **Optional `<textarea maxLength={500}>`** — placeholder: *"What were you trying to do, and what happened? (No vault URLs or passphrases.)"*
- **Optional coarse context checkbox (unchecked by default):** *"Include browser family & screen width (e.g., Safari mobile)"* — zero IP, zero `vaultId`.

### Submission Transport: Option A (Recommended for Launch) vs. Option B

| Option | How It Works | Pros | Cons |
| :--- | :--- | :--- | :--- |
| **Option A: GitHub Discussions + Email Fallback (Recommended for v1)** | Submitting composes a pre-filled **GitHub Discussion URL** (opening in a new tab with category + body pre-populated) plus a one-line `mailto:feedback@<newdomain>` fallback for non-GitHub users. | **Zero new D1 table / API endpoint**, zero spam/Turnstile maintenance, zero extra data stored in `PrivacyPage`, keeps discussions public & searchable. | Requires a GitHub account for direct posting (mitigated by `mailto:` fallback). |
| **Option B: First-Party `POST /api/feedback`** *(Add later only if non-dev volume warrants it)* | Posts JSON into a **separate** D1 table (`product_feedback` — **never** `abuse_reports`!) with Turnstile + rate limit + auto-expiry purge. | Works for non-technical accountants/travelers without leaving the app. | Adds moderation/spam surface and requires updating `PrivacyPage` data-at-rest table. |

**Architectural decision:** Ship **Option A** first. Do **not** mix product feedback into `abuse_reports` (`ReportModal.tsx`).

---

## 2. Primary Community Home Recommendation: **GitHub Discussions**

Choose **one** primary community home so conversations don't fragment across empty rooms.

| Platform | Fit for Core Early Adopters | SEO & Searchability | Moderation Burden (Solo Maintainer) | Phishing / Scam-DM Risk | Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **GitHub Discussions** | **Very high** — devs, security reviewers, Show HN visitors, and Cloudflare builders already live on GitHub (`SEO_STRATEGY.md`). | **High** — public Q&A and feature threads rank on search and stop repeat questions. | **Low** — async, structured, zero "empty live chat" feel. | **Low** — no real-time impersonation DM flood. | **PRIMARY HOME** ✅ |
| **Discord** | Medium — appeals to power users, excludes privacy minimalists wary of Discord tracking/account walls. | **Zero** — trapped behind login, invisible to search engines. | **High** — looks dead if quiet, noisy if busy. | **Critical** — crypto/security Discords attract fake-support scam DMs. | **Skip for now** |
| **Reddit** | High for **discovery**, low for structured roadmap/issue tracking. | Moderate (thread churn hides older answers). | Moderate–High — strict anti-self-promo rules across `r/privacy` & `r/selfhosted`. | Moderate. | **Use only for one-time launches**, not as home |

> **Sequencing note:** Enable GitHub Discussions **after** finalizing the repo rename (`03-rebrand.md`) — GitHub redirects old repo URLs cleanly, and launching straight under `<NEW_BRAND>` avoids seeding permanent public threads under the collided "VaultLink" name.

---

## 3. Starter GitHub Discussions Categories (Keep It Lean: 5 Total)

Avoid launching with 12 empty categories. Five crisp lanes cover everything:

1. **`Announcements`** *(Maintainer-only posting)* — Release tags (`v1.0.0`), rebrand/custom-domain migration notices, cron/infra changes, future audit updates.
2. **`Q&A`** *(Answerable format)* — Browser compatibility, Web Crypto / `PBKDF2` questions, Cloudflare Workers/D1/R2 architecture, troubleshooting.
3. **`Ideas & Roadmap`** *(Upvoting enabled)* — Structured home for prioritization (e.g., *Split Read-Only vs. Edit passphrases*, *Append-only "Collect Docs" intake*, *`.ics` expiry reminders*, *`409` auto-merge*).
4. **`Use Cases`** — Real-world workflows (travel briefcases, client document packs, cross-ecosystem handoffs). Rule pinned: *never post live `/v/` URLs or real filenames.*
5. **`Security & Protocol Review`** — Public design critique, CSP/header audits, threat-model discussion. **Pin bold top notice:** *Do NOT post active vulnerabilities publicly — report privately via GitHub Private Vulnerability Reporting or `security@<newdomain>`.*

---

## 4. Copy-Ready Launch Posts

> **Placeholders to swap before posting:** `<NEW_BRAND>`, `<NEW_DOMAIN>`, `<REPO_URL>`. Verify every live detail (especially which `0002_multi_auth.sql` login options are enabled in production!) before hitting Publish. **Never claim** audits, certifications, user counts, or uptime SLAs you do not have.

### Draft 1: Pinned Welcome Post (GitHub Discussions → `Announcements`)

```markdown
Title: Welcome to <NEW_BRAND> Discussions (start here + security reporting)

Welcome! <NEW_BRAND> (<NEW_DOMAIN>) is an open-source, zero-knowledge **encrypted multi-file folder** built on the native Web Crypto API and Cloudflare Pages, Workers, D1, and R2.

Unlike one-time text pastebins, folders hold multiple files (50 MB/file, 250 MB/vault encrypted), encrypt filenames/MIME types/folder labels locally (`manifest.enc`), preview inline, export as client-side ZIPs, allow edits/replacements with optimistic locking (`409 Conflict`), and auto-purge after 24 hours to 360 days.

### Where to post
- **Q&A** — How encryption, browser limits, or Cloudflare setup works.
- **Ideas & Roadmap** — Upvote or suggest next features (top on our radar: split Read-Only vs. Edit passphrases and append-only intake links).
- **Use Cases** — Share workflows (please never paste live `/v/` links or real passphrases).
- **Security & Protocol Review** — Critique our threat model, crypto choices, or HTTP headers.

### Reporting a security vulnerability (private)
Please do **not** open public discussions or issues for exploitable bugs. Use GitHub Private Vulnerability Reporting or email `security@<newdomain>`.

### Honest current status
- No independent third-party cryptographic audit has been completed yet.
- Not SOC 2, ISO 27001, or HIPAA certified.
- In v1, the same passphrase derives both the encryption key and edit token — anyone who can decrypt a folder can also edit or delete its contents.

Feedback here directly shapes what ships next. Thanks for kicking the tires!
```

### Draft 2: Show HN Post (Aligned with `SEO_STRATEGY.md` §3)

```text
Title: Show HN: <NEW_BRAND> – Accountless, editable zero-knowledge folders on Cloudflare

Hi HN,

I built <NEW_BRAND> (<NEW_DOMAIN>) to sit between one-time text secret sharers and full cloud drives.

Most encrypted sharing tools either ban/cap files to tiny strings (and break when Outlook Safe Links or Slack unfurlers pre-fetch them) or force an account/fixed 7-day immutable link. I wanted a disposable folder I could share without logging in — to grab travel PDFs on a borrowed PC or send a living bundle of docs to an accountant and swap revised drafts without sending a new link.

How it works (source: <REPO_URL>):
- Web Crypto API in browser: 16-byte salt, PBKDF2-SHA-256 (600,000 iterations), HKDF-SHA-256 domain separation into a non-extractable AES-256-GCM key and a 256-bit edit_token (server stores only SHA-256 of the UTF-8 hex string, compared constant-time).
- Fresh 12-byte IV per file and manifest; encrypts files, filenames, MIME types, and folder labels locally (`manifest.enc`).
- Limits: 50 MB/file plaintext, 250 MB/vault encrypted, 24h / 7d / 30d / 90d / 360d TTL with a daily UTC Cron Trigger purge on Cloudflare D1 + R2.
- Inline previews, sequential client-side ZIP download (`fflate`), SVG QR handoff, and atomic manifest commits with `409 Conflict` optimistic locking.

Honest caveats / threat boundaries (full notes on <NEW_DOMAIN>/security):
- Not third-party audited yet and no compliance certifications.
- Tradeoff in v1: because both decryption and edit authority derive from one passphrase, anyone who can open a folder can also edit or delete it. Split Read-Only vs. Edit passphrases are next on the roadmap.
- Because it runs in a browser, users still trust the served JS bundle (source is open for inspection).

Would genuinely appreciate HN's critique on the crypto separation, threat model, and atomic D1/R2 commit flow.
```

### Draft 3: Short Community Post (`r/privacy` / `r/cloudflare` / Dev.to Intro)

> Check each subreddit's self-promotion/Showoff rules before posting. Lead with technical architecture and open trade-offs, not sales copy.

```markdown
Title: I built an open-source, accountless encrypted folder tool on Cloudflare Workers + D1 + R2

I kept running into the same gap: password pastebins don't handle multi-file PDF bundles (and get eaten by email link scanners), while Google Drive/Dropbox require master-account logins and lock link expiry/passwords behind paid tiers.

So I built **<NEW_BRAND>** (<NEW_DOMAIN>) — disposable, editable, zero-knowledge folders that run on the Web Crypto API and Cloudflare Pages/Workers/D1/R2.

**Key engineering details**
- Client-side `PBKDF2-SHA-256` (600k iterations) + `HKDF-SHA-256` separating the `AES-256-GCM` key from a hashed `edit_token` (server never sees plaintext files, filenames, MIME types, labels, or passphrases).
- Atomic manifest commits on D1 (`expectedVersion` -> `409 Conflict`) so blob status commits and `250 MB` quota checks stay consistent.
- Daily `03:00 UTC` Cron Trigger cleans expired vaults and orphaned `pending` R2 blobs.
- `50 MB/file`, `250 MB/vault`, `24h–360d` expiry, inline preview, sequential client-side ZIP via `fflate`.

**Current limitations (transparent up front)**
- Unaudited indie project (open source for inspection: <REPO_URL>).
- Single passphrase in v1 grants both view and edit/delete rights; split Read-Only vs. Edit passphrases are next.

Security notes: <NEW_DOMAIN>/security — feedback and code critique welcome!
```

---

## 5. Minimal Maintainer Cadence & Moderation Guardrails

- **Weekly async pass:** Triage new `Q&A`, tag reproducible `Ideas & Roadmap` requests, and link accepted items back to `TODO.md` / `DECISIONS.md`.
- **Hard redaction rule:** If any user accidentally pastes a live `/v/<slug>` URL, passphrase, or real filename inside Discussions or a feedback email, **delete/edit it immediately** (and advise rotating/deleting the vault).
- **Avoid vanity metrics:** Track concrete qualitative signals — repeated friction points mentioned across ≥2 threads, crypto/header critiques resolved, and `Ideas & Roadmap` upvotes (e.g., demand for Read/Edit split vs. Drop-Box intake) — rather than chasing artificial Discord member counts or backlink blasts (`SEO_STRATEGY.md` §3).