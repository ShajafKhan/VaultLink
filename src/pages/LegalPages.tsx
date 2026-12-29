import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { getRouteMeta } from '../shared/seo';

interface LegalPageProps {
  onNavigate?: (path: string) => void;
}

export function PrivacyPage({ onNavigate = () => undefined }: LegalPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'privacy' });

  return (
    <article className="max-w-[64ch] space-y-6 handoff-in">
      <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
      <h1 className="text-2xl sm:text-3xl font-semibold">Privacy Policy</h1>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        VaultLink encrypts files, filenames, and MIME types strictly in your browser using the native Web Crypto API (PBKDF2-SHA-256, HKDF, and AES-256-GCM).
      </p>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">What the server stores</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          The server only receives opaque encrypted blobs, random vault and file identifiers, a 16-byte random salt, 12-byte initialization vectors, the SHA-256 hash of a derived edit token, byte sizes, and the chosen expiration timestamp.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">What never leaves your browser</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Plaintext files, original filenames, file types, folder labels, and passphrases are never transmitted to the server or saved in browser storage.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">Expiration and deletion</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Vaults expire automatically after 24 hours, 7, 30, 90, or 360 days. Vault holders can also delete individual files or remove an entire vault immediately.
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
      <h1 className="text-2xl sm:text-3xl font-semibold">Terms of Service</h1>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        VaultLink is provided as a zero-knowledge encrypted folder utility. Do not upload malware, phishing material, or unlawful content.
      </p>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">No passphrase recovery</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Because encryption keys are derived strictly inside your browser, lost passphrases cannot be reset or recovered. Keep a copy of both the link and passphrase for any files you need to retain.
        </p>
      </section>
      <section className="space-y-2 pt-4 border-t" style={{ borderColor: 'var(--border-hairline)' }}>
        <h2 className="text-base font-semibold">Storage limits and abuse reports</h2>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Individual files are limited to 50 MB and vaults to 250 MB. Anyone may report a vault link for review using the report control on each vault page.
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
