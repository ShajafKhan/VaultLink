# UI/UX Design Specification: VaultLink

## 1. Aesthetic Thesis (Design Brief)
- **Domain Reference:** Swiss archival ledger meets hardware security key utility (precision, permanence, zero ornament).
- **Visual Tone:** High-contrast obsidian and royal charcoal dark surface (default) paired with a crisp cool-slate light mode, using monochrome charcoal/alabaster primary actions and distinct semantic status colors.
- **Layout Rhythm:** Asymmetric left-aligned editorial workspace with generous negative space, hairline structural dividers, and strict 4px/8px spatial rhythm instead of repetitive card grids.

---

## 2. Semantic Design Tokens (`oklch()`)
All colors are authored in `oklch()` for perceptual uniformity and WCAG AA contrast. Theme preference resolves before first paint via an inline blocking script to guarantee zero FOUC.

```css
:root[data-theme="dark"] {
  --bg-canvas: oklch(0.175 0.012 260);      /* Rich royal charcoal canvas */
  --bg-surface: oklch(0.22 0.014 260);      /* Elevated slate card surface */
  --bg-subtle: oklch(0.26 0.015 260);       /* Hover / track / footer strip fill */
  --border-hairline: oklch(0.33 0.016 260); /* Crisp 1px structural divider */

  --text-primary: oklch(0.935 0.006 255);   /* High-contrast primary copy */
  --text-secondary: oklch(0.75 0.01 258);   /* Metadata & helper copy */
  --text-muted: oklch(0.64 0.01 258);       /* Disabled / tertiary labels */

  /* Primary Action Accent (Cool Slate-Silver in Dark Mode) */
  --accent-primary: oklch(0.86 0.012 255);
  --accent-hover: oklch(0.91 0.01 255);
  --accent-active: oklch(0.80 0.014 255);
  --accent-fg: oklch(0.16 0.014 260);

  /* Semantic Status Colors */
  --status-success: oklch(0.70 0.13 158);
  --status-warning: oklch(0.78 0.13 78);
  --status-danger: oklch(0.66 0.18 25);
}

:root[data-theme="light"] {
  --bg-canvas: oklch(0.972 0.004 255);      /* Cool off-white canvas (never #FFF) */
  --bg-surface: oklch(0.992 0.002 255);     /* Elevated card surface */
  --bg-subtle: oklch(0.952 0.006 255);      /* Segmented track & footer strip fill */
  --border-hairline: oklch(0.89 0.008 255); /* Crisp cool hairline divider */

  --text-primary: oklch(0.20 0.014 260);    /* Royal charcoal ink */
  --text-secondary: oklch(0.42 0.014 258);  /* Cool slate secondary copy */
  --text-muted: oklch(0.52 0.012 258);      /* Muted cool slate labels */

  /* Primary Action Accent (Obsidian / Royal Charcoal in Light Mode) */
  --accent-primary: oklch(0.21 0.016 260);
  --accent-hover: oklch(0.27 0.018 260);
  --accent-active: oklch(0.16 0.015 260);
  --accent-fg: oklch(0.98 0.003 255);

  --status-success: oklch(0.46 0.13 158);
  --status-warning: oklch(0.52 0.15 68);
  --status-danger: oklch(0.53 0.20 25);
}
```

### Spacing & Radius System
- **Spacing Scale:** Strict 4px base (`4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`, `64px`). Tighter inside controls (`8px` to `12px`), wider between structural regions (`32px` to `64px`).
- **Corner Radius:** Single cohesive radius token (`--radius: 6px`) across buttons, inputs, dropzone, and modals.

---

## 3. Typography & Editorial Rhythm
- **Typefaces:** `IBM Plex Sans` (UI and headings, weights 400, 500, 600) paired with `IBM Plex Mono` (vault IDs, passphrases, file sizes, timestamps, weights 400, 500). Loaded with `font-display: swap` and matched fallback metrics.
- **Kerning & Leading:** `font-kerning: normal`; display headings `line-height: 1.1` with `-0.02em` tracking; body `line-height: 1.55`; uppercase micro-labels `+0.06em` tracking.
- **Line Length & Wrapping:** Constrain prose to `max-width: 64ch`. Apply `text-wrap: balance` on headings and `text-wrap: pretty` on body paragraphs.
- **Tabular Numbers:** Apply `font-variant-numeric: tabular-nums` to all file sizes, byte quotas, progress percentages, and dates.

---

## 4. Core Screens & User Flows

### Screen 1: Home (`/`) & Create Vault (`/new`)
- **Structure:** `/` is a clean editorial landing page with an asymmetric hero, quick vault lookup form, security specs ledger, FAQ, and creator provenance. `/new` hosts the focused vault creation flow separated by hairline dividers rather than boxed cards.
- **Header:** Minimal top bar with wordmark, `New Vault`, `Dashboard` / `Sign up / Log in` link, and Blur Circle theme toggle (`750ms ease-in-out`).
- **Dropzone (`/new`):** High-affordance file drop region with explicit keyboard trigger (`44x44px` minimum targets), per-file 50 MB validation, and live tabular byte counter against the 250 MB cap.
- **Passphrase Input (`/new`):** Single passphrase field (`autocomplete="new-password"`) enforcing the 8-character minimum rule, visibility toggle, one-click strong passphrase generator, and plain-language warning that lost passphrases cannot be recovered.
- **Expiration Selector (`/new`):** Required segmented control for TTL: `24 hours`, `7 days`, `30 days` (default), `90 days`, `360 days`.
- **Verification & Action (`/new`):** Cloudflare Turnstile widget + `Encrypt & Create Vault` button (locked while in flight) with live `aria-live="polite"` status updates ("Encrypting locally..." then "Uploading...").

### Screen 2: Vault Created Confirmation Modal
- Focus-trapped modal (`Escape` closes, restores focus, `overscroll-behavior: contain`).
- Displays the shareable URL in `IBM Plex Mono` with a one-click Copy button (Text Morph confirmation), crisp SVG QR code, Text Decode vault ID, expiration date, receipt/reminder downloads, and an `Open Vault` action.

### Screen 3: Vault Decryption Gate (`/v/:vaultId`)
- Focused, calm prompt displaying the vault ID in monospace (with subtle Text Decode reveal), live `DD:HH:MM:SS` expiry countdown odometer, Cloudflare Turnstile check, a single passphrase input (`autocomplete="current-password"`), and a `Decrypt Vault` button.
- Plain-language inline error distinguishing "Incorrect passphrase" (canary failure) from "Unable to load vault data" (network/corruption), without wiping the input field.
- Subtle footer link for `Report vault` (opens focus-trapped Report modal).

### Screen 4: Decrypted Vault Workspace (`/v/:vaultId` & `/v/:vaultId/logs`)
- **Top Bar:** Editable vault title, odometer storage meter and file count, live `DD:HH:MM:SS` expiry countdown odometer with exact expiry timestamp, `Add Files`, `New File` (GitHub-style single input where `/` creates nested folders), `New Folder`, `Download All`, `Logs`, `Share`, and `Lock Vault` buttons. Respects `env(safe-area-inset-*)` on mobile.
- **Tabs & Breadcrumbs:** `Files` and `Recently Deleted` (30-day soft-delete retention with immediate Undo toast, restore, and permanent purge) tabs, plus clickable folder breadcrumbs synced to `?folder=...`.
- **Filter & Sort Bar:** Search input and sort selector synced to URL query parameters (`?q=...&sort=...&view=...`).
- **File List & Mobile Gestures:** Subfolders and files render cleanly in Folder Grid or List view with `Preview`, `Download`, `Move`, `Rename`, `Replace`, and soft `Delete` (smooth collapse wipe animation). Mobile rows expose native CSS Scroll Snap swipe-to-reveal actions with a subtle edge peek indicator.
- **Conflict Banner:** If a `409 Conflict` occurs during modification, displays a non-destructive inline banner prompting the user to reload the latest file list.
- **Inline Preview Modal:** Renders decrypted images (with zoom toggle), PDFs, rendered/raw Markdown, CSV tables, code/text (with copy button), and audio/video with keyboard prev/next navigation and NN/g 300ms delayed skeletons. Closing immediately calls `URL.revokeObjectURL()`.
- **Encrypted Activity Logs (`/v/:vaultId/logs`):** Dedicated full-page view of encrypted in-manifest events (unlock, uploads, creates, moves, renames, deletes, restores, purges) with search, filters, and JSON export.

### Screen 5: Optional Dashboard (`/dashboard`) & Account Logs (`/dashboard/logs`)
- Accessible when signed in via any linked provider (Google, GitHub, Email magic link, or Passkey).
- Shows rolling odometer summary stats, vault list (mobile swipe-to-reveal + desktop table) with exact expiry date and time timestamps, condensed recent-activity preview, and `View all logs` link to `/dashboard/logs` (opaque local browser metadata only).
- Clear note: "VaultLink does not store your passphrases or filenames."

---

## 5. Motion, Ergonomics & Accessibility
- **GPU-Only Transitions:** Animate `transform`, `opacity`, and `clip-path`. Honor `@media (prefers-reduced-motion: reduce)`. Include Blur Circle theme toggle (`react-theme-switch-animation`, `750ms ease-in-out`), subtle landing-page-only cursor follower (hidden on touch devices), rolling odometer digits, Text Morph labels, Text Decode IDs, and delete-row collapse animations.
- **Smart Loading Threshold:** Suppress skeletons for loads under `300ms` (NN/g rule) and cross-fade resolved content in smoothly.
- **Touch & Keyboard:** Minimum `44x44px` hit areas, visible `:focus-visible` outline rings, skip-to-content link, and full keyboard navigation.
- **Complete States:** Geometry-matched skeleton loaders, intentional empty states with direct next action, accessible Undo toast notifications (pause on hover/focus), React Error Boundary fallback, and custom branded `404` page.
