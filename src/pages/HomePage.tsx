import { type FormEvent, useState } from 'react';
import { ArrowRightIcon, FolderLockIcon, LinkIcon } from '../components/Icons';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { VAULT_ID_REGEX } from '../shared/schemas';

interface HomePageProps {
  onNavigate: (path: string) => void;
}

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
] as const;

function extractVaultId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (VAULT_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  try {
    const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
    const url = new URL(candidate);
    const match = url.pathname.match(/^\/v\/([^/?#]+)/);
    if (match) {
      const decoded = decodeURIComponent(match[1]);
      if (VAULT_ID_REGEX.test(decoded)) {
        return decoded;
      }
    }
  } catch {
    // fall through
  }

  const pathMatch = trimmed.match(/^\/v\/([^/?#]+)/);
  if (pathMatch) {
    try {
      const decoded = decodeURIComponent(pathMatch[1]);
      if (VAULT_ID_REGEX.test(decoded)) {
        return decoded;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const [vaultInput, setVaultInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);

  function handleOpenVault(e: FormEvent) {
    e.preventDefault();
    const id = extractVaultId(vaultInput);
    if (!id) {
      setLookupError('Enter a valid vault link (e.g. /v/team-docs) or vault ID.');
      document.getElementById('home-vault-lookup')?.focus();
      return;
    }
    setLookupError(null);
    onNavigate(`/v/${encodeURIComponent(id)}`);
  }

  return (
    <div className="space-y-16 sm:space-y-20 handoff-in">
      {/* Editorial Hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-end pt-2 sm:pt-6">
        <div className="lg:col-span-8 space-y-6">
          <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight leading-[1.08]">
            Private cloud folders locked before they leave your browser.
          </h1>
          <p className="text-base sm:text-lg max-w-[58ch]" style={{ color: 'var(--text-secondary)' }}>
            VaultLink encrypts files, filenames, and file types locally with AES-256-GCM. Share one link and one passphrase to open them from any modern browser without an account.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button size="lg" onClick={() => onNavigate('/new')}>
              <FolderLockIcon className="w-4 h-4" />
              <span>Create Encrypted Vault</span>
              <ArrowRightIcon className="w-4 h-4" />
            </Button>
            <Button
              size="lg"
              variant="outline"
              onClick={() => document.getElementById('home-vault-lookup')?.focus()}
            >
              Open Existing Vault
            </Button>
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

      {/* Architecture / Security Specifications Ledger */}
      <section className="space-y-4">
        <h2 className="text-sm font-semibold tracking-wide uppercase" style={{ color: 'var(--text-secondary)' }}>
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

      {/* Bottom Upload Action */}
      <section
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2"
      >
        <div className="space-y-1">
          <p className="text-sm font-semibold">Ready to send files?</p>
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            Encryption runs strictly in your browser. Nothing is uploaded until you submit.
          </p>
        </div>
        <Button onClick={() => onNavigate('/new')}>
          <span>Go to Upload (/new)</span>
          <ArrowRightIcon className="w-4 h-4" />
        </Button>
      </section>
    </div>
  );
}
