# Architectural Decisions (VaultLink)

Append-only log of architecture and security decisions. Do not reverse prior ADRs without recording a new superseding ADR.

## ADR-001: Keep AI Studio Frontend & Crypto Prototype (2026-12-29)
- **Context:** Importing the spec-only repo into Google AI Studio Build mode generated a complete React 19 + Vite 6 + Tailwind v4 + Web Crypto prototype (`src/crypto/engine.ts`, `src/shared/schemas.ts`, `src/api/client.ts`, `src/pages/*`, `src/components/*`) backed by an ephemeral Express server (`server.ts`).
- **Decision:** Keep the frontend, shared Zod schemas, API client, and Web Crypto engine instead of restarting from scratch. Apply targeted audit fixes rather than rewriting working modules.
- **Consequences:** Future agents must preserve existing `oklch()` design tokens, `IBM Plex` typography, accessible focus-trapped modals, and crypto primitives unless an audit identifies a specific defect.

## ADR-002: Zero-Knowledge Key Separation (2026-12-29)
- **Context:** The server must authorize vault edits and deletions without ever learning the user passphrase or file decryption key.
- **Decision:** Derive a non-extractable AES-256-GCM key (`vaultlink-enc-v1`) and a separate 256-bit `edit_token` (`vaultlink-edit-v1`) from PBKDF2-SHA-256 (`600,000` iterations, 16-byte random salt) + HKDF-SHA-256 domain separation. Store only `SHA-256(edit_token)` server-side and verify via constant-time comparison.
- **Consequences:** Plaintext passphrases, derived encryption keys, filenames, MIME types, and file contents must never leave the browser. Password recovery is impossible by design.

## ADR-003: Backend Persistence Target Locked to Cloudflare Workers + D1 + R2 (2026-12-29)
- **Context:** The AI Studio prototype uses an in-memory Express server (`server.ts`) where all vaults and encrypted blobs reset on restart. `docs/ARCHITECTURE.md` specifies a zero-egress Cloudflare stack.
- **Decision:** Port the API contract from `server.ts` to a Cloudflare Worker backed by Cloudflare D1 (vault/file/report metadata with versioned SQL migrations), Cloudflare R2 (encrypted blobs), and a daily Cloudflare Cron Trigger for TTL and orphan cleanup. Host the Vite frontend on Cloudflare Pages.
- **Consequences:** Swap only the server/storage layer; keep `src/crypto/engine.ts`, `src/shared/schemas.ts`, and `src/api/client.ts` contracts compatible. Retain `server.ts` only until Worker parity tests pass, then remove Express dependencies.

## ADR-004: `edit_token` UTF-8 Hex Hashing & Atomic Manifest Commit Protocol (2026-12-29)
- **Context:** Early prototype testing hit `403` errors when client hashed raw 32-byte token buffers while server hashed the UTF-8 hex string, and faced quota/version drift when manifest updates committed before blob upload completed.
- **Decision:**
  1. Both client (`editTokenHashHex`) and server (`verifyEditToken`) hash the **UTF-8 bytes of the lowercase 64-char hex string** with `SHA-256` and compare in constant time.
  2. Manifest version bumps, file status commits (`pending` -> `committed`), and file deletions occur atomically only after validating `expectedVersion` (`409 Conflict`) and projected `250 MB` quota non-destructively.
- **Consequences:** When porting `server.ts` to Cloudflare Workers + D1, preserve both conventions verbatim and cover them with automated integration tests.
