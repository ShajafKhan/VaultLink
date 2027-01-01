# VaultLink Blind Spots: Jobs-to-be-Done, Workflow Edge Cases & Unsolved User Pain Points

> **As of:** January 1, 2027  
> **Primary subject:** VaultLink (`https://vaultlink-app.pages.dev`)  
> **Grounded in:** `DECISIONS.md` (ADR-001 to ADR-004), `SEO_STRATEGY.md`, `HomePage.tsx`, `LegalPages.tsx`, `01-benchmarking.md`, `02-positioning.md`, and attached Deep Research report.  
> **Discipline:** No invented pricing, limits, SLAs, time estimates, or security claims. Unverified items are flagged `[UNVERIFIED]`.

---

## 1. Expanded Jobs-to-be-Done (Functional, Emotional & Social)

Text-only secret sharers and mainstream cloud drives leave **six concrete Jobs-to-be-Done** underserved. Four align directly with your existing v1; two (#5 and #6) represent high-value blind spots worth designing for deliberately.

| # | Job-to-be-Done | Functional Job | Emotional / Social Job | Current Fit in VaultLink v1 |
| :--- | :--- | :--- | :--- | :--- |
| **1** | **Borrowed-Device / Print-Shop / Travel Briefcase** | Open passport scan, visa PDF, boarding pass, or resume on a hotel/library/print-shop PC with zero account sign-in. | *"Don't make me risk 10 years of Gmail/Drive just to print two PDFs."* | **Strong fit** (passphrase-only, inline preview, `Lock Vault`, `24h–360d` TTL) — undermined by `*.pages.dev` URL distrust and kiosk download residue. |
| **2** | **Living External Document Bundles** | Share 5–30 sensitive files (W-9, IDs, contracts, `.env` configs, tax schedules) for 30–90 days and replace revised drafts without sending new links. | *"Look organized and trustworthy to my client or accountant without forcing them to create yet another account."* | **Core differentiator** (`manifest.enc` filename encryption, client-side ZIP, `409 Conflict` optimistic locking) — **blocked by single-passphrase edit/delete coupling (`ADR-002`).** |
| **3** | **Cross-Ecosystem, Scanner-Safe Handoff** | Send mixed binaries, certs, screenshots, and configs across Google Workspace, M365, Slack, and WhatsApp without guest accounts or link burners. | *"Just let the link work when my teammate actually clicks it — not break in Defender Safe Links."* | **Strong fit** (Turnstile + passphrase gate stops bot pre-fetching; `Referrer-Policy: no-referrer`). Needs `/security` page + non-`*.pages.dev` domain for IT reviewers. |
| **4** | **Self-Cleaning Private Archive** | Hold sensitive personal/project files off scanning clouds for 90–360 days with guaranteed automatic deletion. | *"Give me peace of mind that forgotten shares won't linger forever."* | **Strong fit** (mandatory TTL + daily UTC cron purge per `ADR-003`) — **lacks zero-knowledge expiry reminders.** |
| **5** | **Two-Way Client Intake ("Collect Docs Safely")** *(Blind Spot)* | Let a client, tenant, or job candidate *upload* ID scans / signed PDFs into a folder **without** letting them read or delete other files. | *"Stop asking clients to email passport photos in plain text."* | **Not safe in v1.** Today, anyone with the passphrase can read, overwrite, or delete *everything* in the vault (`ADR-002`). |
| **6** | **Phone-to-Laptop Instant Bridge** *(Blind Spot)* | Move 3–10 photos/PDFs captured on a phone onto a locked-down work laptop or desktop where personal cloud sync & AirDrop/USB are blocked. | *"Faster and safer than emailing attachments to myself."* | **Partial fit.** SVG QR code helps laptop→phone, less obvious for phone→laptop (needs short typable opaque code + instant copy workflow). |

---

## 2. Twelve Architectural & Workflow Edge Cases (Directly Exposed by Our Repo)

Each edge case below maps straight to our actual design in `DECISIONS.md`, `SEO_STRATEGY.md`, `HomePage.tsx`, and `LegalPages.tsx`.

### 1. Single-Passphrase View/Edit Privilege Coupling (`ADR-002`)
- **What breaks:** Both the AES-256-GCM key (`vaultlink-enc-v1`) and the server-verified `edit_token` (`vaultlink-edit-v1`) derive from the **exact same passphrase**. Any external recipient who can read a vault can rename, replace, or **permanently delete** every file inside it — and there is no recycle bin or undo.
- **Direct fix (v2 additive protocol):** Offer optional **split Read-Only vs. Edit passphrases** (encrypt file key with read-derived KEK or wrap master key for both; derive `edit_token` exclusively from the creator's Edit passphrase). Until shipped, warn senders plainly in `/new` and `TermsPage` that *"Anyone with this passphrase can also add, replace, or delete files."*

### 2. Disabled `/dashboard` Google OAuth = Total URL Loss Risk (`SEO_STRATEGY.md`)
- **What breaks:** `SEO_STRATEGY.md` confirms optional Google OAuth on `/dashboard` is **currently disabled**. Without an account (and without `usevaultlink.com`'s `localStorage` sender list, which leaks history on shared PCs and vanishes across devices), a sender who clears cookies or switches phones permanently loses track of their `/v/<id>` URL — even if they remember the passphrase!
- **Direct fix (zero-account, zero-server-metadata):** On vault creation success, offer a one-click **Save Vault Receipt** download (plain `.txt` or `.ics` calendar file containing the vault URL + expiry date + *explicitly NO passphrase*) and optional bookmark prompt.

### 3. `409 Conflict` Concurrent-Edit Data Loss (`ADR-004`)
- **What breaks:** `ADR-004` enforces atomic manifest commits with `expectedVersion` → `409 Conflict`. If Alice uploads a revised PDF at the same moment Bob renames another file on a slow connection, a naive error toast forces Alice to redo encryption and upload from scratch.
- **Direct fix:** On `409 Conflict`, automatically re-fetch the latest encrypted manifest, decrypt in memory, **attempt non-conflicting manifest merge** (if Alice added a new file ID and Bob only touched a different file ID), and retry the commit seamlessly — prompting the user only on true same-file collisions.

### 4. Interrupted Uploads & `pending` → `committed` Orphan Quota Confusion (`ADR-003` / `ADR-004`)
- **What breaks:** When mobile Safari kills a background tab or Wi-Fi drops at 85% of a 50 MB upload, `pending` blobs sit in R2 until the daily Cloudflare Cron Trigger purges orphans (`ADR-003`). Meanwhile, users re-trying uploads immediately could misread why storage feels stuck or whether a half-uploaded file is visible.
- **Direct fix:** Validate file sizes and projected `250 MB` encrypted quota **client-side *before* running PBKDF2/encryption**, support per-file retry without re-encrypting already committed siblings, and clearly display *"Uncommitted / failed uploads are never visible to recipients and clear automatically."*

### 5. Browser RAM & Low-Power Device Ceilings (ZIP + Large Blobs + 600k PBKDF2)
- **What breaks:** `HomePage.tsx` promises `50 MB/file`, `250 MB/vault`, and `PBKDF2-SHA-256 (600,000 iterations)` (`ADR-002`). On mid-range Android devices or older laptops:
  - Running 600,000 PBKDF2 iterations on the main UI thread freezes typing/scrolling briefly (users assume the button broke and double-click).
  - Decrypting all files simultaneously into memory to build a browser-side ZIP near `250 MB` can trigger tab OOM crashes.
- **Direct fix:** Run PBKDF2 + AES-GCM inside a **Web Worker** with real phase progress (`Deriving key → Encrypting 2/5 → Uploading`), stream/chunk ZIP assembly sequentially (releasing each decrypted buffer as it's appended where supported), and warn mobile browsers before building >100 MB in-memory ZIPs (offering individual file downloads cleanly).

### 6. Custom Slugs & Kiosk Download Residue Leak Metadata
- **What breaks:** Although `manifest.enc` hides filenames, MIME types, and folder labels on the server, **two leaks happen at the edges**:
  1. A user picks a descriptive custom slug like `/v/jane-doe-tax-return` — exposing PII in browser history, corporate proxy/DNS/TLS access logs, and shoulder-surfing.
  2. Opening a PDF via download instead of inline preview leaves plaintext `Jane_Doe_SSN.pdf` in `~/Downloads` on a shared hotel or library PC.
- **Direct fix:** Default to **random unguessable opaque IDs**; show an inline privacy warning whenever a user types a custom slug (*"Custom IDs appear in URLs and browser history — avoid names or doc types"*); keep inline preview as the primary click action; display a compact 3-line kiosk reminder (*"On a shared PC? Use private browsing, preview instead of downloading, and click Lock Vault"*).

### 7. Human-Chosen Weak Passphrases & Same-Channel Sharing (`8` vs. `12` Char Drift)
- **What breaks:** `HomePage.tsx` enforces an **8-character minimum** (while `PRD.md` cites 12 — resolve this drift immediately). Because anyone with ciphertext + salt can attack passwords offline if server storage is ever breached, an 8-character word (`summer26`) is brittle. Worse, users routinely paste both the **URL and passphrase inside the exact same Slack/WhatsApp/email message**, defeating out-of-band key separation!
- **Direct fix:** Ship a one-click **diceware passphrase generator** (4–5 random easy-to-type words — works wonderfully even on kiosk keyboards!), show an honest entropy indicator warning against short/common 8-char inputs, and split the post-create share UI into **Step 1: Copy Link** and **Step 2: Copy Passphrase (send in a different app, e.g., SMS/Signal vs. email)**.

### 8. `robots.txt` `Disallow: /v/` vs. `X-Robots-Tag: noindex` Catch-22 (`SEO_STRATEGY.md`)
- **What breaks:** Directly documented in `SEO_STRATEGY.md` §2: because `/v/` is disallowed in `robots.txt`, **Googlebot cannot crawl `/v/<slug>` to read `X-Robots-Tag: noindex, nofollow`**. If a user pastes a live vault URL in a public GitHub issue, forum, or tweet, the bare URL could theoretically surface as an uncrawled link in search results without being actively de-indexed.
- **Direct fix:** Rely on opaque unguessable default IDs (never list `/v/` URLs publicly), add a clear note on `/security` explaining why `/v/` is unindexed, and note the exact tradeoff in your threat-boundary matrix so security reviewers appreciate you actually understood Googlebot behavior rather than hand-waving it.

### 9. Silent Expiry With Zero Warning (Accountless Tradeoff)
- **What breaks:** Because VaultLink collects no sender email, a `30d`, `90d`, or `360d` vault silently vanishes when the daily UTC cron trigger runs (`ADR-003`). Users lose tax/visa/project files they assumed they had "a few more days" to pull down.
- **Direct fix:** Offer a **one-click `.ics` expiry reminder** (e.g., 3 days before TTL) generated purely in-browser at creation time — zero email stored, zero tracking, zero server complexity.

### 10. Cold-Link Phishing Anxiety for External Recipients
- **What breaks:** Even after moving off `*.pages.dev`, an accountant or lawyer receiving a link asking for a passphrase pauses and asks *"Is this a credential-harvesting site?"*
- **Direct fix:** Put a calm, non-marketing one-line trust strip on `/vault.html` (*"Passphrase unlocks files locally in your browser — never sent to the server"* + link to `/security`), show the **verified file count / encrypted size** *only* as safe non-sensitive context (or keep hidden if minimizing metadata leakage — state the choice plainly!), and keep the **Report Abuse** link visible as already promised in `TermsPage`.

### 11. Wrong-Passphrase Frustration (Typos vs. Wrong Vault vs. Expired)
- **What breaks:** Case-sensitive passphrases typed on a mobile screen or kiosk keyboard fail decryption on the `"vaultlink:ok"` canary with zero hint whether Caps Lock was on, a trailing space got pasted from WhatsApp/iMessage, or the vault already expired.
- **Direct fix:** Add a **passphrase visibility toggle**, **Caps Lock warning**, automatic detection warning for **leading/trailing whitespace** (don't silently mutate valid spaces in a passphrase — *warn and offer one-tap trim!*), and explicit distinction between expired/missing vaults vs. wrong passphrase (with Turnstile + rate limiting guarding against slug/password probing).

### 12. Abrupt File-Size / Tag-Overhead Wall (`50 MB` / `250 MB`)
- **What breaks:** `HomePage.tsx` specifies `50 MB/file` plaintext and `250 MB/vault` encrypted total (including the 16-byte AES-GCM authentication tag per file + encrypted manifest). Users dropping 5 files totaling `249.9 MB` hit a baffling failure after waiting for client-side encryption.
- **Direct fix:** Render a **live encrypted-size quota bar** in `/new` and inside unlocked vaults that accounts for AES-GCM tags + manifest padding up front, flagging oversized files *immediately* upon drag-and-drop with actionable advice (e.g., compress PDF or split into a second vault).

---

## 3. Prioritized Blind-Spot Solution Matrix

| Solution | Solves Edge Case / JTBD | Relative Effort | Crypto / Schema Impact | Primary Repo Touchpoint |
| :--- | :--- | :--- | :--- | :--- |
| **Pre-flight quota bar + 16-byte tag accounting + Web Worker progress** | #4, #5, #12 | **Low** | None (client UI) | `src/crypto/engine.ts`, `/new` & vault view |
| **Diceware generator + two-step share ("Link" vs. "Passphrase") + whitespace/Caps Lock cues** | #7, #11 | **Low** | None (client UI) | `/new`, share modal, unlock form |
| **`.ics` expiry reminder + Save Vault Receipt (no passphrase)** | #2, #9 | **Low** | None (client-only download) | Vault-created confirmation screen |
| **Opaque default IDs + custom-slug PII warning + kiosk hygiene strip** | #1 (JTBD), #6, #8 | **Low** | None (client UI) | `/new`, `/vault.html`, `/security` |
| **Auto-refresh + non-conflicting manifest merge on `409 Conflict`** | #3 | **Medium** | None (uses existing `ADR-004` `expectedVersion`) | `src/api/client.ts`, vault state controller |
| **Split Read-Only vs. Edit passphrases** | #2 (JTBD), #1 | **Medium–High** | **Additive `cryptoVersion: 2`** (preserve v1 verbatim!) | `src/crypto/engine.ts`, `src/shared/schemas.ts`, Worker + D1 migration |
| **Append-only "Collect Docs" Drop-Box Mode** | #5 (JTBD) | **High** | Asymmetric public-key wrapping (`cryptoVersion: 2+`) | New crypto envelope + Worker upload-only token |
| **Opt-in Zero-Knowledge Dashboard / Passkey Sync** *(replace disabled Google OAuth)* | #2 | **High** | New auth + encrypted link-list blob | `/dashboard` + Worker auth layer |

---

## 4. Recurring User Pain Points Rivals Still Leave Unsolved

| User Pain Point | How Incumbents Fail (Grounded in `01-benchmarking.md` / `02-positioning.md`) | Our Direct Advantage Once Gaps Above Are Closed |
| :--- | :--- | :--- |
| **"Safe Links / Slack unfurler burned my one-time link before my colleague opened it."** | Single-view text sharers (`vaultlink.io`, OneTimeSecret, Yopass) self-destruct on naive fetch or ban files outright. | Passphrase gate + Turnstile + configurable 24h–360d retention keeps bundles alive across link scanners and multiple devices. |
| **"I sent 8 tax PDFs, then found a typo in #3 — now I have to resend a whole new link and password."** | Tresorit Send (`https://send.tresorit.com`) is **immutable** (fixed 7d / 10 downloads); Bitwarden Send (`https://bitwarden.com/en-gb/products/send/`) allows only **1 file** per Send (paid plan required). | Editable multi-file folders with `409 Conflict` locking let senders swap revised drafts in place (and split Read/Edit passphrases will make this safe for client handoffs). |
| **"Google Drive won't let me set a link password or expiry without a paid business tier."** | Google Drive free accounts lack public-link expiry; Dropbox restricts link passwords/expiry above Plus ($9.99–$11.99/mo); OneDrive free 5 GB tier lacks both. | Mandatory `24h–360d` TTL + passphrase encryption built in at **$0** (no account required). |
| **"I don't want to expose my whole Google/Microsoft account just to print a boarding pass at a hotel."** | Mainstream drives require master-account sign-in; Wormhole (`https://wormhole.app`) expires hosted links after 24h and keeps optional passwords on its *Future* roadmap (`https://wormhole.app/roadmap`). | Accountless, vault-scoped access with inline preview, `Lock Vault`, and selectable 24h–360d duration. |
| **"My filenames themselves (`John_Doe_SSN.pdf`) are sensitive metadata."** | `https://www.usevaultlink.com/security` explicitly stores `label`, `note`, and `recipient_email` in **plaintext**; Send metadata encryption is `[UNVERIFIED]` in Tresorit Send FAQ. | `manifest.enc` encrypts filenames, MIME types, and folder labels locally before upload (`ADR-002`). |