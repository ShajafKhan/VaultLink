import { type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  accessVault,
  ApiError,
  deleteOwnedVault,
  deletePasskey,
  getAppConfig,
  getDashboardVaults,
  getPasskeyRegistrationOptions,
  linkVaultToAccount,
  listPasskeys,
  logout,
  updateVaultAccess,
  verifyPasskeyRegistration,
} from '../api/client';
import { deriveVaultKeys } from '../crypto/engine';
import { createPasskeyCredential } from '../lib/webauthn';
import { useAuthProviderConfig } from '../components/AuthOptionsPanel';
import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  AlertTriangleIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  LinkIcon,
  RefreshIcon,
  ShieldCheckIcon,
  TrashIcon,
} from '../components/Icons';
import { Modal } from '../components/Modal';
import { TurnstileWidget } from '../components/TurnstileWidget';
import { Badge } from '../components/ui/badge';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Skeleton } from '../components/ui/skeleton';
import {
  allowedEmailSchema,
  formatAccessModeLabel,
  isNeverExpire,
  MAX_ALLOWED_EMAILS,
  VAULT_ACCESS_MODES,
  type AuthProvider,
  type AuthUser,
  type DashboardVaultSummary,
  type PasskeySummary,
  type VaultAccessMode,
} from '../shared/schemas';
import { getRouteMeta } from '../shared/seo';
import { extractVaultId } from '../shared/vaultUrl';

interface DashboardPageProps {
  user?: AuthUser | null;
  providers?: AuthProvider[];
  authChecked?: boolean;
  onAuthChange?: (user: AuthUser | null, providers?: AuthProvider[]) => void;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

const PROVIDER_LABELS: Record<AuthProvider, string> = {
  google: 'Google',
  github: 'GitHub',
  email: 'Email',
  passkey: 'Passkey',
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`;
}

function formatDate(iso: string): string {
  if (isNeverExpire(iso)) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function DashboardPage({
  user = null,
  providers = [],
  authChecked = false,
  onAuthChange,
  onNavigate,
}: DashboardPageProps) {
  const { breadcrumbs } = getRouteMeta({ page: 'dashboard' });
  const providerConfig = useAuthProviderConfig();
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);
  const [vaults, setVaults] = useState<DashboardVaultSummary[]>([]);
  const [loadingVaults, setLoadingVaults] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const [passkeys, setPasskeys] = useState<PasskeySummary[]>([]);
  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [addingPasskey, setAddingPasskey] = useState(false);

  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkVaultInput, setLinkVaultInput] = useState('');
  const [linkPassphrase, setLinkPassphrase] = useState('');
  const [showLinkPassphrase, setShowLinkPassphrase] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const [accessTarget, setAccessTarget] = useState<DashboardVaultSummary | null>(null);
  const [accessModeDraft, setAccessModeDraft] = useState<VaultAccessMode>('guest');
  const [accessEmailsDraft, setAccessEmailsDraft] = useState('');
  const [savingAccess, setSavingAccess] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getAppConfig()
      .then((cfg) => {
        if (!active) return;
        setTurnstileSiteKey(
          cfg.turnstileEnabled && cfg.turnstileSiteKey ? cfg.turnstileSiteKey : null
        );
      })
      .catch(() => {
        if (!active) return;
        setTurnstileSiteKey(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleTurnstileToken = useCallback((token: string | null) => {
    setTurnstileToken(token);
  }, []);

  const loadPasskeys = useCallback(async () => {
    if (!user) return;
    try {
      const res = await listPasskeys();
      setPasskeys(res.passkeys);
    } catch {
      setPasskeys([]);
    }
  }, [user]);

  const loadVaults = useCallback(async () => {
    if (!user) return;
    setLoadingVaults(true);
    setError(null);
    try {
      const data = await getDashboardVaults();
      setVaults(data.vaults);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthChange?.(null, []);
        setVaults([]);
        onNavigate('/login', { replace: true });
      } else {
        setError(err instanceof Error ? err.message : 'Unable to load your vaults.');
      }
    } finally {
      setLoadingVaults(false);
    }
  }, [user, onAuthChange, onNavigate]);

  useEffect(() => {
    if (authChecked && !user) {
      onNavigate('/login', { replace: true });
    }
  }, [authChecked, user, onNavigate]);

  useEffect(() => {
    if (user) {
      void loadVaults();
      void loadPasskeys();
    } else {
      setVaults([]);
      setPasskeys([]);
    }
  }, [user, loadVaults, loadPasskeys]);

  async function handleAddPasskey(e: FormEvent) {
    e.preventDefault();
    if (addingPasskey || !user) return;
    setAddingPasskey(true);
    setError(null);
    try {
      const { challengeId, options } = await getPasskeyRegistrationOptions();
      const credential = await createPasskeyCredential(options);
      const label = passkeyLabel.trim() || 'This device';
      const { passkey } = await verifyPasskeyRegistration(challengeId, credential, label);
      setPasskeys((prev) => [passkey, ...prev]);
      if (!providers.includes('passkey')) {
        onAuthChange?.(user, [...providers, 'passkey']);
      }
      setPasskeyLabel('');
      setStatusMessage(`Added passkey "${passkey.label}".`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setError('Passkey registration was canceled.');
      } else {
        setError(err instanceof Error ? err.message : 'Could not register passkey.');
      }
    } finally {
      setAddingPasskey(false);
    }
  }

  async function handleRemovePasskey(id: string) {
    if (!user) return;
    setError(null);
    try {
      await deletePasskey(id);
      const next = passkeys.filter((p) => p.id !== id);
      setPasskeys(next);
      if (next.length === 0) {
        onAuthChange?.(user, providers.filter((p) => p !== 'passkey'));
      }
      setStatusMessage('Passkey removed.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove passkey.');
    }
  }

  function openLinkModal() {
    setLinkError(null);
    setLinkVaultInput('');
    setLinkPassphrase('');
    setShowLinkPassphrase(false);
    setTurnstileToken(null);
    setLinkModalOpen(true);
  }

  const closeLinkModal = useCallback(() => {
    if (linking) return;
    setLinkModalOpen(false);
    setLinkError(null);
    setLinkPassphrase('');
  }, [linking]);

  function openAccessModal(vault: DashboardVaultSummary) {
    setAccessTarget(vault);
    setAccessModeDraft(vault.accessMode ?? 'guest');
    setAccessEmailsDraft((vault.allowedEmails ?? []).join(', '));
    setAccessError(null);
  }

  const closeAccessModal = useCallback(() => {
    if (savingAccess) return;
    setAccessTarget(null);
    setAccessError(null);
  }, [savingAccess]);

  async function handleSaveAccess(e: FormEvent) {
    e.preventDefault();
    if (!accessTarget || savingAccess) return;
    let parsedEmails: string[] = [];
    if (accessModeDraft === 'owner' && accessEmailsDraft.trim().length > 0) {
      const rawEmails = accessEmailsDraft
        .split(/[\s,;]+/)
        .map((item) => item.trim())
        .filter(Boolean);
      if (rawEmails.length > MAX_ALLOWED_EMAILS) {
        setAccessError(`You can invite up to ${MAX_ALLOWED_EMAILS} email addresses.`);
        return;
      }
      const valid: string[] = [];
      for (const candidate of rawEmails) {
        const res = allowedEmailSchema.safeParse(candidate);
        if (!res.success) {
          setAccessError(`Invalid email address: ${candidate}`);
          return;
        }
        valid.push(res.data);
      }
      parsedEmails = Array.from(new Set(valid));
    }

    setSavingAccess(true);
    setAccessError(null);
    setError(null);
    try {
      const { vault } = await updateVaultAccess(accessTarget.vaultId, {
        accessMode: accessModeDraft,
        allowedEmails: parsedEmails,
      });
      setVaults((prev) => prev.map((v) => (v.vaultId === vault.vaultId ? vault : v)));
      setAccessTarget(null);
      setStatusMessage(
        `Updated access for ${vault.vaultId} to ${formatAccessModeLabel(vault.accessMode ?? 'guest')}.`
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthChange?.(null, []);
        setAccessTarget(null);
        onNavigate('/login', { replace: true });
      } else {
        setAccessError(err instanceof Error ? err.message : 'Unable to update access settings.');
      }
    } finally {
      setSavingAccess(false);
    }
  }

  async function handleLinkVaultSubmit(e: FormEvent) {
    e.preventDefault();
    if (linking) return;
    const vaultId = extractVaultId(linkVaultInput);
    if (!vaultId) {
      setLinkError('Enter a valid vault link (e.g. /v/team-docs) or vault ID.');
      document.getElementById('link-vault-id')?.focus();
      return;
    }
    if (!linkPassphrase) {
      setLinkError('Enter the vault passphrase to prove ownership locally.');
      document.getElementById('link-vault-passphrase')?.focus();
      return;
    }
    if (turnstileSiteKey && !turnstileToken) {
      setLinkError('Complete the bot verification check before linking.');
      return;
    }

    setLinking(true);
    setLinkError(null);
    setError(null);
    try {
      const meta = await accessVault(vaultId, turnstileToken ?? undefined);
      const { editTokenHex } = await deriveVaultKeys(linkPassphrase, meta.salt);
      const { vault } = await linkVaultToAccount(meta.vaultId, editTokenHex);
      setVaults((prev) => {
        const without = prev.filter((item) => item.vaultId !== vault.vaultId);
        return [vault, ...without];
      });
      setLinkPassphrase('');
      setLinkVaultInput('');
      setLinkModalOpen(false);
      setStatusMessage(`Linked vault ${vault.vaultId} to your account.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onAuthChange?.(null, []);
        setLinkModalOpen(false);
        onNavigate('/login', { replace: true });
      } else {
        setLinkError(err instanceof Error ? err.message : 'Unable to link this vault.');
      }
    } finally {
      setLinking(false);
      if (turnstileSiteKey) {
        setTurnstileResetKey((k) => k + 1);
      }
    }
  }

  async function handleCopyLink(vaultId: string) {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const link = `${origin}/v/${encodeURIComponent(vaultId)}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(vaultId);
      setStatusMessage(`Copied link for ${vaultId}.`);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === vaultId ? null : prev));
      }, 2000);
    } catch {
      setError('Could not copy link to clipboard.');
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDeleteId) return;
    const targetId = pendingDeleteId;
    setDeleting(true);
    setError(null);
    try {
      await deleteOwnedVault(targetId);
      setVaults((prev) => prev.filter((v) => v.vaultId !== targetId));
      setPendingDeleteId(null);
      setStatusMessage(`Deleted vault ${targetId}.`);
    } catch (err) {
      setPendingDeleteId(null);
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
      onAuthChange?.(null, []);
      setVaults([]);
      setPasskeys([]);
      setStatusMessage('');
      onNavigate('/login', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign out.');
    } finally {
      setSigningOut(false);
    }
  }

  const isLoadingInitial = !authChecked;
  const visibleProviders = Array.from(
    new Set<AuthProvider>([
      ...providers,
      ...(passkeys.length > 0 ? (['passkey'] as AuthProvider[]) : []),
    ])
  );

  return (
    <div className={user ? 'space-y-8 handoff-in' : 'max-w-[640px] space-y-6 handoff-in'}>
      <div className="space-y-3">
        <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <h1 className="text-2xl sm:text-3xl font-semibold">Dashboard</h1>
            {user && (
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-mono" style={{ color: 'var(--text-secondary)' }}>
                  {user.email}
                </p>
                {visibleProviders.map((provider) => (
                  <Badge key={provider} variant="default">
                    {PROVIDER_LABELS[provider]}
                  </Badge>
                ))}
              </div>
            )}
          </div>
          {user && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={openLinkModal}
                className="min-h-[44px]"
              >
                <LinkIcon className="w-4 h-4" />
                Link existing vault
              </Button>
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

      {statusMessage && (
        <p aria-live="polite" className="text-xs" style={{ color: 'var(--status-success)' }}>
          {statusMessage}
        </p>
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
            Vaults created while signed in or linked with their passphrase appear here with opaque metadata only. Passphrases, encryption keys, and filenames never leave your browser.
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
                Create a vault while signed in, or link an existing vault using its link and passphrase to keep it listed here.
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
                <Button type="button" variant="outline" onClick={openLinkModal}>
                  <LinkIcon className="w-4 h-4" />
                  Link existing vault
                </Button>
              </div>
            </div>
          ) : (
            <>
              {/* Mobile stacked vault list: zero horizontal scrolling */}
              <ul
                className="md:hidden divide-y border radius-token"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                {vaults.map((vault) => (
                  <li key={vault.vaultId} className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href={`/v/${encodeURIComponent(vault.vaultId)}`}
                        onClick={(e) => {
                          if (!shouldInterceptLink(e)) return;
                          e.preventDefault();
                          onNavigate(`/v/${encodeURIComponent(vault.vaultId)}`);
                        }}
                        className="font-mono text-sm font-medium hover:underline truncate min-h-[44px] inline-flex items-center"
                        style={{ color: 'var(--text-primary)' }}
                      >
                        {vault.vaultId}
                      </a>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge variant="default">
                          {formatAccessModeLabel(vault.accessMode ?? 'guest')}
                        </Badge>
                        <Badge variant={vault.manifestReady ? 'accent' : 'warning'}>
                          {vault.manifestReady ? 'Ready' : 'Incomplete'}
                        </Badge>
                      </div>
                    </div>
                    <div
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono-tabular"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <span>{formatBytes(vault.totalBytes)}</span>
                      <span aria-hidden="true">·</span>
                      <span>Created {formatDate(vault.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isNeverExpire(vault.expiresAt) ? 'Never expires' : `Expires ${formatDate(vault.expiresAt)}`}
                      </span>
                    </div>
                    <div
                      className="flex items-center justify-end gap-1 pt-1 border-t"
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => openAccessModal(vault)}
                        aria-label={`Access settings for vault ${vault.vaultId}`}
                        className="min-w-[44px] min-h-[44px]"
                      >
                        <ShieldCheckIcon className="w-4 h-4" />
                      </Button>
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
                  </li>
                ))}
              </ul>

              {/* Desktop table */}
              <div
                className="hidden md:block border radius-token overflow-x-auto"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: 'var(--bg-surface)',
                }}
              >
                <table className="w-full text-sm text-left border-collapse">
                  <caption className="sr-only">Encrypted vaults linked to your account</caption>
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
                        Access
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
                          <Badge variant={vault.manifestReady ? 'accent' : 'warning'}>
                            {vault.manifestReady ? 'Ready' : 'Incomplete'}
                          </Badge>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openAccessModal(vault)}
                            className="inline-flex items-center gap-1.5 min-h-[44px] hover:underline cursor-pointer"
                            aria-label={`Change access settings for vault ${vault.vaultId}`}
                          >
                            <Badge variant="default">
                              {formatAccessModeLabel(vault.accessMode ?? 'guest')}
                            </Badge>
                          </button>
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
                              onClick={() => openAccessModal(vault)}
                              aria-label={`Access settings for vault ${vault.vaultId}`}
                              className="min-w-[44px] min-h-[44px]"
                            >
                              <ShieldCheckIcon className="w-4 h-4" />
                            </Button>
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
            </>
          )}

          {(providerConfig.passkeysEnabled && providerConfig.webAuthnSupported) ||
          passkeys.length > 0 ? (
            <div
              className="border-t pt-8 mt-8 space-y-4"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              <div className="space-y-1">
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <KeyIcon className="w-4 h-4" />
                  <span>Passkeys</span>
                </h2>
                <p className="text-xs max-w-[60ch]" style={{ color: 'var(--text-secondary)' }}>
                  Add a passkey to log in with biometrics or your device PIN without waiting for OAuth redirects. Passkeys never store your vault encryption passphrases.
                </p>
              </div>

              {passkeys.length > 0 && (
                <ul
                  className="divide-y border radius-token"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                  }}
                >
                  {passkeys.map((pk) => (
                    <li
                      key={pk.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{pk.label}</p>
                        <p
                          className="text-xs font-mono-tabular"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          Added {formatDate(pk.createdAt)}
                          {pk.lastUsedAt ? ` · Last used ${formatDate(pk.lastUsedAt)}` : ''}
                          {pk.backedUp ? ' · Synced' : ''}
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => void handleRemovePasskey(pk.id)}
                        aria-label={`Remove passkey ${pk.label}`}
                        className="min-w-[44px] min-h-[44px]"
                        style={{ color: 'var(--status-danger)' }}
                      >
                        <TrashIcon className="w-4 h-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}

              {providerConfig.passkeysEnabled && providerConfig.webAuthnSupported && (
                <form
                  onSubmit={(e) => void handleAddPasskey(e)}
                  className="flex flex-wrap items-center gap-2 max-w-md"
                >
                  <label htmlFor="new-passkey-label" className="sr-only">
                    Passkey label
                  </label>
                  <Input
                    id="new-passkey-label"
                    type="text"
                    maxLength={64}
                    value={passkeyLabel}
                    disabled={addingPasskey}
                    onChange={(e) => setPasskeyLabel(e.target.value)}
                    placeholder="Device name (e.g. Laptop)"
                    className="flex-1 min-w-[180px]"
                  />
                  <Button type="submit" variant="outline" disabled={addingPasskey}>
                    <KeyIcon className="w-4 h-4" />
                    {addingPasskey ? 'Adding...' : 'Add Passkey'}
                  </Button>
                </form>
              )}
            </div>
          ) : null}
        </section>
      ) : (
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Redirecting to log in...
          </p>
          <a
            href="/login"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/login', { replace: true });
            }}
            className={buttonVariants()}
          >
            Go to Log in
          </a>
        </div>
      )}

      <Modal
        open={linkModalOpen}
        onClose={closeLinkModal}
        title="Link existing vault"
        description="Paste a vault link or ID and enter its passphrase. Your passphrase stays in your browser to derive the edit token and prove ownership."
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleLinkVaultSubmit(e)} noValidate className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="link-vault-id" className="block text-sm font-medium">
              Vault link or ID
            </label>
            <Input
              id="link-vault-id"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={linkVaultInput}
              disabled={linking}
              onChange={(e) => {
                setLinkVaultInput(e.target.value);
                if (linkError) setLinkError(null);
              }}
              placeholder="vaultlink-app.pages.dev/v/..."
              className="font-mono-tabular text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="link-vault-passphrase" className="block text-sm font-medium">
              Passphrase
            </label>
            <div className="flex items-stretch gap-2">
              <Input
                id="link-vault-passphrase"
                type={showLinkPassphrase ? 'text' : 'password'}
                autoComplete="current-password"
                spellCheck={false}
                value={linkPassphrase}
                disabled={linking}
                onChange={(e) => {
                  setLinkPassphrase(e.target.value);
                  if (linkError) setLinkError(null);
                }}
                placeholder="Enter vault passphrase"
                className="font-mono-tabular flex-1 min-w-0"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={linking}
                onClick={() => setShowLinkPassphrase((v) => !v)}
                aria-label={showLinkPassphrase ? 'Hide passphrase' : 'Show passphrase'}
              >
                {showLinkPassphrase ? (
                  <EyeOffIcon className="w-4 h-4" />
                ) : (
                  <EyeIcon className="w-4 h-4" />
                )}
              </Button>
            </div>
          </div>

          {turnstileSiteKey && (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              onToken={handleTurnstileToken}
              resetKey={turnstileResetKey}
            />
          )}

          {linkError && (
            <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
              {linkError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={closeLinkModal} disabled={linking}>
              Cancel
            </Button>
            <Button type="submit" disabled={linking}>
              {linking ? 'Verifying...' : 'Link Vault'}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={accessTarget !== null}
        onClose={closeAccessModal}
        title="Access settings"
        description={
          accessTarget
            ? `Choose who can request encrypted files from ${accessTarget.vaultId}. The passphrase is always required to decrypt locally.`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        <form onSubmit={(e) => void handleSaveAccess(e)} noValidate className="space-y-4">
          <div className="space-y-2">
            <span className="block text-sm font-medium" id="dashboard-access-mode-label">
              Who can access
            </span>
            <div
              role="radiogroup"
              aria-labelledby="dashboard-access-mode-label"
              className="grid grid-cols-3 gap-2"
            >
              {VAULT_ACCESS_MODES.map((mode) => {
                const active = accessModeDraft === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={savingAccess}
                    onClick={() => {
                      setAccessModeDraft(mode);
                      if (accessError) setAccessError(null);
                    }}
                    className="btn-transition min-h-[44px] px-2 radius-token border text-xs font-medium whitespace-nowrap cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--accent-primary)' : 'var(--border-hairline)',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {formatAccessModeLabel(mode)}
                  </button>
                );
              })}
            </div>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {accessModeDraft === 'guest' && 'Anyone with the link and passphrase can access this vault.'}
              {accessModeDraft === 'account' && 'Viewers must sign in to a VaultLink account before entering the passphrase.'}
              {accessModeDraft === 'owner' && 'Only your account and the invited emails below can access this vault.'}
            </p>
          </div>

          {accessModeDraft === 'owner' && (
            <div className="space-y-1.5">
              <label htmlFor="dashboard-allowed-emails" className="block text-sm font-medium">
                Invited emails <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>(optional, comma-separated)</span>
              </label>
              <Input
                id="dashboard-allowed-emails"
                type="text"
                autoComplete="off"
                spellCheck={false}
                value={accessEmailsDraft}
                disabled={savingAccess}
                onChange={(e) => {
                  setAccessEmailsDraft(e.target.value);
                  if (accessError) setAccessError(null);
                }}
                placeholder="alice@example.com, bob@example.com"
                className="text-xs"
              />
            </div>
          )}

          {accessError && (
            <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
              {accessError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={closeAccessModal} disabled={savingAccess}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingAccess}>
              {savingAccess ? 'Saving...' : 'Save Access'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={pendingDeleteId !== null}
        title="Delete vault permanently?"
        description={`Vault ${pendingDeleteId ?? ''} and all encrypted blobs will be permanently removed. This cannot be undone.`}
        confirmLabel="Delete Vault"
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
