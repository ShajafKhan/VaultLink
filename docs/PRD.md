# Product Requirements Document (PRD): VaultLink

## 1. Executive Summary
**VaultLink** is a free, zero-knowledge, password-encrypted cloud folder web application built exclusively on Cloudflare. Users can upload personal documents and media without logging in, protect the folder with a single passphrase, and receive a shareable link. From any device and browser, without signing in, they can open the link, enter their passphrase, and view, manage, or download their files. An optional passwordless/third-party login (Google, GitHub, email magic links, and WebAuthn passkeys when enabled on the deployment) provides a personal dashboard to keep track of created vault links.

---

## 2. Problem Statement
Conventional cloud storage providers require account logins on every device, creating security risks on shared or borrowed computers and friction for quick cross-device access. Anonymous file-sharing tools are typically short-lived or lack client-side encryption. Users need a **free, zero-knowledge cloud folder** that works without login on any device, while optionally offering a lightweight dashboard for managing their vault links.

---

## 3. Target Audience
- Individuals who need fast access to personal documents (IDs, travel tickets, resumes, notes, photos) across devices without signing into personal cloud accounts on untrusted devices.
- Privacy-focused users who want client-side encryption directly in the browser without installing native apps.

---

## 4. Core Features (MVP v1.0)

### 4.1 Vault Creation & Upload (No Login Required)
- Users land on `/` and drag-and-drop or select files (PDFs, images, plain text/markdown, audio/video).
- **Single Passphrase:** Users set one Vault Passphrase for the combined upload/folder, enforced by a **minimum password rule** (at least **8 characters**, per `MIN_PASSPHRASE_LENGTH` in `src/shared/schemas.ts`) with a real-time strength indicator and built-in passphrase generator.
- **Mandatory Expiration (TTL):** Users choose a retention period during upload: **24 hours (1 day), 7, 30, 90, or 360 days** (default 30 days, per `ALLOWED_TTL_DAYS` in `src/shared/schemas.ts`).
- **Bot Verification:** Cloudflare Turnstile verification is enforced when enabled on the deployment (`turnstileEnabled`). Live production Turnstile key configuration is `[UNVERIFIED]` from repo files alone.
- **Encrypted Metadata:** Files, original filenames, and MIME types are encrypted client-side inside `manifest.enc` before leaving the browser so the server never sees sensitive filenames.
- Upon completion, the user receives a unique URL (for example, `https://vaultlink-app.pages.dev/v/8f92kLmP`) and a scannable SVG QR code.

### 4.2 Vault Access & Decryption (No Login Required)
- Opening `/v/:vaultId` on any device displays a focused decryption gate prompting for the Vault Passphrase (protected by Cloudflare Turnstile when enabled on the deployment before issuing presigned download URLs).
- The client decrypts a verification canary (`"vaultlink:ok"`) and the folder manifest in memory:
  - If canary decryption fails, the UI displays a clear "Incorrect passphrase" message.
  - If the canary succeeds but a file fails to decrypt, the UI reports a corrupted file or network error instead of blaming the password.

### 4.3 In-Browser Viewing, Downloading & File Management
- **View:** Inline preview for Images (`png`, `jpg`, `webp`, `gif`), PDFs, Plain Text/Markdown, and Audio/Video.
- **Download:** Single-file download or "Download All as ZIP" (decrypted and archived client-side).
- **Manage (v1 Scope):** Add new files, rename files, replace existing files, delete individual files, or permanently delete the vault. Authorized via the derived `edit_token` and guarded by optimistic locking (`409 Conflict` handling if the vault was updated from another device).
- **URL State Persistence:** Sync active sort order, file-type filter, and search query to URL query parameters.

### 4.4 Optional Login & Dashboard
- Signing in is **100% optional** and supports Google, GitHub, email magic links, and WebAuthn passkeys when enabled on the deployment (`worker/migrations/0002_multi_auth.sql`). Which providers are actively enabled in live production depends on runtime secrets/env vars and is `[UNVERIFIED]` from repo files alone.
- Signed-in users can access `/dashboard` to view a list of vaults they created while logged in (showing vault ID, link, expiration date, and total encrypted size) and delete expired or unwanted vaults.
- **Zero-Knowledge Preserved:** Even when logged in, VaultLink never stores passphrases, encryption keys, or plaintext filenames.

### 4.5 Limits, Abuse Controls & Hygiene
- **Per-file size limit:** Hard cap of **50 MB** per file (prevents mobile browser RAM crashes).
- **Per-vault storage limit:** **250 MB** on the free tier.
- **Abuse & Takedown:** Unauthenticated **Report Vault** action on every vault page, paired with an Admin Kill-Switch API route to purge abusive vaults immediately.
- **Orphan & Expiry Cleanup:** Daily scheduled job deletes expired vaults and orphaned R2 blobs.
- **Lock Action:** Prominent `Lock Vault` button immediately clears the in-memory `CryptoKey` and revokes all decrypted Blob URLs.
- **Complete State Coverage:** Intentional empty states, geometry-matched skeleton loaders, React Error Boundaries, custom branded `404` page, `/security` architecture page, and Privacy Policy / Terms of Service pages.

---

## 5. Out of Scope for v1.0 (Explicitly Cut)
- Split View/Edit passwords (v1 uses a single passphrase per vault).
- Changing a vault's passphrase after creation.
- In-browser editing of PDFs, images, or office documents.
- Chunked streaming encryption for multi-gigabyte video files.
- Multi-cloud/Supabase backend abstraction (strictly Cloudflare).

---

## 6. Verification Criteria
- **Zero-Knowledge Compliance:** 0 bytes of plaintext file content, plaintext filenames, MIME types, or passphrases transmitted over the network.
- **Accessibility:** Full WCAG AA compliance, keyboard operability, and minimum `44x44px` touch targets on mobile viewports.
- **Cross-Device Compatibility:** Verified on modern Chrome, Safari, Firefox, and iOS/Android mobile browsers.
