# SEO, Search Console & Backlink Strategy: VaultLink

This document tracks the non-code and manual steps required to complete VaultLink's indexing, verification, and off-page authority checklist.

## 1. Google Search Console Verification & Sitemap Submission

These steps require an authenticated Google account and cannot be automated from this repository:

1. Open Google Search Console and add a **URL prefix** property for `https://vaultlink-app.pages.dev/` (or a **Domain** property if you attach a custom domain later).
2. Choose **HTML tag** verification (copy the `<meta name="google-site-verification" content="..." />` value) or **HTML file** verification (place the downloaded file in `public/`).
3. Add the real verification tag inside `index.html` right before `<!--ssr-head-->`, rebuild, and deploy to Cloudflare Pages.
4. Confirm verification in Search Console, then open **Sitemaps** and submit:
   `https://vaultlink-app.pages.dev/sitemap.xml`
5. Use **URL Inspection** on `/`, `/new`, `/security`, `/privacy`, and `/terms` to request initial indexing. Verify `/v/example-test` is NOT indexed and `/nonexistent-path` returns HTTP `404`.

## 2. Intentional `robots.txt` + `X-Robots-Tag` Behavior

- Public pages (`/`, `/new`, `/security`, `/privacy`, `/terms`) emit both `<meta name="robots" content="index, follow" />` and `X-Robots-Tag: index, follow`, and are included in `sitemap.xml`.
- `/dashboard`, `/login`, `/signup`, and `/forgot-password` emit `noindex, follow` and are omitted from `sitemap.xml`. Optional multi-provider authentication code (Google, GitHub, email magic links, and WebAuthn passkeys) exists in the repo (`worker/migrations/0002_multi_auth.sql`); live production enablement of each provider and Turnstile depends on runtime environment secrets and is `[UNVERIFIED]` from repo files alone.
- `/404.html` emits `noindex, nofollow`, omits `<link rel="canonical">`, and serves a genuine HTTP `404` status on Cloudflare Pages.
- `/v/*` private vault URLs are disallowed in `robots.txt`, rewritten to `dist/vault.html` (HTTP `200` client-only shell), and carry `X-Robots-Tag: noindex, nofollow` plus `Referrer-Policy: no-referrer`.
  - **Nuance:** Because `/v/` is disallowed in `robots.txt`, Googlebot will not crawl those pages to read the `noindex` meta tag. Do not link publicly to live private vault URLs, and consider removing `Disallow: /v/` only if you ever need Google to actively de-index a publicly linked vault URL.

## 3. Backlink Strategy (Quality, Non-Spammy Channels)

Because VaultLink is an open-source, zero-knowledge browser cryptography utility, authority comes from technical transparency and developer/privacy trust rather than generic guest posts:

1. **Repository & Developer Profile Links (Immediate)**
   - Set `https://vaultlink-app.pages.dev/` as the Website URL on the GitHub repository (`ShajafKhan/VaultLink`) and add relevant topics (`zero-knowledge`, `web-crypto`, `aes-256-gcm`, `cloudflare-workers`, `cloudflare-pages`, `encrypted-file-sharing`).
   - Add the live URL to the GitHub profile README and link the repo in return from the site's creator section (already live).
2. **Technical Engineering Write-Ups (High Relevance)**
   - Publish concise, real architecture notes (with benchmarks and code snippets from this repo) on Dev.to, Hashnode, or a personal engineering blog covering topics developers actually link to:
     - *Deriving AES-256-GCM keys and constant-time edit tokens with PBKDF2 + HKDF in Web Crypto*
     - *Atomic manifest commits and `409 Conflict` optimistic locking on Cloudflare D1 + R2*
     - *Prerendering a Vite React SPA with genuine HTTP 404s on Cloudflare Pages*
3. **Curated Security & Privacy Communities (One-Time Launches)**
   - Submit a transparent **Show HN** post linking to the live app and GitHub source so security reviewers can audit the client-side crypto.
   - Share in relevant open-source / privacy / Cloudflare developer communities (respecting each community's self-promotion guidelines).
4. **Curated Awesome Lists & Directories**
   - Submit PRs to actively maintained GitHub lists (e.g., privacy-respecting tools, Web Crypto apps, Cloudflare Workers/Pages showcases, zero-knowledge file sharing lists) with concise, factual descriptions.
5. **What to Avoid**
   - Never buy backlinks, run automated directory blasts, or publish fabricated uptime/user metrics.

## 4. Ongoing Performance & Security Budget

- Keep `public/og-image.png` under `50 KB` and favicon assets under `5 KB` combined.
- Run `npm run lint`, `npm run worker:typecheck`, `npm test`, and `npm run build` before every deploy.
- Verify no backend secrets (`ADMIN_API_KEY`, `TURNSTILE_SECRET_KEY`, `CLOUDFLARE_API_TOKEN`) are ever exposed with a `VITE_` prefix.
- Re-check `dist/` with the security header audit in `vaultlink-cloudflare-ops` after updating `public/_headers` or `public/_redirects`.
