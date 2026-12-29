# VaultLink Execution Prompts

Run each prompt in a **fresh chat session** in Antigravity to prevent stale context and drift.

## 1. Crypto & Security Audit (Run First in Antigravity)
Read `AGENTS.md`, `HANDOFF.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, and `docs/DECISIONS.md`.
Inspect `src/crypto/engine.ts`, `src/shared/schemas.ts`, `src/api/client.ts`, `src/pages/VaultPage.tsx`, and `server.ts`.
Do NOT edit code yet. Audit for:
- PBKDF2-SHA-256 (600,000 iterations) + HKDF-SHA-256 separation (`edit_token` cannot decrypt)
- Fresh 12-byte random IVs per encryption, IV length checks, and `"vaultlink:ok"` canary behavior
- Constant-time `SHA-256(edit_token)` UTF-8 hex checks (ADR-004) and atomic `manifest_version` 409 optimistic locking
- Token redaction in logs, spoof-proof IP extraction, rate limiting, security headers, and `URL.revokeObjectURL` cleanup
List concrete findings ranked by severity with exact `file:line` references and wait for approval.

## 2. Plan a Vertical Slice
Read `AGENTS.md`, `docs/PRD.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`, and `TODO.md`.
We are implementing ONLY `[slice name]` from `TODO.md`.
Propose the minimal file-by-file plan (types, API/Worker routes, D1/R2 storage, UI states, and tests). Do not rewrite untouched working UI or crypto primitives. Wait for approval before editing.

## 3. Implement & Verify
Implement the approved plan with minimal, focused edits. After coding:
- Run `npm run lint` (`tsc --noEmit`), unit/integration tests, and `npm run build`.
- Fix only issues introduced by your changes.
- Report exact files modified, test results, and 3 manual checks to confirm behavior.

## 4. Two-Strike Bug Root-Cause Breaker
Stop editing. Read the error below and trace the exact code path causing it.
Explain the root cause in 3 to 5 bullets with `file:line` citations, then give 2 fix options with trade-offs. Wait for my approval before modifying code.

## 5. Pre-Deploy Security & Anti-Slop Gate
Read `AGENTS.md`, `docs/DESIGN.md`, and `docs/DEPLOY.md`.
Audit the diff and live build for:
- Hard anti-slop bans (em dashes, banned buzzwords, gradients, static pill badges, touch targets < 44x44px)
- Zero leaked secrets, zero hardcoded `localhost` URLs, and clean `.gitignore`
- Passing Vitest crypto tests, API integration tests, Playwright E2E flows, and `npm audit`
Output a pass/fail table with exact `file:line` patches for any failures.
