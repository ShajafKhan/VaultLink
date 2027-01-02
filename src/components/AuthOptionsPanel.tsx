import { type FormEvent, useEffect, useState } from 'react';
import {
  getAppConfig,
  getGitHubLoginUrl,
  getGoogleLoginUrl,
  getPasskeyLoginOptions,
  requestEmailMagicLink,
  verifyPasskeyLogin,
} from '../api/client';
import { getPasskeyAssertion, isWebAuthnSupported } from '../lib/webauthn';
import { emailMagicLinkRequestSchema, type AuthProvider, type AuthUser } from '../shared/schemas';
import { shouldInterceptLink } from './Breadcrumb';
import { AlertTriangleIcon, GitHubIcon, GoogleIcon, KeyIcon } from './Icons';
import { Button, buttonVariants } from './ui/button';
import { Input } from './ui/input';
import { Skeleton } from './ui/skeleton';

export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Log in was canceled before completion.',
  invalid_state: 'Log-in verification expired or did not match. Please try again.',
  exchange_failed:
    'Could not complete log in. Make sure your provider email is verified and try again.',
  email_link_invalid: 'That log-in link has expired or was already used. Request a new link.',
  rate_limited: 'Too many log-in attempts. Please wait a few minutes and try again.',
};

export interface AuthOptionsState {
  googleEnabled: boolean | null;
  githubEnabled: boolean;
  emailAuthEnabled: boolean;
  passkeysEnabled: boolean;
  webAuthnSupported: boolean;
  configError: boolean;
}

let cachedProviderConfig: Omit<AuthOptionsState, 'webAuthnSupported'> | null = null;

export function useAuthProviderConfig(): AuthOptionsState {
  const [state, setState] = useState<Omit<AuthOptionsState, 'webAuthnSupported'>>(
    () =>
      cachedProviderConfig ?? {
        googleEnabled: null,
        githubEnabled: false,
        emailAuthEnabled: false,
        passkeysEnabled: false,
        configError: false,
      }
  );
  const [webAuthnSupported, setWebAuthnSupported] = useState(false);

  useEffect(() => {
    setWebAuthnSupported(isWebAuthnSupported());
    if (cachedProviderConfig && !cachedProviderConfig.configError) {
      return;
    }
    let active = true;
    getAppConfig()
      .then((cfg) => {
        if (!active) return;
        const next = {
          googleEnabled: cfg.googleOAuthEnabled,
          githubEnabled: Boolean(cfg.githubOAuthEnabled),
          emailAuthEnabled: Boolean(cfg.emailAuthEnabled),
          passkeysEnabled: Boolean(cfg.passkeysEnabled),
          configError: false,
        };
        cachedProviderConfig = next;
        setState(next);
      })
      .catch(() => {
        if (!active) return;
        setState({
          googleEnabled: false,
          githubEnabled: false,
          emailAuthEnabled: false,
          passkeysEnabled: false,
          configError: true,
        });
      });
    return () => {
      active = false;
    };
  }, []);

  return {
    ...state,
    webAuthnSupported,
  };
}

interface AuthOptionsPanelProps {
  mode: 'login' | 'signup';
  providers: AuthOptionsState;
  notice?: string | null;
  onNoticeChange?: (notice: string | null) => void;
  onSignedIn: (user: AuthUser, linkedProviders?: AuthProvider[]) => void;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
  showSecondaryLinks?: boolean;
}

export function AuthOptionsPanel({
  mode,
  providers,
  notice = null,
  onNoticeChange,
  onSignedIn,
  onNavigate,
  showSecondaryLinks = true,
}: AuthOptionsPanelProps) {
  const [emailInput, setEmailInput] = useState('');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const errorText = notice ?? localError;
  const setError = (msg: string | null) => {
    setLocalError(msg);
    onNoticeChange?.(msg);
  };

  const hasPasskeyOption = providers.passkeysEnabled && providers.webAuthnSupported;
  const hasAnyProvider =
    Boolean(providers.googleEnabled) ||
    providers.githubEnabled ||
    providers.emailAuthEnabled ||
    (mode === 'login' && hasPasskeyOption);

  async function handleEmailSubmit(e: FormEvent) {
    e.preventDefault();
    if (sendingEmail) return;
    const parsed = emailMagicLinkRequestSchema.safeParse({ email: emailInput });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Enter a valid email address.');
      return;
    }
    setSendingEmail(true);
    setError(null);
    try {
      await requestEmailMagicLink(parsed.data.email);
      setEmailSent(true);
      setEmailInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send log-in link.');
    } finally {
      setSendingEmail(false);
    }
  }

  async function handlePasskeySignIn() {
    if (passkeyBusy) return;
    setPasskeyBusy(true);
    setError(null);
    try {
      const { challengeId, options } = await getPasskeyLoginOptions();
      const assertion = await getPasskeyAssertion(options);
      const res = await verifyPasskeyLogin(challengeId, assertion);
      if (res.authenticated && res.user) {
        onSignedIn(res.user, res.providers);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setError('Passkey log in was canceled.');
      } else {
        setError(err instanceof Error ? err.message : 'Could not log in with passkey.');
      }
    } finally {
      setPasskeyBusy(false);
    }
  }

  if (providers.googleEnabled === null) {
    const emailSkeleton = (
      <div className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Skeleton className="h-4 w-28" />
            {mode === 'login' && <Skeleton className="h-3.5 w-24" />}
          </div>
          <Skeleton className="h-11 w-full" />
        </div>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-3.5 w-4/5 mx-auto" />
      </div>
    );
    const dividerSkeleton = (
      <div className="flex items-center gap-3 py-1" aria-hidden="true">
        <div className="flex-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />
        <Skeleton className="h-3 w-7" />
        <div className="flex-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />
      </div>
    );
    const providerSkeleton = (
      <div className="space-y-2.5">
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    );

    return (
      <div className="space-y-5" aria-busy="true">
        <p role="status" className="sr-only">
          Loading log-in options...
        </p>
        {mode === 'login' ? (
          <>
            {emailSkeleton}
            {dividerSkeleton}
            {providerSkeleton}
          </>
        ) : (
          <>
            {providerSkeleton}
            {dividerSkeleton}
            {emailSkeleton}
          </>
        )}
      </div>
    );
  }

  if (!hasAnyProvider) {
    return (
      <div className="space-y-5">
        <p className="text-sm max-w-[60ch]" style={{ color: 'var(--text-secondary)' }}>
          {providers.configError
            ? 'Unable to reach the VaultLink API to load log-in options. If you are on a preview URL, open the production app or create a vault directly.'
            : 'No account log-in providers are configured in this environment. You can create and open encrypted vaults directly without logging in.'}
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href="/new"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/new');
            }}
            className={buttonVariants({ className: 'w-full sm:w-auto' })}
          >
            Create a Vault
          </a>
          <a
            href="/"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/');
            }}
            className={buttonVariants({ variant: 'outline', className: 'w-full sm:w-auto' })}
          >
            Back to Overview
          </a>
        </div>
      </div>
    );
  }

  const hasOAuthOrPasskey =
    Boolean(providers.googleEnabled) ||
    providers.githubEnabled ||
    (mode === 'login' && hasPasskeyOption);

  const showDivider = providers.emailAuthEnabled && hasOAuthOrPasskey;

  const providerButtons = hasOAuthOrPasskey ? (
    <div className="space-y-2.5">
      {providers.googleEnabled && (
        <a
          href={getGoogleLoginUrl()}
          className={buttonVariants({
            variant: providers.emailAuthEnabled ? 'outline' : 'default',
            className: 'w-full font-medium',
          })}
        >
          <GoogleIcon className="w-4 h-4 shrink-0" />
          <span>Continue with Google</span>
        </a>
      )}
      {providers.githubEnabled && (
        <a
          href={getGitHubLoginUrl()}
          className={buttonVariants({
            variant: !providers.emailAuthEnabled && !providers.googleEnabled ? 'default' : 'outline',
            className: 'w-full font-medium',
          })}
        >
          <GitHubIcon className="w-4 h-4 shrink-0" />
          <span>Continue with GitHub</span>
        </a>
      )}
      {mode === 'login' && hasPasskeyOption && (
        <Button
          type="button"
          variant={
            !providers.emailAuthEnabled && !providers.googleEnabled && !providers.githubEnabled
              ? 'default'
              : 'outline'
          }
          className="w-full font-medium"
          disabled={passkeyBusy}
          onClick={() => void handlePasskeySignIn()}
        >
          <KeyIcon className="w-4 h-4 shrink-0" />
          <span>{passkeyBusy ? 'Verifying...' : 'Continue with Passkey'}</span>
        </Button>
      )}
    </div>
  ) : null;

  const emailSection = providers.emailAuthEnabled ? (
    <form onSubmit={(e) => void handleEmailSubmit(e)} noValidate className="space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={`magic-link-${mode}`} className="text-sm font-medium">
            Email address
          </label>
          {mode === 'login' && (
            <a
              href="/forgot-password"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/forgot-password');
              }}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--text-primary)' }}
            >
              Lost passphrase?
            </a>
          )}
        </div>
        <Input
          id={`magic-link-${mode}`}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={emailInput}
          disabled={sendingEmail || emailSent}
          onChange={(e) => {
            setEmailInput(e.target.value);
            if (errorText) setError(null);
          }}
          placeholder="Enter your email address"
        />
      </div>

      {emailSent ? (
        <p className="text-sm text-center py-1" role="status" style={{ color: 'var(--status-success)' }}>
          Check your inbox for a one-time log-in link (valid for 15 minutes).
        </p>
      ) : (
        <Button type="submit" size="lg" className="w-full" disabled={sendingEmail}>
          {sendingEmail
            ? 'Sending link...'
            : mode === 'signup'
              ? 'Create an account'
              : 'Send log-in link'}
        </Button>
      )}

      <p className="text-xs text-center" style={{ color: 'var(--text-muted)' }}>
        Passwordless log-in sends a one-time link to your email so your account stays separate from vault passphrases.
      </p>
    </form>
  ) : null;

  const orDivider = showDivider ? (
    <div className="relative flex items-center py-1" aria-hidden="true">
      <div className="flex-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />
      <span
        className="px-3 text-[11px] font-medium uppercase tracking-[0.06em]"
        style={{ color: 'var(--text-muted)' }}
      >
        OR
      </span>
      <div className="flex-1 border-t" style={{ borderColor: 'var(--border-hairline)' }} />
    </div>
  ) : null;

  return (
    <div className="space-y-5">
      {errorText && (
        <div
          role="alert"
          className="flex items-start gap-3 p-3.5 border radius-token text-sm"
          style={{
            borderColor: 'var(--status-danger)',
            backgroundColor: 'var(--bg-subtle)',
            color: 'var(--text-primary)',
          }}
        >
          <AlertTriangleIcon className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorText}</span>
        </div>
      )}

      {mode === 'login' ? (
        <>
          {emailSection}
          {orDivider}
          {providerButtons}
        </>
      ) : (
        <>
          {providerButtons}
          {orDivider}
          {emailSection}
        </>
      )}

      {showSecondaryLinks && (
        <div
          className="flex flex-wrap items-center gap-x-5 gap-y-1 pt-4 border-t text-xs"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
        >
          {mode === 'login' ? (
            <>
              <a
                href="/signup"
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate('/signup', { replace: true });
                }}
                className="underline min-h-[44px] inline-flex items-center hover:text-[var(--text-primary)]"
              >
                Create an account
              </a>
              <a
                href="/forgot-password"
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate('/forgot-password');
                }}
                className="underline min-h-[44px] inline-flex items-center hover:text-[var(--text-primary)]"
              >
                Forgot password or passphrase?
              </a>
            </>
          ) : (
            <a
              href="/login"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/login', { replace: true });
              }}
              className="underline min-h-[44px] inline-flex items-center hover:text-[var(--text-primary)]"
            >
              Already have an account? Log in
            </a>
          )}
          <a
            href="/new"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/new');
            }}
            className="underline min-h-[44px] inline-flex items-center hover:text-[var(--text-primary)]"
          >
            Continue without account
          </a>
        </div>
      )}
    </div>
  );
}
