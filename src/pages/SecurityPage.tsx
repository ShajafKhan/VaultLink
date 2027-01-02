import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { AUTHOR_PROFILE, getRouteMeta } from '../shared/seo';

interface SecurityPageProps {
  onNavigate?: (path: string) => void;
}

const DATA_AT_REST_ROWS = [
  {
    layer: 'Cloudflare R2 (object storage)',
    stored: 'Encrypted file blobs (vaults/{vault_id}/{file_id}) and encrypted manifest.enc',
    notStored: 'Plaintext file bytes, original filenames, MIME types, folder labels, or vault notes',
  },
  {
    layer: 'D1: vaults & files',
    stored:
      'Vault ID, optional owner_user_id, 16-byte base64 salt, 12-byte manifest_iv, manifest_version, manifest_ready, SHA-256 edit_token_hash, encrypted size_bytes / total_bytes, file UUIDs, status, and expiration timestamp',
    notStored: 'Passphrases, raw edit_token values, derived AES-256-GCM keys, or plaintext names',
  },
  {
    layer: 'D1: blob_tokens & rate_limits',
    stored:
      'Short-lived single-use opaque upload/download tokens, expected sizes, pending manifest commit metadata, and IP/route rate-limit counters with reset timestamps',
    notStored: 'File contents, decryption keys, or passphrase inputs',
  },
  {
    layer: 'D1: abuse_reports',
    stored: 'Report UUID, reported vault_id, categorized reason, optional note (up to 500 chars), and timestamp',
    notStored: 'Decrypted vault contents (moderators cannot decrypt reported vaults)',
  },
  {
    layer: 'D1: users, sessions & auth_identities (0001 / 0002)',
    stored:
      'Optional account ID, email, google_sub / provider_user_id (Google, GitHub, email), session IDs (HttpOnly; Secure; SameSite=Lax cookies), and timestamps',
    notStored: 'Vault passphrases or encryption keys, even for signed-in dashboard accounts',
  },
  {
    layer: 'D1: email_login_tokens (0002)',
    stored: 'SHA-256 hash of single-use magic-link token, email, expiration timestamp, and used flag',
    notStored: 'Raw magic-link token strings or vault passphrases',
  },
  {
    layer: 'D1: webauthn_credentials & webauthn_challenges (0002)',
    stored:
      'Passkey credential ID, public key, signature counter, device type, backup flag, transports, label, last-used timestamp, and single-use challenges',
    notStored: 'Private passkey material (remains on your authenticator) or vault encryption keys',
  },
  {
    layer: 'Browser (client only)',
    stored:
      'Derived AES-256-GCM CryptoKey (extractable: false, volatile memory only) and localStorage key vaultlink-theme for dark/light mode preference',
    notStored: 'Passphrases and encryption keys are never written to localStorage, sessionStorage, cookies, or URLs',
  },
] as const;

const PROTECTS_AGAINST = [
  'Server-side or storage compromise exposing plaintext files, filenames, MIME types, folder labels, or notes',
  'Database leaks revealing user passphrases or raw edit tokens (only SHA-256 hashes of derived edit tokens are stored)',
  'Silent tampering with encrypted blobs or manifests (AES-256-GCM 128-bit authentication tag rejects modified ciphertext)',
  'Accidental or malicious concurrent manifest overwrites (optimistic locking via manifest_version returns 409 Conflict)',
  'Cross-site vault link leakage via HTTP referrers (Referrer-Policy: no-referrer) and stale preview memory (URL.revokeObjectURL on close/lock)',
  'Unbounded retention (mandatory expiration of 24 hours, 7, 30, 90, or 360 days with scheduled daily cleanup)',
] as const;

const DOES_NOT_PROTECT_AGAINST = [
  'Read vs. edit separation in v1: a single passphrase derives both the AES-256-GCM encryption key and the edit_token, so anyone with the vault link and passphrase can view, edit, and delete files',
  'Client-bundle trust: the web server delivers the JavaScript that performs encryption and decryption. Zero-knowledge holds only if you trust or verify the served client bundle',
  'Lost or forgotten passphrases: no password recovery or reset exists in v1, so lost passphrases cause permanent data loss',
  'Weak passphrases shared over insecure channels: offline brute-force resistance depends on passphrase entropy despite 600,000 PBKDF2 iterations',
  'Compromised endpoints, browser extensions, keyloggers, or shoulder surfing while a vault is unlocked',
  'Metadata correlation: the server still observes vault IDs, file counts, encrypted byte sizes, timestamps, IP addresses (for rate limiting), and optional account emails',
  'Publicly linked /v/ URLs and crawler behavior: robots.txt disallows /v/, so search engines will not crawl a vault page to read its noindex meta tag if a link is posted publicly',
  'Third-party compliance or formal audits: no independent cryptographic audit has been completed yet, and VaultLink is not SOC 2, ISO 27001, or HIPAA certified',
] as const;

export function SecurityPage({ onNavigate = () => undefined }: SecurityPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'security' });

  return (
    <article className="max-w-[72ch] space-y-8 handoff-in">
      <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />

      <header className="space-y-2 max-w-[64ch]">
        <h1 className="text-2xl sm:text-3xl font-semibold">Security Architecture</h1>
        <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
          Last updated: January 1, 2027 · Protocol v1
        </p>
        <p className="text-sm pt-1" style={{ color: 'var(--text-secondary)' }}>
          VaultLink derives encryption keys and encrypts all file contents and metadata strictly inside your browser using the native Web Crypto API. This page documents the exact cryptographic flow, what is stored on the server, and known v1 limitations.
        </p>
      </header>

      <section
        aria-labelledby="crypto-flow-heading"
        className="space-y-3 pt-6 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h2 id="crypto-flow-heading" className="text-base font-semibold">
          Cryptographic flow (v1)
        </h2>
        <p className="text-sm max-w-[64ch]" style={{ color: 'var(--text-secondary)' }}>
          All key derivation and authenticated encryption happen client-side in{' '}
          <code className="font-mono-tabular text-xs">src/crypto/engine.ts</code> via{' '}
          <code className="font-mono-tabular text-xs">crypto.subtle</code>. Plaintext files, filenames, MIME types, and passphrases never leave the browser.
        </p>

        <ol
          className="space-y-2.5 text-sm border-l pl-4 py-1 max-w-[64ch]"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          <li>
            <strong style={{ color: 'var(--text-primary)' }}>1. Salt generation:</strong>{' '}
            Each vault generates a fresh 16-byte random salt using{' '}
            <code className="font-mono-tabular text-xs">crypto.getRandomValues()</code>.
          </li>
          <li>
            <strong style={{ color: 'var(--text-primary)' }}>2. Key stretching:</strong>{' '}
            <code className="font-mono-tabular text-xs">PBKDF2-SHA-256</code> stretches the UTF-8 passphrase with that salt for{' '}
            <span className="font-mono-tabular">600,000</span> iterations to produce 256 bits of master key material.
          </li>
          <li>
            <strong style={{ color: 'var(--text-primary)' }}>3. Domain separation (HKDF-SHA-256):</strong>{' '}
            Master bits are expanded with an empty salt and two distinct info labels:
            <ul className="mt-1.5 space-y-1 pl-4 list-disc">
              <li>
                <code className="font-mono-tabular text-xs">vaultlink-enc-v1</code> derives the 256-bit{' '}
                <code className="font-mono-tabular text-xs">AES-256-GCM</code>{' '}
                <code className="font-mono-tabular text-xs">CryptoKey</code> with{' '}
                <code className="font-mono-tabular text-xs">extractable: false</code>, held in volatile memory only.
              </li>
              <li>
                <code className="font-mono-tabular text-xs">vaultlink-edit-v1</code> derives a 256-bit{' '}
                <code className="font-mono-tabular text-xs">edit_token</code> (sent as lowercase hex in{' '}
                <code className="font-mono-tabular text-xs">X-Edit-Token</code> on mutating requests). The server stores and checks only{' '}
                <code className="font-mono-tabular text-xs">SHA-256(utf8(editTokenHex))</code> using constant-time comparison.
              </li>
            </ul>
          </li>
          <li>
            <strong style={{ color: 'var(--text-primary)' }}>4. File and manifest encryption:</strong>{' '}
            Every file blob and the JSON folder manifest (<code className="font-mono-tabular text-xs">manifest.enc</code>) are encrypted independently with{' '}
            <code className="font-mono-tabular text-xs">AES-256-GCM</code> and a fresh 12-byte random IV (128-bit authentication tag).
          </li>
          <li>
            <strong style={{ color: 'var(--text-primary)' }}>5. Canary verification:</strong>{' '}
            The decrypted manifest JSON is validated with Zod and checked for{' '}
            <code className="font-mono-tabular text-xs">&quot;canary&quot;: &quot;vaultlink:ok&quot;</code> so an incorrect passphrase is distinguished from a corrupted file blob.
          </li>
        </ol>
      </section>

      <section
        aria-labelledby="data-at-rest-heading"
        className="space-y-3 pt-6 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h2 id="data-at-rest-heading" className="text-base font-semibold">
          Data at rest: server vs. client-only
        </h2>
        <p className="text-sm max-w-[64ch]" style={{ color: 'var(--text-secondary)' }}>
          Grounded directly in D1 migrations{' '}
          <code className="font-mono-tabular text-xs">0001_init.sql</code> and{' '}
          <code className="font-mono-tabular text-xs">0002_multi_auth.sql</code>, R2 storage keys, and client memory boundaries.
        </p>

        <div className="overflow-x-auto border-t border-b" style={{ borderColor: 'var(--border-hairline)' }}>
          <table className="w-full text-left border-collapse text-xs sm:text-sm min-w-[540px]">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                <th scope="col" className="py-3 pr-4 font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Storage layer
                </th>
                <th scope="col" className="py-3 pr-4 font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Stored
                </th>
                <th scope="col" className="py-3 font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Never stored here
                </th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
              {DATA_AT_REST_ROWS.map((row) => (
                <tr key={row.layer} className="align-top" style={{ borderColor: 'var(--border-hairline)' }}>
                  <th
                    scope="row"
                    className="py-3 pr-4 font-medium font-mono-tabular text-xs w-[28%]"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    {row.layer}
                  </th>
                  <td className="py-3 pr-4 text-xs sm:text-sm w-[38%]" style={{ color: 'var(--text-secondary)' }}>
                    {row.stored}
                  </td>
                  <td className="py-3 text-xs sm:text-sm w-[34%]" style={{ color: 'var(--text-secondary)' }}>
                    {row.notStored}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section
        aria-labelledby="threat-model-heading"
        className="space-y-4 pt-6 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h2 id="threat-model-heading" className="text-base font-semibold">
          Threat model matrix
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-2">
            <h3
              className="text-xs font-semibold uppercase tracking-wide"
              style={{ color: 'var(--status-success, var(--text-primary))' }}
            >
              Protects against
            </h3>
            <ul className="space-y-2 text-sm list-disc pl-4" style={{ color: 'var(--text-secondary)' }}>
              {PROTECTS_AGAINST.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="space-y-2">
            <h3
              className="text-xs font-semibold uppercase tracking-wide"
              style={{ color: 'var(--status-danger, var(--text-primary))' }}
            >
              Does not protect against
            </h3>
            <ul className="space-y-2 text-sm list-disc pl-4" style={{ color: 'var(--text-secondary)' }}>
              {DOES_NOT_PROTECT_AGAINST.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className="text-xs max-w-[64ch] pt-2" style={{ color: 'var(--text-muted)' }}>
          Audit and compliance status: VaultLink has not undergone an independent third-party cryptographic audit and holds no SOC 2, ISO 27001, or HIPAA certifications. Do not rely on it for regulated workloads without performing your own review.
        </p>
      </section>

      <section
        aria-labelledby="devtools-check-heading"
        className="space-y-3 pt-6 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h2 id="devtools-check-heading" className="text-base font-semibold">
          Verify it in DevTools
        </h2>
        <p className="text-sm max-w-[64ch]" style={{ color: 'var(--text-secondary)' }}>
          You can confirm zero-knowledge behavior directly in your browser without trusting this page:
        </p>
        <ol className="space-y-2.5 text-sm list-decimal pl-5 max-w-[64ch]" style={{ color: 'var(--text-secondary)' }}>
          <li>
            Open <code className="font-mono-tabular text-xs">/new</code>, press <code className="font-mono-tabular text-xs">F12</code>, switch to the <strong style={{ color: 'var(--text-primary)' }}>Network</strong> tab, and clear existing entries.
          </li>
          <li>
            Create a test vault with a uniquely named file (for example <code className="font-mono-tabular text-xs">canary-check.txt</code>) and a distinct passphrase (for example <code className="font-mono-tabular text-xs">audit-phrase-9142</code>).
          </li>
          <li>
            Inspect every request payload (<code className="font-mono-tabular text-xs">POST /api/vaults</code>, blob <code className="font-mono-tabular text-xs">PUT</code>s, and <code className="font-mono-tabular text-xs">PUT /api/vaults/:id/manifest</code>). Verify that the filename, file contents, MIME type, and passphrase never appear in JSON payloads, headers, or URLs. You will see only salt, 12-byte IVs, the SHA-256 <code className="font-mono-tabular text-xs">editTokenHash</code>, byte sizes, and opaque binary ciphertext.
          </li>
        </ol>
      </section>

      <section
        aria-labelledby="source-review-heading"
        className="space-y-2 pt-6 border-t max-w-[64ch]"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h2 id="source-review-heading" className="text-base font-semibold">
          Source code and vulnerability reporting
        </h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Inspect the full client and Worker implementation or report security findings privately via GitHub Security Advisories in the{' '}
          <a
            href={AUTHOR_PROFILE.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-[var(--text-primary)]"
          >
            VaultLink GitHub repository
          </a>
          . Please do not include live vault links, passphrases, or sensitive filenames in public issues.
        </p>
      </section>

      <nav
        aria-label="Related links"
        className="pt-4 border-t flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
      >
        <a
          href="/status"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/status');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          System Status
        </a>
        <a
          href="/privacy"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/privacy');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          Privacy Policy
        </a>
        <a
          href="/terms"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/terms');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          Terms of Service
        </a>
        <a
          href="/new"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/new');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          Create an encrypted vault
        </a>
        <a
          href="/"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/');
          }}
          className="underline hover:text-[var(--text-primary)] inline-flex items-center min-h-[44px] -my-2.5"
        >
          Back to overview
        </a>
      </nav>
    </article>
  );
}
