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
import { AlertTriangleIcon, KeyIcon } from './Icons';
import { Button, buttonVariants } from './ui/button';
import { Input } from './ui/input';
import { Skeleton } from './ui/skeleton';

export const AUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Sign-in was canceled before completion.',
  invalid_state: 'Sign-in verification expired or did not match. Please try again.',
  exchange_failed:
    'Could not complete sign-in. Make sure your provider email is verified and try again.',
  email_link_invalid: 'That sign-in link has expired or was already used. Request a new link.',
  rate_limited: 'Too many sign-in attempts. Please wait a few minutes and try again.',
};

export interface AuthOptionsState {
  googleEnabled: boolean | null;
  githubEnabled: boolean;
  emailAuthEnabled: boolean;
  passkeysEnabled: boolean;
  webAuthnSupported: boolean;
}

export function useAuthProviderConfig(): AuthOptionsState {
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);
  const [githubEnabled, setGithubEnabled] = useState(false);
  const [emailAuthEnabled, setEmailAuthEnabled] = useState(false);
  const [passkeysEnabled, setPasskeysEnabled] = useState(false);
  const [webAuthnSupported, setWebAuthnSupported] = useState(false);

  useEffect(() => {
    setWebAuthnSupported(isWebAuthnSupported());
    let active = true;
    getAppConfig()
      .then((cfg) => {
        if (!active) return;
        setGoogleEnabled(cfg.googleOAuthEnabled);
        setGithubEnabled(Boolean(cfg.githubOAuthEnabled));
        setEmailAuthEnabled(Boolean(cfg.emailAuthEnabled));
        setPasskeysEnabled(Boolean(cfg.passkeysEnabled));
      })
      .catch(() => {
        if (!active) return;
        setGoogleEnabled(false);
        setGithubEnabled(false);
        setEmailAuthEnabled(false);
        setPasskeysEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return {
    googleEnabled,
    githubEnabled,
    emailAuthEnabled,
    passkeysEnabled,
    webAuthnSupported,
  };
}

interface AuthOptionsPanelProps {
  mode: 'login' | 'signup';
  providers: AuthOptionsState;
  notice?: string | null;
  onNoticeChange?: (notice: string | null) => void;
  onSignedIn: (user: AuthUser, linkedProviders?: AuthProvider[]) => void;
  onNavigate: (path: string) => void;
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
      setError(err instanceof Error ? err.message : 'Could not send sign-in link.');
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
        setError('Passkey sign-in was canceled.');
      } else {
        setError(err instanceof Error ? err.message : 'Could not sign in with passkey.');
      }
    } finally {
      setPasskeyBusy(false);
    }
  }

  if (providers.googleEnabled === null) {
    return (
      <div className="space-y-4" aria-busy="true">
        <p role="status" className="sr-only">
          Loading sign-in options...
        </p>
        <Skeleton className="h-11 w-56 max-w-full" />
        <Skeleton className="h-11 w-48 max-w-full" />
      </div>
    );
  }

  if (!hasAnyProvider) {
    return (
      <div className="space-y-5">
        <p className="text-sm max-w-[60ch]" style={{ color: 'var(--text-secondary)' }}>
          No account sign-in providers are configured in this environment. You can create and open encrypted vaults directly without signing in.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <a
            href="/new"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/new');
            }}
            className={buttonVariants()}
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
            className={buttonVariants({ variant: 'outline' })}
          >
            Back to Overview
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {errorText && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 border radius-token text-sm"
          style={{
            borderColor: 'var(--status-danger)',
            backgroundColor: 'var(--bg-surface)',
            color: 'var(--text-primary)',
          }}
        >
          <AlertTriangleIcon className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorText}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {providers.googleEnabled && (
          <a href={getGoogleLoginUrl()} className={buttonVariants()}>
            {mode === 'signup' ? 'Sign up with Google' : 'Continue with Google'}
          </a>
        )}
        {providers.githubEnabled && (
          <a
            href={getGitHubLoginUrl()}
            className={buttonVariants({ variant: providers.googleEnabled ? 'secondary' : 'default' })}
          >
            {mode === 'signup' ? 'Sign up with GitHub' : 'Continue with GitHub'}
          </a>
        )}
        {mode === 'login' && hasPasskeyOption && (
          <Button
            type="button"
            variant="outline"
            disabled={passkeyBusy}
            onClick={() => void handlePasskeySignIn()}
          >
            <KeyIcon className="w-4 h-4" />
            {passkeyBusy ? 'Verifying...' : 'Sign in with Passkey'}
          </Button>
        )}
      </div>

      {providers.emailAuthEnabled && (
        <form
          onSubmit={(e) => void handleEmailSubmit(e)}
          noValidate
          className="space-y-3 pt-5 border-t max-w-md"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <label htmlFor={`magic-link-${mode}`} className="block text-sm font-medium">
            {mode === 'signup' ? 'Sign up with email link' : 'Sign in with email link'}
          </label>
          {emailSent ? (
            <p className="text-sm" role="status" style={{ color: 'var(--status-success)' }}>
              Check your inbox for a one-time sign-in link (valid for 15 minutes).
            </p>
          ) : (
            <div className="flex flex-wrap items-stretch gap-2">
              <Input
                id={`magic-link-${mode}`}
                type="email"
                inputMode="email"
                autoComplete="email"
                value={emailInput}
                disabled={sendingEmail}
                onChange={(e) => {
                  setEmailInput(e.target.value);
                  if (errorText) setError(null);
                }}
                placeholder="you@example.com"
                className="flex-1 min-w-[200px]"
              />
              <Button type="submit" variant="secondary" disabled={sendingEmail}>
                {sendingEmail ? 'Sending...' : 'Send Link'}
              </Button>
            </div>
          )}
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Passwordless sign-in sends a single-use link to your email so you never confuse an account password with your vault encryption passphrase.
          </p>
        </form>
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
                  onNavigate('/signup');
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
                onNavigate('/login');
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
