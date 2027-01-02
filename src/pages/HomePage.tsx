import { type FormEvent, useState } from 'react';
import { shouldInterceptLink } from '../components/Breadcrumb';
import { ArrowRightIcon, FolderLockIcon, LinkIcon, RefreshIcon } from '../components/Icons';
import { CipherDecryptText } from '../components/landing/CipherDecryptText';
import { InteractiveVaultPreview } from '../components/landing/InteractiveVaultPreview';
import { LiveEncryptionWorkbench } from '../components/landing/LiveEncryptionWorkbench';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { AUTHOR_PROFILE, FAQ_ITEMS } from '../shared/seo';
import { extractVaultId } from '../shared/vaultUrl';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

const HERO_HEADLINE = 'Private cloud folders locked before they leave your browser.';

const SPECS = [
  {
    label: 'Client encryption',
    value: 'AES-256-GCM (fresh 12-byte IV per file and manifest)',
  },
  {
    label: 'Key derivation',
    value: 'PBKDF2 SHA-256 (600,000 iterations) + HKDF separation',
  },
  {
    label: 'Server visibility',
    value: 'Opaque ciphertext blobs, salt, IV, byte size, and expiration only',
  },
  {
    label: 'Storage limits',
    value: '50 MB per file · 250 MB per vault',
  },
  {
    label: 'Expiration windows',
    value: '24 hours, 7, 30, 90, or 360 days',
  },
  {
    label: 'Passphrase minimum',
    value: '8 characters (never stored, never recoverable)',
  },
  {
    label: 'Access model (v1)',
    value: 'Single passphrase grants both decrypt and edit/delete rights',
  },
  {
    label: 'Audit status',
    value: 'No independent third-party audit yet; not SOC 2, ISO 27001, or HIPAA certified',
  },
] as const;

export function HomePage({ onNavigate }: HomePageProps) {
  const [vaultInput, setVaultInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [heroReplayKey, setHeroReplayKey] = useState(0);

  function handleOpenVault(e: FormEvent) {
    e.preventDefault();
    const id = extractVaultId(vaultInput);
    if (!id) {
      setLookupError('Enter a valid vault link (e.g. /v/team-docs) or vault ID (6-48 chars).');
      document.getElementById('home-vault-lookup')?.focus();
      return;
    }
    setLookupError(null);
    onNavigate(`/v/${encodeURIComponent(id)}`);
  }

  return (
    <div className="space-y-16 sm:space-y-20 handoff-in">
      {/* Editorial Hero with On-Load Cipher Decrypt */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-end pt-2 sm:pt-6">
        <div className="lg:col-span-8 space-y-6">
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08]">
            <CipherDecryptText
              text={HERO_HEADLINE}
              durationMs={1150}
              replayKey={heroReplayKey}
            />
          </h1>
          <p className="text-base sm:text-lg max-w-[58ch]" style={{ color: 'var(--text-secondary)' }}>
            VaultLink creates time-bounded, editable multi-file folders encrypted locally with AES-256-GCM. Files, filenames, and file types stay opaque to the server, with inline previews, browser-side ZIP export, and no account required.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href="/new"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/new');
              }}
              className={buttonVariants({ size: 'lg' })}
            >
              <FolderLockIcon className="w-4 h-4" />
              <span>Create Encrypted Vault</span>
              <ArrowRightIcon className="w-4 h-4" />
            </a>
            <Button
              size="lg"
              variant="outline"
              onClick={() => document.getElementById('live-demo')?.scrollIntoView({ behavior: 'smooth' })}
            >
              Try live demo
            </Button>
            <button
              type="button"
              onClick={() => setHeroReplayKey((k) => k + 1)}
              className="inline-flex items-center gap-1.5 text-xs font-mono-tabular px-2 min-h-[44px] cursor-pointer hover:text-[var(--text-primary)] btn-transition"
              style={{ color: 'var(--text-muted)' }}
              aria-label="Replay hero headline decrypt animation"
            >
              <RefreshIcon className="w-3.5 h-3.5" />
              <span>Replay</span>
            </button>
          </div>
        </div>

        {/* Open Existing Vault Quick Form */}
        <form
          onSubmit={handleOpenVault}
          noValidate
          className="lg:col-span-4 space-y-3 pt-6 lg:pt-0 lg:pl-8 border-t lg:border-t-0 lg:border-l"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <label
            htmlFor="home-vault-lookup"
            className="flex items-center gap-1.5 text-sm font-semibold"
          >
            <LinkIcon className="w-3.5 h-3.5" />
            <span>Open a vault</span>
          </label>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Paste a shared VaultLink URL or custom folder ID.
          </p>
          <div className="flex items-stretch gap-2">
            <Input
              id="home-vault-lookup"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={vaultInput}
              invalid={Boolean(lookupError)}
              onChange={(e) => {
                setVaultInput(e.target.value);
                if (lookupError) setLookupError(null);
              }}
              placeholder="vaultlink-app.pages.dev/v/..."
              className="font-mono-tabular text-xs flex-1 min-w-0"
            />
            <Button type="submit" variant="secondary" className="shrink-0">
              Open
            </Button>
          </div>
          {lookupError && (
            <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
              {lookupError}
            </p>
          )}
        </form>
      </section>

      {/* Live Web Crypto Workbench */}
      <LiveEncryptionWorkbench />

      {/* Interactive Local Sample Vault Preview */}
      <InteractiveVaultPreview onNavigate={onNavigate} />

      {/* Architecture / Security Specifications Ledger */}
      <section aria-labelledby="specs-heading" className="space-y-4">
        <h2
          id="specs-heading"
          className="text-sm font-semibold tracking-wide uppercase"
          style={{ color: 'var(--text-secondary)' }}
        >
          Security specifications
        </h2>
        <dl
          className="divide-y border-t border-b"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {SPECS.map((item) => (
            <div
              key={item.label}
              className="py-4 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-6 items-baseline"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <dt className="sm:col-span-4 text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                {item.label}
              </dt>
              <dd className="sm:col-span-8 text-sm font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Frequently Asked Questions */}
      <section aria-labelledby="faq-heading" className="space-y-4 max-w-[72ch]">
        <h2
          id="faq-heading"
          className="text-sm font-semibold tracking-wide uppercase"
          style={{ color: 'var(--text-secondary)' }}
        >
          Frequently asked questions
        </h2>
        <div
          className="divide-y border-t border-b"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {FAQ_ITEMS.map((item) => (
            <details
              key={item.question}
              name="vaultlink-faq"
              className="faq-item group"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <summary className="faq-summary flex items-center justify-between gap-4 py-4 min-h-[48px] text-sm font-medium cursor-pointer">
                <span>{item.question}</span>
              </summary>
              <p
                className="pb-4 text-sm leading-relaxed max-w-[64ch]"
                style={{ color: 'var(--text-secondary)' }}
              >
                {item.answer}
              </p>
            </details>
          ))}
        </div>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Read full technical and data handling details on{' '}
          <a
            href="/security"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/security');
            }}
            className="underline hover:text-[var(--text-primary)]"
          >
            Security Architecture
          </a>
          , the{' '}
          <a
            href="/privacy"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/privacy');
            }}
            className="underline hover:text-[var(--text-primary)]"
          >
            Privacy Policy
          </a>
          , and{' '}
          <a
            href="/terms"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/terms');
            }}
            className="underline hover:text-[var(--text-primary)]"
          >
            Terms of Service
          </a>
          .
        </p>
      </section>

      {/* Author Bio / Project Provenance */}
      <section
        aria-labelledby="author-heading"
        className="pt-8 border-t grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="lg:col-span-4 space-y-1">
          <h2
            id="author-heading"
            className="text-sm font-semibold tracking-wide uppercase"
            style={{ color: 'var(--text-secondary)' }}
          >
            About the creator
          </h2>
          <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
            {AUTHOR_PROFILE.name}
          </p>
          <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
            @{AUTHOR_PROFILE.handle}
          </p>
        </div>
        <div className="lg:col-span-8 space-y-3 max-w-[62ch]">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            VaultLink is built and maintained by {AUTHOR_PROFILE.name} as a public, zero-knowledge file sharing utility using the native Web Crypto API on Cloudflare Pages, Workers, D1, and R2. The source code is open for inspection on GitHub so you can verify how keys are derived and encrypted inside your browser.
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-0 text-xs">
            <a
              href={AUTHOR_PROFILE.githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline inline-flex items-center min-h-[44px] hover:text-[var(--text-primary)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              GitHub profile
            </a>
            <a
              href={AUTHOR_PROFILE.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline inline-flex items-center min-h-[44px] hover:text-[var(--text-primary)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              VaultLink source repository
            </a>
          </div>
        </div>
      </section>

      {/* Bottom Upload Action */}
      <section
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-8 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="space-y-1">
          <p className="text-sm font-semibold">Ready to send files?</p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Encryption runs strictly in your browser. Nothing is uploaded until you submit.
          </p>
        </div>
        <a
          href="/new"
          onClick={(e) => {
            if (!shouldInterceptLink(e)) return;
            e.preventDefault();
            onNavigate('/new');
          }}
          className={buttonVariants()}
        >
          <span>Create Encrypted Vault</span>
          <ArrowRightIcon className="w-4 h-4" />
        </a>
      </section>
    </div>
  );
}
