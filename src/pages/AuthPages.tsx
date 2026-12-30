import { type FormEvent, useState } from 'react';
import { requestEmailMagicLink } from '../api/client';
import {
  emailMagicLinkRequestSchema,
  type AuthProvider,
  type AuthUser,
} from '../shared/schemas';
import { getRouteMeta } from '../shared/seo';
import { AuthOptionsPanel, useAuthProviderConfig } from '../components/AuthOptionsPanel';
import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { AlertTriangleIcon, FolderLockIcon, ShieldCheckIcon } from '../components/Icons';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';

interface AuthPageProps {
  user?: AuthUser | null;
  onAuthChange?: (user: AuthUser | null, providers?: AuthProvider[]) => void;
  onNavigate: (path: string) => void;
}

export function LoginPage({ user = null, onAuthChange, onNavigate }: AuthPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'login' });
  const providers = useAuthProviderConfig();

  function handleSignedIn(nextUser: AuthUser, linkedProviders?: AuthProvider[]) {
    onAuthChange?.(nextUser, linkedProviders);
    onNavigate('/dashboard');
  }

  return (
    <div className="max-w-[580px] space-y-6 handoff-in">
      <div className="space-y-3">
        <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
        <h1 className="text-2xl sm:text-3xl font-semibold">Log in to VaultLink</h1>
        <p className="text-sm max-w-[58ch]" style={{ color: 'var(--text-secondary)' }}>
          Access your optional dashboard to track vault links, attach existing vaults with their passphrase, and delete expired or unwanted folders.
        </p>
      </div>

      {user ? (
        <div
          className="border radius-token p-6 space-y-4"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Signed in as <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{user.email}</span>.
          </p>
          <a
            href="/dashboard"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/dashboard');
            }}
            className={buttonVariants()}
          >
            Go to Dashboard
          </a>
        </div>
      ) : (
        <>
          <AuthOptionsPanel
            mode="login"
            providers={providers}
            onSignedIn={handleSignedIn}
            onNavigate={onNavigate}
          />
          <p className="text-xs flex items-start gap-2 pt-2" style={{ color: 'var(--text-muted)' }}>
            <ShieldCheckIcon className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              VaultLink stays zero-knowledge: passphrases, encryption keys, and plaintext filenames never leave your browser, even when signed in.
            </span>
          </p>
        </>
      )}
    </div>
  );
}

export function SignupPage({ user = null, onAuthChange, onNavigate }: AuthPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'signup' });
  const providers = useAuthProviderConfig();

  function handleSignedIn(nextUser: AuthUser, linkedProviders?: AuthProvider[]) {
    onAuthChange?.(nextUser, linkedProviders);
    onNavigate('/dashboard');
  }

  return (
    <div className="max-w-[580px] space-y-6 handoff-in">
      <div className="space-y-3">
        <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
        <h1 className="text-2xl sm:text-3xl font-semibold">Create your VaultLink account</h1>
        <p className="text-sm max-w-[58ch]" style={{ color: 'var(--text-secondary)' }}>
          Accounts are 100% optional and passwordless. Your first sign-in creates your account automatically. Signing in later with the same verified email across providers links to one account.
        </p>
      </div>

      {user ? (
        <div
          className="border radius-token p-6 space-y-4"
          style={{
            borderColor: 'var(--border-hairline)',
            backgroundColor: 'var(--bg-surface)',
          }}
        >
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            You are already signed in as{' '}
            <span className="font-mono" style={{ color: 'var(--text-primary)' }}>{user.email}</span>.
          </p>
          <a
            href="/dashboard"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/dashboard');
            }}
            className={buttonVariants()}
          >
            Open Dashboard
          </a>
        </div>
      ) : (
        <>
          <AuthOptionsPanel
            mode="signup"
            providers={providers}
            onSignedIn={handleSignedIn}
            onNavigate={onNavigate}
          />
          <dl
            className="divide-y border-t border-b text-xs"
            style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
          >
            <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4" style={{ borderColor: 'var(--border-hairline)' }}>
              <dt className="sm:col-span-4 font-medium" style={{ color: 'var(--text-primary)' }}>
                Stored on server
              </dt>
              <dd className="sm:col-span-8">
                Verified email, linked auth identity, and opaque vault metadata (ID, byte size, expiry).
              </dd>
            </div>
            <div className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-1 sm:gap-4" style={{ borderColor: 'var(--border-hairline)' }}>
              <dt className="sm:col-span-4 font-medium" style={{ color: 'var(--text-primary)' }}>
                Never stored
              </dt>
              <dd className="sm:col-span-8">
                Vault passphrases, derived encryption keys, decrypted files, filenames, and MIME types.
              </dd>
            </div>
          </dl>
        </>
      )}
    </div>
  );
}

export function ForgotPasswordPage({ onNavigate }: Pick<AuthPageProps, 'onNavigate'>) {
  const { breadcrumbs } = getRouteMeta({ page: 'forgot-password' });
  const providers = useAuthProviderConfig();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSendLink(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const parsed = emailMagicLinkRequestSchema.safeParse({ email });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await requestEmailMagicLink(parsed.data.email);
      setSent(true);
      setEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send sign-in link.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-[620px] space-y-8 handoff-in">
      <div className="space-y-3">
        <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
        <h1 className="text-2xl sm:text-3xl font-semibold">
          Forgot account access or vault passphrase?
        </h1>
        <p className="text-sm max-w-[60ch]" style={{ color: 'var(--text-secondary)' }}>
          VaultLink keeps account sign-in separate from zero-knowledge vault encryption. Choose the case that applies to you below.
        </p>
      </div>

      {/* Section 1: Account sign-in (passwordless) */}
      <section
        className="space-y-4 pt-6 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h2 className="text-base font-semibold">1. Recovering your VaultLink account</h2>
        <p className="text-sm max-w-[60ch]" style={{ color: 'var(--text-secondary)' }}>
          VaultLink accounts do not use a stored account password, so there is no password to reset. Sign back in using the same verified email via Google, GitHub, a registered Passkey, or a one-time email sign-in link.
        </p>

        {providers.emailAuthEnabled && (
          <form onSubmit={(e) => void handleSendLink(e)} noValidate className="space-y-3 max-w-md pt-1">
            <label htmlFor="recover-email" className="block text-sm font-medium">
              Email me a one-time sign-in link
            </label>
            {sent ? (
              <p className="text-sm" role="status" style={{ color: 'var(--status-success)' }}>
                Check your inbox for a one-time sign-in link (valid for 15 minutes).
              </p>
            ) : (
              <div className="flex flex-wrap items-stretch gap-2">
                <Input
                  id="recover-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={email}
                  disabled={busy}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="you@example.com"
                  className="flex-1 min-w-[200px]"
                />
                <Button type="submit" disabled={busy}>
                  {busy ? 'Sending...' : 'Send Link'}
                </Button>
              </div>
            )}
            {error && (
              <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
                {error}
              </p>
            )}
          </form>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href="/login"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/login');
            }}
            className={buttonVariants({ variant: 'outline' })}
          >
            Go to Log in
          </a>
        </div>
      </section>

      {/* Section 2: Vault passphrase (non-recoverable by design) */}
      <section
        className="space-y-4 p-5 border radius-token"
        style={{
          borderColor: 'var(--status-danger)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <h2 className="text-base font-semibold flex items-center gap-2">
          <AlertTriangleIcon className="w-4 h-4 shrink-0" />
          <span>2. Lost a vault encryption passphrase?</span>
        </h2>
        <p className="text-sm max-w-[60ch]" style={{ color: 'var(--text-secondary)' }}>
          Lost vault passphrases <strong style={{ color: 'var(--text-primary)' }}>cannot be reset or recovered</strong>. Your encryption key is derived inside your browser with PBKDF2-SHA-256 and never transmitted to VaultLink. Without the exact passphrase, encrypted files remain unreadable and permanently lost until the vault expires or is deleted.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href="/new"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/new');
            }}
            className={buttonVariants({ variant: 'secondary', size: 'sm' })}
          >
            <FolderLockIcon className="w-4 h-4" />
            <span>Create a new vault</span>
          </a>
        </div>
      </section>
    </div>
  );
}
