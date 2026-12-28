# UI/UX Design Specification: VaultLink

## 1. Aesthetic Thesis (Design Brief)
- **Domain Reference:** Swiss archival ledger meets hardware security key utility (precision, permanence, zero ornament).
- **Visual Tone:** Quiet, high-contrast obsidian-slate dark surface (with a calibrated warm-paper light mode) anchored by a single restrained emerald-jade accent.
- **Layout Rhythm:** Asymmetric left-aligned editorial workspace with generous negative space, hairline structural dividers, and strict 4px/8px spatial rhythm instead of repetitive card grids.

---

## 2. Semantic Design Tokens (`oklch()`)
All colors are authored in `oklch()` for perceptual uniformity and WCAG AA contrast. Theme preference resolves before first paint via an inline blocking script to guarantee zero FOUC.

```css
:root[data-theme="dark"] {
  --bg-canvas: oklch(0.15 0.01 255);        /* Deep obsidian slate (never #000) */
  --bg-surface: oklch(0.19 0.012 255);      /* Elevated workspace surface */
  --bg-subtle: oklch(0.23 0.014 255);       /* Hover / active row fill */
  --border-hairline: oklch(0.28 0.014 255); /* 1px structural divider */

  --text-primary: oklch(0.95 0.005 255);    /* High-contrast primary copy */
  --text-secondary: oklch(0.72 0.01 255);   /* Metadata & helper copy */
  --text-muted: oklch(0.56 0.01 255);       /* Disabled / tertiary labels */

  /* Single Primary Brand Accent (Restrained Emerald-Jade) */
  --accent-primary: oklch(0.68 0.14 162);
  --accent-hover: oklch(0.73 0.14 162);
  --accent-active: oklch(0.62 0.14 162);
  --accent-fg: oklch(0.14 0.02 162);

  /* Semantic Status Colors */
  --status-success: oklch(0.68 0.14 162);
  --status-warning: oklch(0.76 0.14 78);
  --status-danger: oklch(0.63 0.19 25);
}

:root[data-theme="light"] {
  --bg-canvas: oklch(0.975 0.006 85);       /* Warm archival paper (never #FFF) */
  --bg-surface: oklch(0.99 0.003 85);
  --bg-subtle: oklch(0.945 0.008 85);
  --border-hairline: oklch(0.87 0.008 85);

  --text-primary: oklch(0.18 0.01 255);
  --text-secondary: oklch(0.42 0.012 255);
  --text-muted: oklch(0.55 0.01 255);

  --accent-primary: oklch(0.48 0.13 162);
  --accent-hover: oklch(0.43 0.13 162);
  --accent-active: oklch(0.38 0.13 162);
  --accent-fg: oklch(0.98 0.005 162);

  --status-success: oklch(0.48 0.13 162);
  --status-warning: oklch(0.62 0.15 70);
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

### Screen 1: Home / Create Vault (`/`)
- **Structure:** Clean single-column left-aligned layout (`max-width: 720px`) separated by hairline dividers rather than boxed cards. No filler sections, no eyebrow pill badges, no emojis.
- **Header:** Minimal top bar with wordmark, optional `Sign in with Google` / `Dashboard` link, and theme toggle.
- **Dropzone:** High-affordance file drop region with explicit keyboard trigger (`44x44px` minimum targets), per-file 50 MB validation, and live tabular byte counter against the 250 MB cap.
- **Passphrase Input:** Single passphrase field (`autocomplete="new-password"`) enforcing the 12-character minimum rule, visibility toggle, one-click strong passphrase generator, and plain-language warning that lost passphrases cannot be recovered.
- **Expiration Selector:** Required segmented control for TTL: `7 days`, `30 days` (default), `90 days`, `360 days`.
- **Verification & Action:** Cloudflare Turnstile widget + `Encrypt & Create Vault` button (locked while in flight) with live `aria-live="polite"` status updates ("Encrypting locally..." then "Uploading...").

### Screen 2: Vault Created Confirmation Modal
- Focus-trapped modal (`Escape` closes, restores focus, `overscroll-behavior: contain`).
- Displays the shareable URL in `IBM Plex Mono` with a one-click Copy button, a crisp SVG QR code, expiration date, and an `Open Vault` action.

### Screen 3: Vault Decryption Gate (`/v/:vaultId`)
- Focused, calm prompt displaying the vault ID in monospace, Cloudflare Turnstile check, a single passphrase input (`autocomplete="current-password"`), and a `Decrypt Vault` button.
- Plain-language inline error distinguishing "Incorrect passphrase" (canary failure) from "Unable to load vault data" (network/corruption), without wiping the input field.
- Subtle footer link for `Report vault` (opens focus-trapped Report modal).

### Screen 4: Decrypted Vault Workspace (`/v/:vaultId`)
- **Top Bar:** Editable vault title, tabular storage meter, expiration badge, `Add Files` button, `Share` button, and prominent `Lock Vault` button. Respects `env(safe-area-inset-*)` on mobile.
- **Filter & Sort Bar:** Search input and sort selector synced to URL query parameters (`?q=...&sort=...`).
- **File List:** Clean tabular rows separated by `1px solid var(--border-hairline)`. Shows decrypted filename, MIME label, tabular file size, date, and row actions (`Preview`, `Download`, `Rename`, `Replace`, `Delete`).
- **Conflict Banner:** If a `409 Conflict` occurs during modification, displays a non-destructive inline banner prompting the user to reload the latest file list.
- **Inline Preview Modal:** Renders decrypted images, PDFs, text/markdown, and audio/video with explicit `aspect-ratio` to prevent CLS. Closing immediately calls `URL.revokeObjectURL()`.

### Screen 5: Optional Dashboard (`/dashboard`)
- Accessible only when signed in via Google OAuth.
- Clean tabular list of vaults created while signed in: Vault ID (monospace), direct link, tabular encrypted size, expiration date, and `Delete Vault` action.
- Clear note: "VaultLink does not store your passphrases or filenames."

---

## 5. Motion, Ergonomics & Accessibility
- **GPU-Only Transitions:** Animate only `transform` and `opacity` (150ms to 200ms ease-out). Honor `@media (prefers-reduced-motion: reduce)`.
- **Touch & Keyboard:** Minimum `44x44px` hit areas, visible `:focus-visible` outline rings, skip-to-content link, and full keyboard navigation.
- **Complete States:** Geometry-matched skeleton loaders while fetching `manifest.enc`, intentional empty states with direct next action, React Error Boundary fallback, and custom branded `404` page.
