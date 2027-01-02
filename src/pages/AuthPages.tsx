import { type FormEvent, useEffect, useState } from 'react';
import { requestEmailMagicLink } from '../api/client';
import {
  emailMagicLinkRequestSchema,
  type AuthProvider,
  type AuthUser,
} from '../shared/schemas';
import { getRouteMeta } from '../shared/seo';
import {
  AUTH_ERROR_MESSAGES,
  AuthOptionsPanel,
  useAuthProviderConfig,
} from '../components/AuthOptionsPanel';
import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { AlertTriangleIcon, FolderLockIcon, LogInIcon, ShieldCheckIcon, UserPlusIcon } from '../components/Icons';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';

function readAuthErrorFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('auth_error');
  if (!code) return null;
  params.delete('auth_error');
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
  window.history.replaceState(null, '', nextUrl);
  return AUTH_ERROR_MESSAGES[code] ?? 'Log in could not be completed. Please try again.';
}

interface AuthPageProps {
  user?: AuthUser | null;
  onAuthChange?: (user: AuthUser | null, providers?: AuthProvider[]) => void;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

function AuthModeSwitcher({
  mode,
  onNavigate,
}: {
  mode: 'login' | 'signup';
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}) {
  return (
    <nav
      aria-label="Account access mode"
      className="mx-auto inline-flex items-center gap-1 p-1 border radius-token"
      style={{
        backgroundColor: 'var(--bg-subtle)',
        borderColor: 'var(--border-hairline)',
      }}
    >
      <a
        href="/login"
        aria-current={mode === 'login' ? 'page' : undefined}
        onClick={(e) => {
          if (!shouldInterceptLink(e)) return;
          e.preventDefault();
          if (mode !== 'login') onNavigate('/login', { replace: true });
        }}
        className="btn-transition inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-[5px] text-sm font-medium whitespace-nowrap"
        style={
          mode === 'login'
            ? {
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-hairline)',
              }
            : {
                color: 'var(--text-secondary)',
                border: '1px solid transparent',
              }
        }
      >
        <LogInIcon className="w-4 h-4 shrink-0" />
        <span>Log in</span>
      </a>
      <a
        href="/signup"
        aria-current={mode === 'signup' ? 'page' : undefined}
        onClick={(e) => {
          if (!shouldInterceptLink(e)) return;
          e.preventDefault();
          if (mode !== 'signup') onNavigate('/signup', { replace: true });
        }}
        className="btn-transition inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-[5px] text-sm font-medium whitespace-nowrap"
        style={
          mode === 'signup'
            ? {
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-primary)',
                border: '1px solid var(--border-hairline)',
              }
            : {
                color: 'var(--text-secondary)',
                border: '1px solid transparent',
              }
        }
      >
        <UserPlusIcon className="w-4 h-4 shrink-0" />
        <span>Sign up</span>
      </a>
    </nav>
  );
}

export function LoginPage({ user = null, onAuthChange, onNavigate }: AuthPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'login' });
  const providers = useAuthProviderConfig();
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    const err = readAuthErrorFromUrl();
    if (err) setAuthNotice(err);
  }, []);

  function handleSignedIn(nextUser: AuthUser, linkedProviders?: AuthProvider[]) {
    onAuthChange?.(nextUser, linkedProviders);
    onNavigate('/dashboard', { replace: true });
  }

  return (
    <div className="max-w-[440px] mx-auto space-y-5 handoff-in py-2 sm:py-6">
      <div className="sr-only">
        <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
        <h1>Log in to VaultLink</h1>
      </div>

      <section
        aria-label="Log in"
        className="border rounded-[12px] overflow-hidden"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div className="px-6 sm:px-8 pt-7 pb-7 space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <AuthModeSwitcher mode="login" onNavigate={onNavigate} />
            <p className="text-sm max-w-[38ch]" style={{ color: 'var(--text-secondary)' }}>
              Access your optional dashboard to track vault links and manage expiry.
            </p>
          </div>

          {user ? (
            <div className="space-y-4 text-center">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Logged in as{' '}
                <span className="font-mono" style={{ color: 'var(--text-primary)' }}>
                  {user.email}
                </span>
                .
              </p>
              <a
                href="/dashboard"
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate('/dashboard');
                }}
                className={buttonVariants({ size: 'lg', className: 'w-full' })}
              >
                Go to Dashboard
              </a>
            </div>
          ) : (
            <AuthOptionsPanel
              mode="login"
              providers={providers}
              notice={authNotice}
              onNoticeChange={setAuthNotice}
              onSignedIn={handleSignedIn}
              onNavigate={onNavigate}
              showSecondaryLinks={false}
            />
          )}
        </div>

        {!user && (
          <div
            className="border-t px-6 py-4 text-center text-sm"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            Don&apos;t have an account yet?{' '}
            <a
              href="/signup"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/signup', { replace: true });
              }}
              className="font-medium underline underline-offset-4 hover:opacity-80"
              style={{ color: 'var(--text-primary)' }}
            >
              Sign up
            </a>
          </div>
        )}
      </section>

      <div className="space-y-3 px-1 text-center">
        {!user && (
          <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs">
            <a
              href="/forgot-password"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/forgot-password');
              }}
              className="underline underline-offset-4 min-h-[44px] inline-flex items-center hover:opacity-80"
              style={{ color: 'var(--text-secondary)' }}
            >
              Forgot password or passphrase?
            </a>
            <a
              href="/new"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/new');
              }}
              className="underline underline-offset-4 min-h-[44px] inline-flex items-center hover:opacity-80"
              style={{ color: 'var(--text-secondary)' }}
            >
              Continue without account
            </a>
          </div>
        )}
        <p className="text-xs flex items-start justify-center gap-2 text-left sm:text-center" style={{ color: 'var(--text-muted)' }}>
          <ShieldCheckIcon className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Zero-knowledge guarantee: passphrases, keys, and filenames never leave your browser, even when signed in.
          </span>
        </p>
      </div>
    </div>
  );
}

export function SignupPage({ user = null, onAuthChange, onNavigate }: AuthPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'signup' });
  const providers = useAuthProviderConfig();
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  useEffect(() => {
    const err = readAuthErrorFromUrl();
    if (err) setAuthNotice(err);
  }, []);

  function handleSignedIn(nextUser: AuthUser, linkedProviders?: AuthProvider[]) {
    onAuthChange?.(nextUser, linkedProviders);
    onNavigate('/dashboard', { replace: true });
  }

  return (
    <div className="max-w-[440px] mx-auto space-y-5 handoff-in py-2 sm:py-6">
      <div className="sr-only">
        <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
        <h1>Create your VaultLink account</h1>
      </div>

      <section
        aria-label="Sign up"
        className="border rounded-[12px] overflow-hidden"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        <div className="px-6 sm:px-8 pt-7 pb-7 space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <AuthModeSwitcher mode="signup" onNavigate={onNavigate} />
            <p className="text-sm max-w-[38ch]" style={{ color: 'var(--text-secondary)' }}>
              Accounts are optional and passwordless. Same verified email links across providers.
            </p>
          </div>

          {user ? (
            <div className="space-y-4 text-center">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                You are already signed in as{' '}
                <span className="font-mono" style={{ color: 'var(--text-primary)' }}>
                  {user.email}
                </span>
                .
              </p>
              <a
                href="/dashboard"
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate('/dashboard');
                }}
                className={buttonVariants({ size: 'lg', className: 'w-full' })}
              >
                Open Dashboard
              </a>
            </div>
          ) : (
            <AuthOptionsPanel
              mode="signup"
              providers={providers}
              notice={authNotice}
              onNoticeChange={setAuthNotice}
              onSignedIn={handleSignedIn}
              onNavigate={onNavigate}
              showSecondaryLinks={false}
            />
          )}
        </div>

        {!user && (
          <div
            className="border-t px-6 py-4 text-center text-sm"
            style={{
              backgroundColor: 'var(--bg-subtle)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-secondary)',
            }}
          >
            Already have an account?{' '}
            <a
              href="/login"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/login', { replace: true });
              }}
              className="font-medium underline underline-offset-4 hover:opacity-80"
              style={{ color: 'var(--text-primary)' }}
            >
              Log in
            </a>
          </div>
        )}
      </section>

      <div className="space-y-3 px-1">
        {!user && (
          <div className="text-center">
            <a
              href="/new"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/new');
              }}
              className="text-xs underline underline-offset-4 min-h-[44px] inline-flex items-center hover:opacity-80"
              style={{ color: 'var(--text-secondary)' }}
            >
              Continue without account
            </a>
          </div>
        )}
        <dl
          className="divide-y border-t border-b text-xs"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          <div className="py-2.5 flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-4">
            <dt className="font-medium shrink-0" style={{ color: 'var(--text-primary)' }}>
              Stored on server
            </dt>
            <dd className="sm:text-right">Verified email &amp; opaque vault metadata.</dd>
          </div>
          <div className="py-2.5 flex flex-col gap-0.5 sm:flex-row sm:justify-between sm:gap-4">
            <dt className="font-medium shrink-0" style={{ color: 'var(--text-primary)' }}>
              Never stored
            </dt>
            <dd className="sm:text-right">Passphrases, keys, files, or filenames.</dd>
          </div>
        </dl>
      </div>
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
      setError(err instanceof Error ? err.message : 'Could not send log-in link.');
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
          VaultLink keeps account log-in separate from zero-knowledge vault encryption. Choose the case that applies to you below.
        </p>
      </div>

      {/* Section 1: Account log-in (passwordless) */}
      <section
        className="space-y-4 pt-6 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <h2 className="text-base font-semibold">1. Recovering your VaultLink account</h2>
        <p className="text-sm max-w-[60ch]" style={{ color: 'var(--text-secondary)' }}>
          VaultLink accounts do not use a stored account password, so there is no password to reset. Log back in using the same verified email via Google, GitHub, a registered Passkey, or a one-time email log-in link.
        </p>

        {providers.emailAuthEnabled && (
          <form onSubmit={(e) => void handleSendLink(e)} noValidate className="space-y-3 max-w-md pt-1">
            <label htmlFor="recover-email" className="block text-sm font-medium">
              Email me a one-time log-in link
            </label>
            {sent ? (
              <p className="text-sm" role="status" style={{ color: 'var(--status-success)' }}>
                Check your inbox for a one-time log-in link (valid for 15 minutes).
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
