import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { AUTHOR_PROFILE, getRouteMeta } from '../shared/seo';

interface LegalPageProps {
  onNavigate?: (path: string) => void;
}

export function PrivacyPage({ onNavigate = () => undefined }: LegalPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'privacy' });

  return (
    <article className="max-w-[64ch] space-y-6 handoff-in">
      <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-semibold">Privacy Policy</h1>
        <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
          Last updated: January 1, 2027
        </p>
      </header>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        VaultLink encrypts files, filenames, and MIME types strictly in your browser using the native Web Crypto API (PBKDF2-SHA-256, HKDF, and AES-256-GCM). No independent third-party cryptographic audit has been completed yet, and VaultLink is not SOC 2, ISO 27001, or HIPAA certified.
      </p>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">What the server stores</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          For encrypted vaults, the server receives only opaque encrypted blobs, random vault and file identifiers, a 16-byte random salt, 12-byte initialization vectors, the SHA-256 hash of a derived edit token, byte sizes, manifest version metadata, and the chosen expiration timestamp.
        </p>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Abuse reports submitted from a vault page store the report ID, vault ID, selected reason, optional note (up to 500 characters), and timestamp in the <code className="font-mono-tabular">abuse_reports</code> table without viewing encrypted contents.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">Optional dashboard accounts</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Accounts are not required to create or open vaults. If you opt into the dashboard on a deployment with authentication enabled, VaultLink stores only what is needed for sign-in and vault ownership tracking: account records and sessions (<code className="font-mono-tabular">users</code>, <code className="font-mono-tabular">sessions</code>), linked OAuth providers (<code className="font-mono-tabular">auth_identities</code>), SHA-256 hashes of single-use email magic-link tokens (<code className="font-mono-tabular">email_login_tokens</code>), and WebAuthn passkey public keys and challenges (<code className="font-mono-tabular">webauthn_credentials</code>, <code className="font-mono-tabular">webauthn_challenges</code>). Passphrases and encryption keys are never stored on the server, even for signed-in users.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">Infrastructure and bot protection</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          VaultLink runs on Cloudflare Pages, Workers, D1, and R2. When enabled on a deployment, Cloudflare Turnstile processes browser verification checks to prevent automated abuse. Standard infrastructure logs and rate-limit buckets are used to keep the service available.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">What never leaves your browser</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Plaintext files, original filenames, file types, folder labels, and passphrases are never transmitted to the server or saved in browser storage. The only client-side <code className="font-mono-tabular">localStorage</code> entry VaultLink writes is your display theme preference (<code className="font-mono-tabular">vaultlink-theme</code>).
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">Expiration and deletion</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Vaults expire automatically after 24 hours, 7, 30, 90, or 360 days. A scheduled cleanup job runs daily at 03:00 UTC to purge expired vaults and orphaned pending blobs. Vault holders can also delete individual files or remove an entire vault immediately.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">Questions and source code</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          VaultLink is maintained openly. For privacy questions, security concerns, or bug reports, inspect the source or open an issue on{' '}
          <a
            href={AUTHOR_PROFILE.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-[var(--text-primary)]"
          >
            GitHub
          </a>
          . Please do not include live vault links, passphrases, or filenames in public issues.
        </p>
      </section>
      <nav
        aria-label="Related links"
        className="pt-4 border-t flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
      >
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

export function TermsPage({ onNavigate = () => undefined }: LegalPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'terms' });

  return (
    <article className="max-w-[64ch] space-y-6 handoff-in">
      <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
      <header className="space-y-2">
        <h1 className="text-2xl sm:text-3xl font-semibold">Terms of Service</h1>
        <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
          Last updated: January 1, 2027
        </p>
      </header>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        VaultLink is provided as a zero-knowledge encrypted folder utility. Do not upload malware, phishing material, or unlawful content.
      </p>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">No passphrase recovery and shared v1 access</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Because encryption keys are derived strictly inside your browser, lost passphrases cannot be reset or recovered. In v1, the same passphrase derives both the encryption key and the edit token, so anyone with both the link and passphrase can view, edit, and delete files in that folder.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">Storage limits and abuse reports</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Individual files are limited to 50 MB and vaults to 250 MB encrypted capacity. Anyone may report a vault link for review using the report control on each vault page. Reported vaults may be removed if they appear to violate these terms, without decrypting their contents.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">No warranty and availability</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          VaultLink is provided on an as-is basis without warranties or uptime guarantees. Keep independent backups of any files you cannot afford to lose, and review the source or report issues on{' '}
          <a
            href={AUTHOR_PROFILE.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="underline hover:text-[var(--text-primary)]"
          >
            GitHub
          </a>
          .
        </p>
      </section>
      <nav
        aria-label="Related links"
        className="pt-4 border-t flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
      >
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
