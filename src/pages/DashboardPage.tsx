import { useCallback, useEffect, useState } from 'react';
import {
  ApiError,
  deleteOwnedVault,
  getAppConfig,
  getDashboardVaults,
  getGoogleLoginUrl,
  logout,
} from '../api/client';
import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  AlertTriangleIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  RefreshIcon,
  TrashIcon,
} from '../components/Icons';
import { Badge } from '../components/ui/badge';
import { Button, buttonVariants } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';
import type { AuthUser, DashboardVaultSummary } from '../shared/schemas';
import { getRouteMeta } from '../shared/seo';

interface DashboardPageProps {
  user?: AuthUser | null;
  authChecked?: boolean;
  onAuthChange?: (user: AuthUser | null) => void;
  onNavigate: (path: string) => void;
}

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: 'Google sign-in was canceled before completion.',
  invalid_state: 'Sign-in verification expired or did not match. Please try again.',
  exchange_failed: 'Could not complete Google sign-in. Please try again.',
  rate_limited: 'Too many sign-in attempts. Please wait a few minutes and try again.',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function readAuthErrorFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const code = params.get('auth_error');
  if (!code) return null;
  params.delete('auth_error');
  const nextSearch = params.toString();
  const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
  window.history.replaceState(null, '', nextUrl);
  return AUTH_ERROR_MESSAGES[code] ?? 'Sign-in could not be completed. Please try again.';
}

export function DashboardPage({
  user = null,
  authChecked = false,
  onAuthChange,
  onNavigate,
}: DashboardPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'dashboard' });
  const [oauthEnabled, setOauthEnabled] = useState<boolean | null>(null);
  const [vaults, setVaults] = useState<DashboardVaultSummary[]>([]);
  const [loadingVaults, setLoadingVaults] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const urlError = readAuthErrorFromUrl();
    if (urlError) {
      setAuthNotice(urlError);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getAppConfig()
      .then((cfg) => {
        if (active) setOauthEnabled(cfg.googleOAuthEnabled);
      })
      .catch(() => {
        if (active) setOauthEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadVaults = useCallback(async () => {
    if (!user) return;
    setLoadingVaults(true);
    setError(null);
    try {
      const data = await getDashboardVaults();
      setVaults(data.vaults);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthChange?.(null);
        setVaults([]);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load your vaults.');
      }
    } finally {
      setLoadingVaults(false);
    }
  }, [user, onAuthChange]);

  useEffect(() => {
    if (user) {
      void loadVaults();
    } else {
      setVaults([]);
    }
  }, [user, loadVaults]);

  async function handleCopyLink(vaultId: string) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const link = `${origin}/v/${encodeURIComponent(vaultId)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(vaultId);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === vaultId ? null : prev));
      }, 2000);
    } catch {
      setError('Could not copy link to clipboard.');
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDeleteId) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteOwnedVault(pendingDeleteId);
      setVaults((prev) => prev.filter((v) => v.vaultId !== pendingDeleteId));
      setPendingDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete vault.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleSignOut() {
    setSigningOut(true);
    setError(null);
    try {
      await logout();
      onAuthChange?.(null);
      setVaults([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out.');
    } finally {
      setSigningOut(false);
    }
  }

  const isLoadingInitial = oauthEnabled === null || !authChecked;

  return (
    <div className={user ? 'space-y-8 handoff-in' : 'max-w-[640px] space-y-6 handoff-in'}>
      <div className="space-y-3">
        <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-2xl sm:text-3xl font-semibold">Dashboard</h1>
            {user && (
              <p className="text-sm font-mono" style={{ color: 'var(--text-secondary)' }}>
                {user.email}
              </p>
            )}
          </div>
          {user && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void loadVaults()}
                disabled={loadingVaults}
                className="min-h-[44px]"
              >
                <RefreshIcon className="w-4 h-4" />
                Refresh
              </Button>
              <a
                href="/new"
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate('/new');
                }}
                className={buttonVariants({ size: 'sm' })}
              >
                New Vault
              </a>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className="min-h-[44px]"
              >
                {signingOut ? 'Signing out...' : 'Sign out'}
              </Button>
            </div>
          )}
        </div>
      </div>

      {authNotice && (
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
          <span>{authNotice}</span>
        </div>
      )}

      {error && (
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
          <span>{error}</span>
        </div>
      )}

      {isLoadingInitial ? (
        <div className="space-y-4" aria-busy="true">
          <p role="status" className="sr-only">
            Checking account status...
          </p>
          <Skeleton className="h-5 w-72 max-w-full" />
          <Skeleton className="h-11 w-48" />
        </div>
      ) : user ? (
        <section className="space-y-4" aria-label="Your vaults">
          <p className="text-sm max-w-[68ch]" style={{ color: 'var(--text-secondary)' }}>
            Vaults created while signed in appear here with opaque metadata only. Passphrases, encryption keys, and filenames never leave your browser.
          </p>

          {loadingVaults && vaults.length === 0 ? (
            <div className="space-y-3" aria-busy="true">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : vaults.length === 0 ? (
            <div
              className="border radius-token p-8 space-y-4"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                No vaults linked to this account yet.
              </p>
              <p className="text-sm max-w-[56ch]" style={{ color: 'var(--text-secondary)' }}>
                Create a vault while signed in to keep its link, size, and expiration date listed here.
              </p>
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
            </div>
          ) : (
            <div
              className="border radius-token overflow-x-auto"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr
                    className="border-b text-xs uppercase tracking-wide"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <th scope="col" className="py-3 px-4 font-medium">
                      Vault ID
                    </th>
                    <th scope="col" className="py-3 px-4 font-medium">
                      Status
                    </th>
                    <th scope="col" className="py-3 px-4 font-medium">
                      Size
                    </th>
                    <th scope="col" className="py-3 px-4 font-medium">
                      Created
                    </th>
                    <th scope="col" className="py-3 px-4 font-medium">
                      Expires
                    </th>
                    <th scope="col" className="py-3 px-4 font-medium text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {vaults.map((vault) => (
                    <tr
                      key={vault.vaultId}
                      className="border-b last:border-b-0"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <td className="py-3 px-4 font-mono whitespace-nowrap">
                        <a
                          href={`/v/${encodeURIComponent(vault.vaultId)}`}
                          onClick={(e) => {
                            if (!shouldInterceptLink(e)) return;
                            e.preventDefault();
                            onNavigate(`/v/${encodeURIComponent(vault.vaultId)}`);
                          }}
                          className="hover:underline inline-flex items-center gap-1.5 min-h-[44px]"
                          style={{ color: 'var(--text-primary)' }}
                        >
                          <span>{vault.vaultId}</span>
                        </a>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <Badge variant={vault.manifestReady ? 'default' : 'warning'}>
                          {vault.manifestReady ? 'Ready' : 'Incomplete'}
                        </Badge>
                      </td>
                      <td
                        className="py-3 px-4 whitespace-nowrap font-mono tabular-nums"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {formatBytes(vault.totalBytes)}
                      </td>
                      <td
                        className="py-3 px-4 whitespace-nowrap tabular-nums"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {formatDate(vault.createdAt)}
                      </td>
                      <td
                        className="py-3 px-4 whitespace-nowrap tabular-nums"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {formatDate(vault.expiresAt)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleCopyLink(vault.vaultId)}
                            aria-label={`Copy link for vault ${vault.vaultId}`}
                            className="min-w-[44px] min-h-[44px]"
                          >
                            {copiedId === vault.vaultId ? (
                              <CheckIcon className="w-4 h-4" />
                            ) : (
                              <CopyIcon className="w-4 h-4" />
                            )}
                          </Button>
                          <a
                            href={`/v/${encodeURIComponent(vault.vaultId)}`}
                            onClick={(e) => {
                              if (!shouldInterceptLink(e)) return;
                              e.preventDefault();
                              onNavigate(`/v/${encodeURIComponent(vault.vaultId)}`);
                            }}
                            aria-label={`Open vault ${vault.vaultId}`}
                            className={buttonVariants({
                              variant: 'ghost',
                              size: 'sm',
                              className: 'min-w-[44px] min-h-[44px]',
                            })}
                          >
                            <ExternalLinkIcon className="w-4 h-4" />
                          </a>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setPendingDeleteId(vault.vaultId)}
                            aria-label={`Delete vault ${vault.vaultId}`}
                            className="min-w-[44px] min-h-[44px]"
                            style={{ color: 'var(--status-danger)' }}
                          >
                            <TrashIcon className="w-4 h-4" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : oauthEnabled ? (
        <div className="space-y-6">
          <p className="text-sm max-w-[64ch]" style={{ color: 'var(--text-secondary)' }}>
            Sign in with Google to keep track of vault links created during your session and delete them anytime. Your first sign-in creates your account automatically.
          </p>
          <p className="text-sm max-w-[64ch]" style={{ color: 'var(--text-secondary)' }}>
            VaultLink stays zero-knowledge: passphrases, encryption keys, and plaintext filenames are never stored on the server, even when signed in.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <a href={getGoogleLoginUrl()} className={buttonVariants()}>
              Continue with Google
            </a>
            <a
              href="/new"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/new');
              }}
              className={buttonVariants({ variant: 'outline' })}
            >
              Continue without account
            </a>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Optional account sign-in lets you keep track of vault links you created while signed in. Google OAuth is not configured in this environment, so accounts are currently disabled.
          </p>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            VaultLink does not store your passphrases or filenames. You can create and open encrypted vaults directly without signing in.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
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
      )}

      <ConfirmModal
        open={pendingDeleteId !== null}
        title="Delete vault permanently?"
        description={`Vault ${pendingDeleteId ?? ''} and all encrypted blobs will be permanently removed. This cannot be undone.`}
        confirmLabel="Delete vault"
        destructive
        busy={deleting}
        onClose={() => {
          if (!deleting) setPendingDeleteId(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
