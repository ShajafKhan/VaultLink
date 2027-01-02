import { type ChangeEvent, type DragEvent, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  accessVault,
  ApiError,
  commitManifest,
  deleteVault,
  downloadEncryptedBlob,
  getAppConfig,
  getFileDownloadUrl,
  presignFileUpload,
  uploadEncryptedBlob,
} from '../api/client';
import {
  CorruptedDataError,
  decryptBytes,
  decryptManifest,
  deriveVaultKeys,
  encryptBytes,
  encryptManifest,
  formatBytes,
  formatDate,
  getPreviewKind,
  getSafePreviewMime,
  getShortMimeLabel,
  InvalidPassphraseError,
  sanitizeFilename,
  sanitizeMimeType,
} from '../crypto/engine';
import {
  CANARY_VALUE,
  GCM_TAG_OVERHEAD_BYTES,
  isNeverExpire,
  MAX_FILE_BYTES,
  MAX_NOTE_CHARS,
  MAX_VAULT_BYTES,
  type AccessVaultResponse,
  type ManifestFileEntry,
  type VaultManifest,
} from '../shared/schemas';
import { ConfirmModal } from '../components/ConfirmModal';
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FilePlusIcon,
  FileTextIcon,
  FileTypeIcon,
  FlagIcon,
  FolderIcon,
  FolderInputIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  HistoryIcon,
  LayoutGridIcon,
  ListIcon,
  LockIcon,
  PencilIcon,
  RefreshIcon,
  RotateCcwIcon,
  SearchIcon,
  ShareIcon,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
} from '../components/Icons';
import { MoveFileModal } from '../components/MoveFileModal';
import { NewFileModal } from '../components/NewFileModal';
import { type ActivePreview, PreviewModal } from '../components/PreviewModal';
import { ReportModal } from '../components/ReportModal';
import { TurnstileWidget } from '../components/TurnstileWidget';
import { shouldInterceptLink } from '../components/Breadcrumb';
import { VaultCreatedModal } from '../components/VaultCreatedModal';
import { VaultLogsView } from '../components/VaultLogsView';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { ProgressButton } from '../components/ui/progress-button';
import { Skeleton } from '../components/ui/skeleton';
import { useDelayedLoading } from '../components/ui/smart-skeleton';
import { type SwipeActionItem, SwipeActionRow } from '../components/ui/swipe-action-row';
import { OdometerValue, TextDecode, TextMorph } from '../components/ui/text-motion';
import { type ToastMessage, ToastViewport } from '../components/ui/toast';
import { logAccountEvent } from '../lib/activityLog';
import {
  addExplicitFolder,
  appendVaultActivity,
  collectAllFolders,
  formatCountdownParts,
  formatExactDateTime,
  getFolderBreadcrumbs,
  getFullFilePath,
  getTrashRemainingLabel,
  isExpiredFromTrash,
  listDirectChildren,
  normalizeFolderPath,
} from '../lib/vaultFs';
import {
  classifyFileCategory,
  type FileCategory,
} from '../lib/zip';

interface VaultPageProps {
  vaultId: string;
  initialSubView?: 'files' | 'logs';
  onNavigate: (path: string) => void;
}

type SortKey = 'name' | 'size' | 'date';
type ViewMode = 'folder' | 'list';
type WorkspaceTab = 'files' | 'trash';

function readInitialQuery(): { q: string; sort: SortKey; view: ViewMode; folder: string } {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q') ?? '';
  const rawSort = params.get('sort');
  const sort: SortKey = rawSort === 'size' || rawSort === 'date' ? rawSort : 'name';
  const rawView = params.get('view');
  const view: ViewMode = rawView === 'list' ? 'list' : 'folder';
  const folder = normalizeFolderPath(params.get('folder') ?? '');
  return { q, sort, view, folder };
}

export function VaultPage({ vaultId, initialSubView = 'files', onNavigate }: VaultPageProps) {
  const addInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const gatePassphraseRef = useRef<HTMLInputElement>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const downloadObjectUrlsRef = useRef<Map<string, number>>(new Map());
  const previewRequestIdRef = useRef(0);
  const metaRequestIdRef = useRef(0);

  const [meta, setMeta] = useState<AccessVaultResponse | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const showMetaSkeleton = useDelayedLoading(loadingMeta, 300);
  const [notFoundError, setNotFoundError] = useState<string | null>(null);
  const [accessDeniedState, setAccessDeniedState] = useState<
    'auth-required' | 'access-restricted' | null
  >(null);

  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  // Sensitive decrypted session kept strictly in volatile React memory
  const [sessionKey, setSessionKey] = useState<CryptoKey | null>(null);
  const [editTokenHex, setEditTokenHex] = useState<string | null>(null);
  const [manifest, setManifest] = useState<VaultManifest | null>(null);
  const [manifestVersion, setManifestVersion] = useState<number>(1);

  const [searchQuery, setSearchQuery] = useState(() => readInitialQuery().q);
  const [sortBy, setSortBy] = useState<SortKey>(() => readInitialQuery().sort);
  const [viewMode, setViewMode] = useState<ViewMode>(() => readInitialQuery().view);
  const [currentFolder, setCurrentFolder] = useState<string>(() => readInitialQuery().folder);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('files');
  const [subView, setSubView] = useState<'files' | 'logs'>(initialSubView);
  const [categoryFilter, setCategoryFilter] = useState<FileCategory>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [zipBusy, setZipBusy] = useState(false);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [editingNote, setEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteCopied, setNoteCopied] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderDraft, setNewFolderDraft] = useState('');
  const [moveFileTarget, setMoveFileTarget] = useState<ManifestFileEntry | null>(null);
  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false);
  const [collapsingIds, setCollapsingIds] = useState<Set<string>>(() => new Set());
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [actionBusy, setActionBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [conflictDetected, setConflictDetected] = useState(false);

  const [preview, setPreview] = useState<ActivePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [shareOpen, setShareOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [deleteFileTarget, setDeleteFileTarget] = useState<ManifestFileEntry | null>(null);
  const [deleteVaultOpen, setDeleteVaultOpen] = useState(false);
  const workspaceDragDepthRef = useRef(0);
  const [workspaceDragActive, setWorkspaceDragActive] = useState(false);

  useEffect(() => {
    setSubView(initialSubView);
  }, [initialSubView]);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const revokeActiveUrl = useCallback(() => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  }, []);

  const revokeAllDownloadUrls = useCallback(() => {
    for (const [url, timerId] of downloadObjectUrlsRef.current.entries()) {
      window.clearTimeout(timerId);
      URL.revokeObjectURL(url);
    }
    downloadObjectUrlsRef.current.clear();
  }, []);

  const closePreview = useCallback(() => {
    previewRequestIdRef.current += 1;
    revokeActiveUrl();
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(false);
  }, [revokeActiveUrl]);

  const lockVault = useCallback(() => {
    previewRequestIdRef.current += 1;
    revokeActiveUrl();
    revokeAllDownloadUrls();
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(false);
    setSessionKey(null);
    setEditTokenHex(null);
    setManifest(null);
    setPassphrase('');
    setGateError(null);
    setWorkspaceError(null);
    setConflictDetected(false);
    setStatusMessage('');
    setEditingTitle(false);
    setTitleDraft('');
    setEditingNote(false);
    setNoteDraft('');
    setNoteCopied(false);
    setRenamingId(null);
    setRenameDraft('');
    setShareOpen(false);
    setReportOpen(false);
    setDeleteFileTarget(null);
    setDeleteVaultOpen(false);
    setNewFileOpen(false);
    setNewFolderOpen(false);
    setNewFolderDraft('');
    setMoveFileTarget(null);
    setEmptyTrashOpen(false);
    setWorkspaceTab('files');
    setCollapsingIds(new Set());
    setToasts([]);
    replaceTargetIdRef.current = null;
  }, [revokeActiveUrl, revokeAllDownloadUrls]);

  // Ensure Object URLs are revoked directly on unmount without calling setState
  useEffect(() => {
    const downloadUrls = downloadObjectUrlsRef.current;
    return () => {
      previewRequestIdRef.current += 1;
      if (activeObjectUrlRef.current) {
        URL.revokeObjectURL(activeObjectUrlRef.current);
        activeObjectUrlRef.current = null;
      }
      for (const [url, timerId] of downloadUrls.entries()) {
        window.clearTimeout(timerId);
        URL.revokeObjectURL(url);
      }
      downloadUrls.clear();
    };
  }, []);

  const handleTurnstileToken = useCallback((token: string | null) => {
    setTurnstileToken(token);
  }, []);

  // Load vault metadata on route mount (guarded against stale navigation responses)
  const fetchMeta = useCallback(async (token?: string) => {
    const reqId = ++metaRequestIdRef.current;
    setLoadingMeta(true);
    setNotFoundError(null);
    setAccessDeniedState(null);
    try {
      const response = await accessVault(vaultId, token);
      if (reqId !== metaRequestIdRef.current) return;
      setMeta(response);
      setManifestVersion(response.manifestVersion);
    } catch (err) {
      if (reqId !== metaRequestIdRef.current) return;
      setMeta(null);
      if (err instanceof ApiError && err.status === 401) {
        setAccessDeniedState('auth-required');
        setNotFoundError(err.message);
      } else if (err instanceof ApiError && err.status === 403) {
        setAccessDeniedState('access-restricted');
        setNotFoundError(err.message);
      } else if (err instanceof ApiError && err.status === 404) {
        setNotFoundError('This vault does not exist, was deleted, or has expired.');
      } else {
        setNotFoundError(
          err instanceof ApiError ? err.message : 'Unable to reach vault metadata.'
        );
      }
    } finally {
      if (reqId === metaRequestIdRef.current) {
        setLoadingMeta(false);
      }
    }
  }, [vaultId]);

  useEffect(() => {
    let active = true;
    const reqId = ++metaRequestIdRef.current;
    lockVault();
    setMeta(null);
    setNotFoundError(null);
    setAccessDeniedState(null);
    setGateError(null);
    setTurnstileToken(null);
    setLoadingMeta(true);

    getAppConfig()
      .then((cfg) => {
        if (!active || reqId !== metaRequestIdRef.current) return;
        const siteKey = cfg.turnstileEnabled && cfg.turnstileSiteKey ? cfg.turnstileSiteKey : null;
        setTurnstileSiteKey(siteKey);
        if (siteKey) {
          // Wait for explicit Turnstile verification before calling /access
          setLoadingMeta(false);
        } else {
          void fetchMeta();
        }
      })
      .catch(() => {
        if (!active || reqId !== metaRequestIdRef.current) return;
        setTurnstileSiteKey(null);
        void fetchMeta();
      });

    return () => {
      active = false;
    };
  }, [vaultId, fetchMeta, lockVault]);

  // Sync URL query params for search and sort (debounced)
  useEffect(() => {
    if (!manifest) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      if (searchQuery.trim()) {
        params.set('q', searchQuery.trim());
      } else {
        params.delete('q');
      }
      if (sortBy !== 'name') {
        params.set('sort', sortBy);
      } else {
        params.delete('sort');
      }
      if (viewMode !== 'folder') {
        params.set('view', viewMode);
      } else {
        params.delete('view');
      }
      if (currentFolder) {
        params.set('folder', currentFolder);
      } else {
        params.delete('folder');
      }
      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
      window.history.replaceState(null, '', nextUrl);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery, sortBy, viewMode, currentFolder, manifest]);

  async function handleDecryptSubmit(e: FormEvent) {
    e.preventDefault();
    if (unlocking) return;
    if (!meta && !turnstileSiteKey) return;
    if (!passphrase) {
      setGateError('Enter the vault passphrase.');
      return;
    }
    if (turnstileSiteKey && !meta && !turnstileToken) {
      setGateError('Complete the bot verification check before unlocking.');
      return;
    }

    setUnlocking(true);
    setGateError(null);

    try {
      let activeMeta = meta;
      let usedTurnstile = false;
      if (!activeMeta) {
        usedTurnstile = Boolean(turnstileSiteKey);
        activeMeta = await accessVault(vaultId, turnstileToken ?? undefined);
        setMeta(activeMeta);
        setManifestVersion(activeMeta.manifestVersion);
      }

      const { encryptionKey, editTokenHex: derivedEdit } = await deriveVaultKeys(
        passphrase,
        activeMeta.salt
      );
      let encryptedManifest: ArrayBuffer;
      try {
        encryptedManifest = await downloadEncryptedBlob(activeMeta.manifestDownloadUrl);
      } catch (dlErr) {
        if (dlErr instanceof ApiError && dlErr.status === 403) {
          if (turnstileSiteKey && usedTurnstile) {
            throw new ApiError({
              status: 403,
              title: 'Session expired',
              detail: 'Download link expired. Complete verification again and retry.',
            });
          }
          if (turnstileSiteKey && !turnstileToken) {
            throw new ApiError({
              status: 403,
              title: 'Verification required',
              detail: 'Complete the bot verification check to refresh vault access.',
            });
          }
          // Download link expired; refresh metadata once transparently
          usedTurnstile = Boolean(turnstileSiteKey);
          activeMeta = await accessVault(vaultId, turnstileToken ?? undefined);
          setMeta(activeMeta);
          encryptedManifest = await downloadEncryptedBlob(activeMeta.manifestDownloadUrl);
        } else {
          throw dlErr;
        }
      }
      const decrypted = await decryptManifest(
        encryptionKey,
        encryptedManifest,
        activeMeta.manifestIv
      );

      const expiredTrashCount = decrypted.files.filter((f) => isExpiredFromTrash(f)).length;
      const hydratedManifest: VaultManifest = {
        ...decrypted,
        activityLog: appendVaultActivity(decrypted, 'vault_unlocked'),
      };

      setSessionKey(encryptionKey);
      setEditTokenHex(derivedEdit);
      setManifest(hydratedManifest);
      setManifestVersion(activeMeta.manifestVersion);
      setPassphrase('');
      setConflictDetected(false);
      logAccountEvent({ action: 'vault_accessed', vaultId });
      if (expiredTrashCount > 0) {
        pushToast({
          message: `${expiredTrashCount} item${expiredTrashCount === 1 ? '' : 's'} in Recently Deleted passed 30 days and will be purged on your next save.`,
          tone: 'warning',
        });
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setMeta(null);
        setNotFoundError('This vault does not exist, was deleted, or has expired.');
      } else if (err instanceof InvalidPassphraseError) {
        setGateError('Incorrect passphrase. Please verify and try again.');
      } else if (err instanceof CorruptedDataError) {
        setGateError('Unable to load vault data. The encrypted manifest may be corrupted.');
      } else {
        setGateError(
          err instanceof ApiError ? err.message : 'Unable to load vault data. Please try again.'
        );
      }
    } finally {
      setUnlocking(false);
      if (turnstileSiteKey) {
        setTurnstileResetKey((k) => k + 1);
      }
    }
  }

  async function reloadLatestManifest() {
    if (!sessionKey || actionBusy) return;
    if (turnstileSiteKey && !turnstileToken) {
      setWorkspaceError('Complete the bot verification check before reloading.');
      return;
    }
    setActionBusy(true);
    setWorkspaceError(null);
    setStatusMessage('Reloading latest manifest...');
    try {
      const latestMeta = await accessVault(vaultId, turnstileToken ?? undefined);
      const encBytes = await downloadEncryptedBlob(latestMeta.manifestDownloadUrl);
      const decrypted = await decryptManifest(sessionKey, encBytes, latestMeta.manifestIv);
      setMeta(latestMeta);
      setManifest(decrypted);
      setManifestVersion(latestMeta.manifestVersion);
      setConflictDetected(false);
      setRenamingId(null);
      setRenameDraft('');
      setEditingTitle(false);
      setTitleDraft('');
      setDeleteFileTarget(null);
      setStatusMessage('Vault reloaded.');
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError ? err.message : 'Could not reload the latest manifest.'
      );
    } finally {
      setActionBusy(false);
      if (turnstileSiteKey) {
        setTurnstileResetKey((k) => k + 1);
      }
    }
  }

  async function saveManifest(
    nextManifest: VaultManifest,
    committedFileIds: string[] = [],
    removedFileIds: string[] = []
  ) {
    if (!sessionKey || !editTokenHex) return false;
    // Automatically purge any Recently Deleted entries past the 30-day window on save.
    const expiredTrash = nextManifest.files.filter((f) => isExpiredFromTrash(f));
    let sanitizedManifest = nextManifest;
    let allRemovedIds = removedFileIds;
    if (expiredTrash.length > 0) {
      const expiredIds = new Set(expiredTrash.map((f) => f.id));
      allRemovedIds = Array.from(new Set([...removedFileIds, ...expiredIds]));
      sanitizedManifest = {
        ...nextManifest,
        files: nextManifest.files.filter((f) => !expiredIds.has(f.id)),
        activityLog: appendVaultActivity(
          nextManifest,
          'file_purged',
          `${expiredTrash.length} expired item${expiredTrash.length === 1 ? '' : 's'}`,
          'Auto-purged after 30 days'
        ),
      };
    }

    const encrypted = await encryptManifest(sessionKey, sanitizedManifest);
    try {
      const result = await commitManifest(vaultId, editTokenHex, {
        expectedVersion: manifestVersion,
        manifestIv: encrypted.ivBase64,
        committedFileIds,
        removedFileIds: allRemovedIds,
      });
      const uploadRes = await uploadEncryptedBlob(result.manifestUploadUrl, encrypted.ciphertext);
      const finalVersion = uploadRes.manifestVersion ?? result.manifestVersion;
      const finalTotalBytes = uploadRes.totalBytes ?? result.totalBytes;
      setManifest(sanitizedManifest);
      setManifestVersion(finalVersion);
      setMeta((prev) =>
        prev ? { ...prev, totalBytes: finalTotalBytes, manifestVersion: finalVersion } : prev
      );
      setConflictDetected(false);
      return true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictDetected(true);
        setWorkspaceError('This vault was modified on another device. Reload before saving changes.');
        return false;
      }
      throw err;
    }
  }

  async function handleSaveTitle() {
    if (!manifest || actionBusy) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === manifest.vaultName) {
      setEditingTitle(false);
      return;
    }
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const ok = await saveManifest({
        ...manifest,
        vaultName: trimmed,
        activityLog: appendVaultActivity(manifest, 'title_updated', trimmed),
      });
      if (ok) {
        setEditingTitle(false);
        setStatusMessage('Folder label updated.');
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to update folder label.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSaveNote() {
    if (!manifest || actionBusy) return;
    const nextNote = noteDraft.trim().length > 0 ? noteDraft : undefined;
    if (nextNote === manifest.note) {
      setEditingNote(false);
      return;
    }
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const ok = await saveManifest({
        ...manifest,
        note: nextNote,
        activityLog: appendVaultActivity(
          manifest,
          'note_updated',
          undefined,
          nextNote ? `${nextNote.length.toLocaleString()} chars` : 'Cleared'
        ),
      });
      if (ok) {
        setEditingNote(false);
        setStatusMessage(nextNote ? 'Encrypted text saved.' : 'Encrypted text cleared.');
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to update text.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCopyNote() {
    if (!manifest?.note) return;
    try {
      await navigator.clipboard.writeText(manifest.note);
      setNoteCopied(true);
      window.setTimeout(() => setNoteCopied(false), 2000);
    } catch {
      setStatusMessage('Select the text manually to copy.');
    }
  }

  async function uploadSelectedFiles(selected: File[]) {
    if (!sessionKey || !editTokenHex || !manifest || actionBusy) return;
    if (selected.length === 0) return;

    const currentBytes = manifest.files.reduce(
      (sum, f) => sum + f.size + GCM_TAG_OVERHEAD_BYTES,
      0
    );
    let projected = currentBytes;
    for (const file of selected) {
      if (file.size === 0) {
        setWorkspaceError(`"${file.name}" is empty.`);
        return;
      }
      if (file.size > MAX_FILE_BYTES) {
        setWorkspaceError(`"${file.name}" exceeds the 50 MB per-file limit.`);
        return;
      }
      projected += file.size + GCM_TAG_OVERHEAD_BYTES;
      if (projected > MAX_VAULT_BYTES) {
        setWorkspaceError('Adding these files would exceed the 250 MB vault storage limit.');
        return;
      }
    }

    setActionBusy(true);
    setWorkspaceError(null);
    const targetFolder = normalizeFolderPath(currentFolder);
    try {
      const addedEntries: ManifestFileEntry[] = [];
      const addedIds: string[] = [];

      for (let i = 0; i < selected.length; i++) {
        const file = selected[i];
        const fileId = crypto.randomUUID();
        const safeName = sanitizeFilename(file.name);
        setStatusMessage(`Encrypting ${safeName} (${i + 1}/${selected.length})...`);
        const raw = await file.arrayBuffer();
        const encrypted = await encryptBytes(sessionKey, raw);

        setStatusMessage(`Uploading ${safeName} (${i + 1}/${selected.length})...`);
        const presign = await presignFileUpload(vaultId, editTokenHex, {
          fileId,
          sizeBytes: encrypted.ciphertext.byteLength,
        });
        await uploadEncryptedBlob(presign.uploadUrl, encrypted.ciphertext);

        addedEntries.push({
          id: fileId,
          name: safeName,
          mimeType: sanitizeMimeType(file.type),
          size: file.size,
          iv: encrypted.ivBase64,
          uploadedAt: new Date().toISOString(),
          ...(targetFolder ? { folder: targetFolder } : {}),
        });
        addedIds.push(fileId);
      }

      const logTarget =
        addedEntries.length === 1
          ? getFullFilePath(addedEntries[0])
          : `${addedEntries.length} files`;
      const nextManifest: VaultManifest = {
        ...manifest,
        version: 1,
        canary: CANARY_VALUE,
        vaultName: manifest.vaultName,
        files: [...manifest.files, ...addedEntries],
        folders: targetFolder ? addExplicitFolder(manifest.folders, targetFolder) : manifest.folders,
        activityLog: appendVaultActivity(
          manifest,
          'file_uploaded',
          logTarget,
          targetFolder ? `in /${targetFolder}` : 'in root'
        ),
      };
      const ok = await saveManifest(nextManifest, addedIds);
      if (ok) {
        setStatusMessage(`Added ${addedEntries.length} file${addedEntries.length === 1 ? '' : 's'}.`);
        pushToast({
          message: `Uploaded ${logTarget}.`,
          tone: 'success',
          durationMs: 4000,
        });
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Unable to add files.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCreateNewFile(payload: {
    folder: string;
    name: string;
    content: string;
    mimeType: string;
  }) {
    if (!sessionKey || !editTokenHex || !manifest || actionBusy) return;
    const safeName = sanitizeFilename(payload.name);
    const targetFolder = normalizeFolderPath(payload.folder);
    const rawBytes = new TextEncoder().encode(payload.content);
    if (rawBytes.byteLength === 0) {
      setWorkspaceError('File content cannot be empty.');
      return;
    }
    const currentBytes = manifest.files.reduce(
      (sum, f) => sum + f.size + GCM_TAG_OVERHEAD_BYTES,
      0
    );
    if (currentBytes + rawBytes.byteLength + GCM_TAG_OVERHEAD_BYTES > MAX_VAULT_BYTES) {
      setWorkspaceError('Creating this file would exceed the 250 MB vault storage limit.');
      return;
    }

    setActionBusy(true);
    setWorkspaceError(null);
    setStatusMessage(`Encrypting ${safeName}...`);
    try {
      const fileId = crypto.randomUUID();
      const encrypted = await encryptBytes(sessionKey, rawBytes);
      const presign = await presignFileUpload(vaultId, editTokenHex, {
        fileId,
        sizeBytes: encrypted.ciphertext.byteLength,
      });
      await uploadEncryptedBlob(presign.uploadUrl, encrypted.ciphertext);

      const newEntry: ManifestFileEntry = {
        id: fileId,
        name: safeName,
        mimeType: sanitizeMimeType(payload.mimeType),
        size: rawBytes.byteLength,
        iv: encrypted.ivBase64,
        uploadedAt: new Date().toISOString(),
        ...(targetFolder ? { folder: targetFolder } : {}),
      };
      const fullPath = getFullFilePath(newEntry);
      const nextManifest: VaultManifest = {
        ...manifest,
        files: [...manifest.files, newEntry],
        folders: targetFolder ? addExplicitFolder(manifest.folders, targetFolder) : manifest.folders,
        activityLog: appendVaultActivity(manifest, 'file_created', fullPath),
      };
      const ok = await saveManifest(nextManifest, [fileId]);
      if (ok) {
        setNewFileOpen(false);
        setCurrentFolder(targetFolder);
        setWorkspaceTab('files');
        setStatusMessage(`Created ${fullPath}.`);
        pushToast({ message: `Created ${fullPath}.`, tone: 'success', durationMs: 4000 });
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Unable to create file.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCreateFolder() {
    if (!manifest || actionBusy) return;
    const raw = newFolderDraft.trim();
    if (!raw) {
      setNewFolderOpen(false);
      return;
    }
    const targetPath = raw.startsWith('/')
      ? normalizeFolderPath(raw)
      : normalizeFolderPath([currentFolder, raw].filter(Boolean).join('/'));
    if (!targetPath) {
      setNewFolderOpen(false);
      return;
    }
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const ok = await saveManifest({
        ...manifest,
        folders: addExplicitFolder(manifest.folders, targetPath),
        activityLog: appendVaultActivity(manifest, 'folder_created', `/${targetPath}`),
      });
      if (ok) {
        setNewFolderOpen(false);
        setNewFolderDraft('');
        setCurrentFolder(targetPath);
        setWorkspaceTab('files');
        setStatusMessage(`Created folder /${targetPath}.`);
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Unable to create folder.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleMoveFile(fileId: string, destinationFolder: string) {
    if (!manifest || actionBusy) return;
    const target = manifest.files.find((f) => f.id === fileId);
    if (!target) return;
    const normalizedDest = normalizeFolderPath(destinationFolder);
    const nextFiles = manifest.files.map((f) => {
      if (f.id !== fileId) return f;
      const updated: ManifestFileEntry = { ...f };
      if (normalizedDest) {
        updated.folder = normalizedDest;
      } else {
        delete updated.folder;
      }
      return updated;
    });
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const ok = await saveManifest({
        ...manifest,
        files: nextFiles,
        folders: normalizedDest ? addExplicitFolder(manifest.folders, normalizedDest) : manifest.folders,
        activityLog: appendVaultActivity(
          manifest,
          'file_moved',
          target.name,
          normalizedDest ? `to /${normalizedDest}` : 'to root'
        ),
      });
      if (ok) {
        setMoveFileTarget(null);
        const destLabel = normalizedDest ? `/${normalizedDest}` : 'Root';
        setStatusMessage(`Moved ${target.name} to ${destLabel}.`);
        pushToast({ message: `Moved ${target.name} to ${destLabel}.`, durationMs: 4000 });
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to move file.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAddFiles(e: ChangeEvent<HTMLInputElement>) {
    if (!e.target.files) return;
    const selected = Array.from(e.target.files);
    e.target.value = '';
    await uploadSelectedFiles(selected);
  }

  function handleWorkspaceDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    workspaceDragDepthRef.current = 0;
    setWorkspaceDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void uploadSelectedFiles(Array.from(e.dataTransfer.files));
    }
  }

  async function handleReplaceFileChange(e: ChangeEvent<HTMLInputElement>) {
    const targetId = replaceTargetIdRef.current;
    replaceTargetIdRef.current = null;
    if (!e.target.files || !targetId || !sessionKey || !editTokenHex || !manifest || actionBusy) return;
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;

    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      setWorkspaceError('Replacement file must be between 1 byte and 50 MB.');
      return;
    }

    const totalIncludingOld = manifest.files.reduce(
      (sum, f) => sum + f.size + GCM_TAG_OVERHEAD_BYTES,
      0
    );
    if (totalIncludingOld + file.size + GCM_TAG_OVERHEAD_BYTES > MAX_VAULT_BYTES) {
      setWorkspaceError('Replacing this file would temporarily exceed the 250 MB vault storage limit. Delete an unused file first.');
      return;
    }

    setActionBusy(true);
    setWorkspaceError(null);
    const safeName = sanitizeFilename(file.name);
    setStatusMessage(`Replacing with ${safeName}...`);
    try {
      const newId = crypto.randomUUID();
      const raw = await file.arrayBuffer();
      const encrypted = await encryptBytes(sessionKey, raw);
      const presign = await presignFileUpload(vaultId, editTokenHex, {
        fileId: newId,
        sizeBytes: encrypted.ciphertext.byteLength,
      });
      await uploadEncryptedBlob(presign.uploadUrl, encrypted.ciphertext);

      const nextFiles = manifest.files.map((item) =>
        item.id === targetId
          ? {
              id: newId,
              name: safeName,
              mimeType: sanitizeMimeType(file.type),
              size: file.size,
              iv: encrypted.ivBase64,
              uploadedAt: new Date().toISOString(),
              ...(item.folder ? { folder: item.folder } : {}),
            }
          : item
      );

      const ok = await saveManifest(
        {
          ...manifest,
          files: nextFiles,
          activityLog: appendVaultActivity(manifest, 'file_replaced', safeName),
        },
        [newId],
        [targetId]
      );
      if (ok) {
        setStatusMessage(`Replaced file with ${safeName}.`);
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to replace file.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRenameConfirm(fileId: string) {
    if (!manifest || actionBusy) return;
    const target = manifest.files.find((f) => f.id === fileId);
    const trimmed = sanitizeFilename(renameDraft);
    if (!renameDraft.trim()) {
      setRenamingId(null);
      return;
    }
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const nextFiles = manifest.files.map((f) => (f.id === fileId ? { ...f, name: trimmed } : f));
      const ok = await saveManifest({
        ...manifest,
        files: nextFiles,
        activityLog: appendVaultActivity(
          manifest,
          'file_renamed',
          trimmed,
          target ? `from ${target.name}` : undefined
        ),
      });
      if (ok) {
        setRenamingId(null);
        setStatusMessage('Filename updated.');
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to rename file.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRestoreFile(entry: ManifestFileEntry) {
    if (!manifest || actionBusy) return;
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const nextFiles = manifest.files.map((f) => {
        if (f.id !== entry.id) return f;
        const restored = { ...f };
        delete restored.deletedAt;
        return restored;
      });
      const ok = await saveManifest({
        ...manifest,
        files: nextFiles,
        activityLog: appendVaultActivity(manifest, 'file_restored', getFullFilePath(entry)),
      });
      if (ok) {
        setStatusMessage(`Restored ${entry.name}.`);
        pushToast({ message: `Restored ${entry.name}.`, tone: 'success', durationMs: 4000 });
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to restore file.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleSoftDeleteFile(entry: ManifestFileEntry) {
    if (!manifest || !editTokenHex || actionBusy) return;
    setActionBusy(true);
    setWorkspaceError(null);
    setCollapsingIds((prev) => new Set(prev).add(entry.id));

    const deletedAt = new Date().toISOString();
    const nextFiles = manifest.files.map((f) =>
      f.id === entry.id ? { ...f, deletedAt } : f
    );
    const nextManifest: VaultManifest = {
      ...manifest,
      files: nextFiles,
      activityLog: appendVaultActivity(
        manifest,
        'file_deleted',
        getFullFilePath(entry),
        'Retained 30 days'
      ),
    };

    try {
      // Allow brief collapse animation before persisting
      await new Promise((resolve) => window.setTimeout(resolve, 210));
      const ok = await saveManifest(nextManifest);
      if (ok) {
        setStatusMessage(`Moved ${entry.name} to Recently Deleted (30 days).`);
        pushToast({
          message: `Moved "${entry.name}" to Recently Deleted.`,
          actionLabel: 'Undo',
          durationMs: 8000,
          onAction: () => {
            void handleRestoreFile(entry);
          },
        });
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to delete file.');
    } finally {
      setCollapsingIds((prev) => {
        const next = new Set(prev);
        next.delete(entry.id);
        return next;
      });
      setActionBusy(false);
    }
  }

  async function handleDeleteFileConfirm() {
    if (!deleteFileTarget || !manifest || !editTokenHex || actionBusy) return;
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const targetId = deleteFileTarget.id;
      const targetPath = getFullFilePath(deleteFileTarget);
      const nextFiles = manifest.files.filter((f) => f.id !== targetId);
      const ok = await saveManifest(
        {
          ...manifest,
          files: nextFiles,
          activityLog: appendVaultActivity(manifest, 'file_purged', targetPath),
        },
        [],
        [targetId]
      );
      if (ok) {
        setStatusMessage(`Permanently deleted ${deleteFileTarget.name}.`);
        setDeleteFileTarget(null);
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to delete file.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleEmptyTrashConfirm() {
    if (!manifest || !editTokenHex || actionBusy) return;
    const trashed = manifest.files.filter((f) => Boolean(f.deletedAt));
    if (trashed.length === 0) {
      setEmptyTrashOpen(false);
      return;
    }
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const removedIds = trashed.map((f) => f.id);
      const nextFiles = manifest.files.filter((f) => !f.deletedAt);
      const ok = await saveManifest(
        {
          ...manifest,
          files: nextFiles,
          activityLog: appendVaultActivity(
            manifest,
            'trash_emptied',
            `${trashed.length} file${trashed.length === 1 ? '' : 's'}`
          ),
        },
        [],
        removedIds
      );
      if (ok) {
        setEmptyTrashOpen(false);
        setStatusMessage('Recently Deleted emptied.');
        pushToast({ message: 'Recently Deleted emptied.', durationMs: 4000 });
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to empty Recently Deleted.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDeleteVaultConfirm() {
    if (!editTokenHex || actionBusy) return;
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      await deleteVault(vaultId, editTokenHex);
      logAccountEvent({ action: 'vault_deleted', vaultId });
      lockVault();
      onNavigate('/new');
    } catch (err) {
      setDeleteVaultOpen(false);
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to delete vault.');
      setActionBusy(false);
    }
  }

  async function decryptFileEntry(entry: ManifestFileEntry): Promise<ArrayBuffer> {
    if (!sessionKey) throw new Error('Vault is locked.');
    const dl = await getFileDownloadUrl(vaultId, entry.id);
    const cipher = await downloadEncryptedBlob(dl.downloadUrl);
    return decryptBytes(sessionKey, cipher, entry.iv);
  }

  async function handlePreview(entry: ManifestFileEntry) {
    closePreview();
    const reqId = ++previewRequestIdRef.current;
    setPreviewLoading(true);
    setPreviewError(null);
    try {
      const plain = await decryptFileEntry(entry);
      if (reqId !== previewRequestIdRef.current) return;
      const kind = getPreviewKind(entry.mimeType, entry.name);
      if (kind === 'text') {
        const text = new TextDecoder().decode(plain);
        setPreview({ entry, kind, objectUrl: null, textContent: text });
      } else if (kind === 'none') {
        setPreview({ entry, kind, objectUrl: null, textContent: null });
      } else {
        const safeMime = getSafePreviewMime(kind, entry.mimeType);
        const blob = new Blob([plain], { type: safeMime });
        const objectUrl = URL.createObjectURL(blob);
        if (reqId !== previewRequestIdRef.current) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        activeObjectUrlRef.current = objectUrl;
        setPreview({ entry, kind, objectUrl, textContent: null });
      }
    } catch (err) {
      if (reqId !== previewRequestIdRef.current) return;
      if (err instanceof CorruptedDataError) {
        setPreviewError(err.message);
      } else if (err instanceof DOMException && err.name === 'OperationError') {
        setPreviewError('This file failed integrity verification and may be corrupted.');
      } else {
        setPreviewError(
          err instanceof ApiError ? err.message : 'Unable to decrypt or download this file.'
        );
      }
    } finally {
      if (reqId === previewRequestIdRef.current) {
        setPreviewLoading(false);
      }
    }
  }

  async function handleDownload(entry: ManifestFileEntry) {
    setWorkspaceError(null);
    setStatusMessage(`Decrypting ${entry.name}...`);
    try {
      const plain = await decryptFileEntry(entry);
      const blob = new Blob([plain], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = sanitizeFilename(entry.name);
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        const timerId = window.setTimeout(() => {
          URL.revokeObjectURL(url);
          downloadObjectUrlsRef.current.delete(url);
        }, 1000);
        downloadObjectUrlsRef.current.set(url, timerId);
      } catch (clickErr) {
        URL.revokeObjectURL(url);
        throw clickErr;
      }
      setStatusMessage(`Downloaded ${entry.name}.`);
    } catch (err) {
      if (err instanceof CorruptedDataError) {
        setWorkspaceError(`"${entry.name}": ${err.message}`);
      } else if (err instanceof DOMException && err.name === 'OperationError') {
        setWorkspaceError(`"${entry.name}" failed integrity verification and may be corrupted.`);
      } else {
        setWorkspaceError(
          err instanceof ApiError ? err.message : `Unable to download "${entry.name}".`
        );
      }
    }
  }

  async function handleDownloadAllZip() {
    if (!manifest || !sessionKey || actionBusy || zipBusy) return;
    const activeEntries = manifest.files.filter((f) => !f.deletedAt);
    if (activeEntries.length === 0 && !manifest.note) return;

    setZipBusy(true);
    setWorkspaceError(null);
    const totalItems = activeEntries.length + (manifest.note ? 1 : 0);
    let completed = 0;

    try {
      const archive: Record<string, Uint8Array> = {};
      const usedNames = new Set<string>();

      if (manifest.note) {
        usedNames.add('note.txt');
        archive['note.txt'] = new TextEncoder().encode(manifest.note);
        completed += 1;
      }

      for (const entry of activeEntries) {
        setStatusMessage(`Decrypting ${completed + 1}/${totalItems}: ${entry.name}...`);
        const plain = await decryptFileEntry(entry);
        const safeBase = sanitizeFilename(entry.name);
        const safeDir = normalizeFolderPath(entry.folder ?? '');
        let entryName = safeDir ? `${safeDir}/${safeBase}` : safeBase;
        let counter = 2;
        while (usedNames.has(entryName.toLowerCase())) {
          const dot = safeBase.lastIndexOf('.');
          const dedupedBase =
            dot > 0
              ? `${safeBase.slice(0, dot)} (${counter})${safeBase.slice(dot)}`
              : `${safeBase} (${counter})`;
          entryName = safeDir ? `${safeDir}/${dedupedBase}` : dedupedBase;
          counter += 1;
        }
        usedNames.add(entryName.toLowerCase());
        archive[entryName] = new Uint8Array(plain);
        completed += 1;
      }

      setStatusMessage('Packing zip archive locally...');
      const { zipSync } = await import('fflate');
      const zipped = zipSync(archive, { level: 0 });
      const blob = new Blob([zipped.slice()], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const safeFolder =
        sanitizeFilename(manifest.vaultName || vaultId)
          .replace(/\s+/g, '-')
          .toLowerCase() || vaultId;
      try {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `${safeFolder}.zip`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        const timerId = window.setTimeout(() => {
          URL.revokeObjectURL(url);
          downloadObjectUrlsRef.current.delete(url);
        }, 2000);
        downloadObjectUrlsRef.current.set(url, timerId);
      } catch (clickErr) {
        URL.revokeObjectURL(url);
        throw clickErr;
      }
      setStatusMessage(
        `Downloaded ${safeFolder}.zip (${totalItems} item${totalItems === 1 ? '' : 's'}).`
      );
    } catch (err) {
      setWorkspaceError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Unable to build zip archive. Try downloading files individually.'
      );
    } finally {
      setZipBusy(false);
    }
  }

  function handleDownloadNote() {
    if (!manifest?.note) return;
    const blob = new Blob([manifest.note], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeFolder = sanitizeFilename(manifest.vaultName).replace(/\s+/g, '-').toLowerCase() || 'vault';
    try {
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${safeFolder}-note.txt`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      const timerId = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        downloadObjectUrlsRef.current.delete(url);
      }, 1500);
      downloadObjectUrlsRef.current.set(url, timerId);
      setStatusMessage('Downloaded note.txt.');
    } catch {
      URL.revokeObjectURL(url);
    }
  }

  // Live 1-second countdown ticker for DD:HH:MM:SS odometer
  useEffect(() => {
    if (!meta) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [meta]);

  // Autofocus passphrase input when decryption gate becomes ready
  useEffect(() => {
    if (!loadingMeta && meta && !manifest) {
      gatePassphraseRef.current?.focus();
    }
  }, [loadingMeta, meta, manifest]);

  // Keyboard shortcuts for unlocked vault ('/' to search, Ctrl/Cmd+Shift+L to lock)
  useEffect(() => {
    if (!manifest) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        lockVault();
        return;
      }

      if (e.key === '/' && !inEditable && !document.querySelector('[role="dialog"]')) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [manifest, lockVault]);

  const activeFiles = useMemo(
    () => (manifest ? manifest.files.filter((f) => !f.deletedAt) : []),
    [manifest]
  );

  const trashedFiles = useMemo(
    () =>
      manifest
        ? manifest.files
            .filter((f) => Boolean(f.deletedAt))
            .sort((a, b) => Date.parse(b.deletedAt ?? '') - Date.parse(a.deletedAt ?? ''))
        : [],
    [manifest]
  );

  const allFolders = useMemo(
    () => (manifest ? collectAllFolders(manifest.files, manifest.folders ?? []) : []),
    [manifest]
  );

  const folderBreadcrumbs = useMemo(
    () => getFolderBreadcrumbs(currentFolder),
    [currentFolder]
  );

  const directChildren = useMemo(
    () =>
      manifest
        ? listDirectChildren(manifest.files, manifest.folders ?? [], currentFolder)
        : { subfolders: [], files: [] },
    [manifest, currentFolder]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<FileCategory, number> = { all: 0, images: 0, docs: 0, media: 0, other: 0 };
    counts.all = activeFiles.length;
    for (const file of activeFiles) {
      counts[classifyFileCategory(file.mimeType, file.name)] += 1;
    }
    return counts;
  }, [activeFiles]);

  const isFilteringGlobally = searchQuery.trim().length > 0 || categoryFilter !== 'all';

  const filteredFiles = useMemo(() => {
    if (!manifest) return [];
    const query = searchQuery.trim().toLowerCase();
    const source = isFilteringGlobally ? activeFiles : directChildren.files;
    const list = source.filter((f) => {
      if (categoryFilter !== 'all' && classifyFileCategory(f.mimeType, f.name) !== categoryFilter) {
        return false;
      }
      if (!query) return true;
      return (
        f.name.toLowerCase().includes(query) ||
        getFullFilePath(f).toLowerCase().includes(query) ||
        f.mimeType.toLowerCase().includes(query)
      );
    });

    list.sort((a, b) => {
      if (sortBy === 'size') return b.size - a.size;
      if (sortBy === 'date') return Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt);
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [manifest, activeFiles, directChildren.files, isFilteringGlobally, searchQuery, sortBy, categoryFilter]);

  const visibleSubfolders = isFilteringGlobally ? [] : directChildren.subfolders;

  const totalPlaintextBytes = useMemo(
    () => activeFiles.reduce((sum, f) => sum + f.size, 0),
    [activeFiles]
  );

  const totalVaultBytesIncludingTrash = useMemo(
    () => (manifest ? manifest.files.reduce((sum, f) => sum + f.size, 0) : 0),
    [manifest]
  );

  const storagePercent = Math.min(100, (totalVaultBytesIncludingTrash / MAX_VAULT_BYTES) * 100);
  const countdown = meta ? formatCountdownParts(meta.expiresAt, nowMs) : null;

  const previewIndex = preview
    ? filteredFiles.findIndex((f) => f.id === preview.entry.id)
    : -1;

  // Smart loading threshold (NN/g 300ms rule): suppress skeleton flash under 300ms
  if (loadingMeta) {
    return (
      <div className="max-w-[480px] space-y-6 min-h-[200px]" aria-busy="true">
        <p role="status" className="sr-only">
          Loading vault metadata...
        </p>
        {showMetaSkeleton && (
          <>
            <div className="space-y-2.5">
              <Skeleton className="h-8 w-64" />
              <Skeleton className="h-4 w-48" />
            </div>
            <div className="space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-11 w-full" />
            </div>
            <Skeleton className="h-11 w-40" />
          </>
        )}
      </div>
    );
  }

  // Access restricted / Sign-in required / Not found / expired state
  if (notFoundError || (!meta && !turnstileSiteKey)) {
    const isAuthRequired = accessDeniedState === 'auth-required';
    const isRestricted = accessDeniedState === 'access-restricted';
    const heading = isAuthRequired
      ? 'Sign in required'
      : isRestricted
        ? 'Access restricted'
        : 'Vault unavailable';

    return (
      <div className="max-w-[560px] space-y-4 handoff-in">
        <h1 className="text-2xl font-semibold">{heading}</h1>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {notFoundError ?? 'This vault could not be loaded.'}
        </p>
        <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
          Requested ID: {vaultId}
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          {(isAuthRequired || isRestricted) && (
            <a
              href="/login"
              onClick={(e) => {
                if (!shouldInterceptLink(e)) return;
                e.preventDefault();
                onNavigate('/login');
              }}
              className={buttonVariants()}
            >
              {isAuthRequired ? 'Log in to continue' : 'Switch account'}
            </a>
          )}
          <a
            href="/new"
            onClick={(e) => {
              if (!shouldInterceptLink(e)) return;
              e.preventDefault();
              onNavigate('/new');
            }}
            className={buttonVariants({
              variant: isAuthRequired || isRestricted ? 'outline' : 'default',
            })}
          >
            Create a New Vault
          </a>
        </div>
      </div>
    );
  }

  // Screen 3: Decryption Gate
  if (!manifest || !sessionKey || !meta) {
    return (
      <div className="max-w-[480px] space-y-8 handoff-in">
        <div className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-semibold flex items-center gap-2.5">
            <LockIcon className="w-6 h-6 shrink-0" />
            <span>Open encrypted vault</span>
          </h1>
          <div
            className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            <TextDecode text={vaultId} className="font-mono-tabular" />
            {meta && (isNeverExpire(meta.expiresAt) || countdown) && (
              <>
                <span aria-hidden="true">·</span>
                {isNeverExpire(meta.expiresAt) ? (
                  <span className="tabular-nums">Never expires</span>
                ) : countdown ? (
                  <span
                    className="inline-flex items-center gap-1.5 font-mono-tabular"
                    title={`Expires ${formatExactDateTime(meta.expiresAt)}`}
                    style={{
                      color:
                        countdown.urgency === 'danger'
                          ? 'var(--status-danger)'
                          : countdown.urgency === 'warning'
                            ? 'var(--status-warning)'
                            : 'var(--text-secondary)',
                    }}
                  >
                    <OdometerValue value={countdown.formatted} />
                    {countdown.expired && <span>(Expired)</span>}
                  </span>
                ) : null}
              </>
            )}
          </div>
        </div>

        <form onSubmit={handleDecryptSubmit} className="space-y-5">
          <div className="space-y-1.5">
            <label htmlFor="gate-passphrase" className="block text-sm font-medium">
              Passphrase
            </label>
            <div className="flex items-stretch gap-2">
              <Input
                ref={gatePassphraseRef}
                id="gate-passphrase"
                type={showPassphrase ? 'text' : 'password'}
                autoComplete="current-password"
                spellCheck={false}
                value={passphrase}
                disabled={unlocking}
                invalid={Boolean(gateError)}
                onChange={(e) => {
                  setPassphrase(e.target.value);
                  if (gateError) setGateError(null);
                }}
                onKeyDown={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                onKeyUp={(e) => setCapsLockOn(e.getModifierState('CapsLock'))}
                onBlur={() => setCapsLockOn(false)}
                placeholder="Enter vault passphrase"
                className="font-mono-tabular flex-1 min-w-0"
              />
              <Button
                variant="outline"
                size="icon"
                onClick={() => setShowPassphrase((v) => !v)}
                aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
              >
                {showPassphrase ? <EyeOffIcon className="w-4 h-4" /> : <EyeIcon className="w-4 h-4" />}
              </Button>
            </div>
            {capsLockOn && (
              <p className="text-xs pt-1" role="status" aria-live="polite" style={{ color: 'var(--status-warning)' }}>
                Caps Lock is on.
              </p>
            )}
            {passphrase.length > 0 && passphrase !== passphrase.trim() && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs"
                role="status"
                aria-live="polite"
                style={{ color: 'var(--status-warning)' }}
              >
                <span>Leading or trailing spaces detected.</span>
                <button
                  type="button"
                  onClick={() => {
                    setPassphrase(passphrase.trim());
                    if (gateError) setGateError(null);
                    gatePassphraseRef.current?.focus();
                  }}
                  className="underline font-medium min-h-[44px] px-2 inline-flex items-center hover:opacity-80 cursor-pointer"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Trim spaces
                </button>
              </div>
            )}
            {gateError && (
              <p className="text-sm pt-1" role="alert" style={{ color: 'var(--status-danger)' }}>
                {gateError}
              </p>
            )}
          </div>

          {turnstileSiteKey && (
            <TurnstileWidget
              siteKey={turnstileSiteKey}
              onToken={handleTurnstileToken}
              resetKey={turnstileResetKey}
            />
          )}

          <ProgressButton
            type="submit"
            busy={unlocking}
            busyLabel="Decrypting locally..."
            className="w-full sm:w-auto"
          >
            <UnlockIcon className="w-4 h-4" />
            <span>Decrypt Vault</span>
          </ProgressButton>
        </form>

        <div
          className="pt-6 border-t flex items-center justify-between gap-4 text-xs"
          style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-muted)' }}
        >
          <span>Decryption runs locally in your browser; your passphrase never leaves this device.</span>
          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="btn-transition inline-flex items-center gap-1.5 hover:underline whitespace-nowrap min-h-[44px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <FlagIcon className="w-3.5 h-3.5" />
            <span>Report vault</span>
          </button>
        </div>

        <ReportModal open={reportOpen} onClose={() => setReportOpen(false)} vaultId={vaultId} />
      </div>
    );
  }

  // Dedicated full-page encrypted Vault Activity Log view (keeps key in volatile memory)
  if (subView === 'logs') {
    return (
      <>
        <VaultLogsView
          vaultId={vaultId}
          vaultName={manifest.vaultName}
          entries={manifest.activityLog ?? []}
          onBack={() => {
            setSubView('files');
            window.history.pushState(null, '', `/v/${encodeURIComponent(vaultId)}`);
          }}
        />
        <ToastViewport toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Screen 4: Decrypted Vault Workspace
  return (
    <div
      className="relative space-y-8 content-reveal"
      onDragEnter={(e) => {
        e.preventDefault();
        workspaceDragDepthRef.current += 1;
        setWorkspaceDragActive(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={() => {
        workspaceDragDepthRef.current = Math.max(0, workspaceDragDepthRef.current - 1);
        if (workspaceDragDepthRef.current === 0) {
          setWorkspaceDragActive(false);
        }
      }}
      onDrop={handleWorkspaceDrop}
    >
      {workspaceDragActive && (
        <div
          className="fixed inset-4 z-40 pointer-events-none radius-token border-2 border-dashed flex flex-col items-center justify-center gap-3 dropzone-active"
          style={{
            backgroundColor: 'color-mix(in oklab, var(--bg-canvas) 88%, var(--accent-primary) 12%)',
            borderColor: 'var(--accent-primary)',
          }}
        >
          <div
            className="dropzone-icon-float w-12 h-12 radius-token flex items-center justify-center"
            style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-fg)' }}
          >
            <UploadIcon className="w-6 h-6" />
          </div>
          <p className="text-base font-semibold">
            Drop files to encrypt and add to {currentFolder ? `/${currentFolder}` : 'root'}
          </p>
        </div>
      )}
      <input
        ref={addInputRef}
        type="file"
        multiple
        onChange={handleAddFiles}
        className="sr-only"
      />
      <input
        ref={replaceInputRef}
        type="file"
        onChange={handleReplaceFileChange}
        className="sr-only"
      />

      {/* Workspace Header */}
      <section className="space-y-5">
        <div className="space-y-2.5 min-w-0">
          {editingTitle ? (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={titleDraft}
                maxLength={120}
                onChange={(e) => setTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSaveTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                autoFocus
                className="text-2xl font-semibold px-3 py-1.5 min-h-[44px] radius-token border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--accent-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => void handleSaveTitle()}
                disabled={actionBusy}
                className="btn-transition px-3.5 min-h-[44px] radius-token text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--accent-primary)',
                  color: 'var(--accent-fg)',
                }}
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setEditingTitle(false)}
                className="btn-transition px-3.5 min-h-[44px] radius-token border text-xs font-medium cursor-pointer"
                style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <h1 className="text-2xl sm:text-3xl font-semibold truncate flex items-center gap-3">
              <FolderOpenIcon className="w-6 h-6 shrink-0 opacity-85" />
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(manifest.vaultName);
                  setEditingTitle(true);
                }}
                className="text-left hover:underline focus-visible:outline-2 min-h-[44px] inline-flex items-center truncate cursor-pointer"
                title="Click to rename vault"
              >
                {manifest.vaultName}
              </button>
            </h1>
          )}

          <div
            className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            <TextDecode text={vaultId} className="font-mono-tabular whitespace-nowrap" />
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular inline-flex items-center gap-1 whitespace-nowrap">
              <OdometerValue value={formatBytes(totalPlaintextBytes)} />
              <span>/</span>
              <span>{formatBytes(MAX_VAULT_BYTES)}</span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums inline-flex items-center gap-1 whitespace-nowrap">
              <OdometerValue value={activeFiles.length} />
              <span>file{activeFiles.length === 1 ? '' : 's'}</span>
            </span>
            {isNeverExpire(meta.expiresAt) ? (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Never expires</span>
              </>
            ) : countdown ? (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className="font-mono-tabular inline-flex items-center gap-1.5 whitespace-nowrap"
                  title={`Expires ${formatExactDateTime(meta.expiresAt)}`}
                  style={{
                    color:
                      countdown.urgency === 'danger'
                        ? 'var(--status-danger)'
                        : countdown.urgency === 'warning'
                          ? 'var(--status-warning)'
                          : 'var(--text-primary)',
                  }}
                >
                  <span className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                    TTL
                  </span>
                  <OdometerValue value={countdown.formatted} className="font-medium" />
                </span>
              </>
            ) : null}
          </div>

          <div
            className="h-1.5 w-full max-w-sm radius-token overflow-hidden pt-0"
            style={{ backgroundColor: 'var(--bg-subtle)' }}
            aria-hidden="true"
          >
            <div
              className="h-full origin-left transition-transform duration-300 ease-out"
              style={{
                backgroundColor:
                  storagePercent > 90 ? 'var(--status-danger)' : 'var(--accent-primary)',
                transform: `scaleX(${storagePercent / 100})`,
              }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={actionBusy || zipBusy}
              onClick={() => addInputRef.current?.click()}
              className="btn-transition inline-flex items-center gap-1.5 px-4 min-h-[44px] radius-token text-sm font-medium whitespace-nowrap disabled:opacity-60 cursor-pointer"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-fg)',
              }}
            >
              <UploadIcon className="w-4 h-4" />
              Add Files
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => setNewFileOpen(true)}
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] disabled:opacity-60 cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <FilePlusIcon className="w-4 h-4" />
              New File
            </button>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => {
                setNewFolderDraft('');
                setNewFolderOpen(true);
              }}
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] disabled:opacity-60 cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <FolderPlusIcon className="w-4 h-4" />
              <span className="hidden sm:inline">New Folder</span>
            </button>
            {(activeFiles.length > 0 || manifest.note) && (
              <button
                type="button"
                disabled={actionBusy || zipBusy}
                onClick={() => void handleDownloadAllZip()}
                className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] disabled:opacity-60 cursor-pointer"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <DownloadIcon className="w-4 h-4" />
                <span>{zipBusy ? 'Packing...' : 'Download All'}</span>
              </button>
            )}
            {!manifest.note && !editingNote && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setNoteDraft('');
                  setEditingNote(true);
                }}
                className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] disabled:opacity-60 cursor-pointer"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              >
                <FileTextIcon className="w-4 h-4" />
                Add Text
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSubView('logs');
                window.history.pushState(null, '', `/v/${encodeURIComponent(vaultId)}/logs`);
              }}
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <HistoryIcon className="w-4 h-4" />
              <span className="hidden sm:inline">Logs</span>
            </button>
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-secondary)',
              }}
            >
              <ShareIcon className="w-4 h-4" />
              Share
            </button>
            <button
              type="button"
              onClick={lockVault}
              aria-keyshortcuts="Control+Shift+L Meta+Shift+L"
              title="Lock vault (Ctrl/Cmd+Shift+L)"
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <LockIcon className="w-4 h-4" />
              Lock Vault
            </button>
          </div>
        </div>
      </section>

      {/* Decrypted Pasted Text (shown directly on decrypt without file preview) */}
      {(manifest.note || editingNote) && (
        <section
          aria-label="Encrypted text"
          className="radius-token border p-5 sm:p-6 space-y-4 handoff-in"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <FileTextIcon className="w-4 h-4 opacity-80" />
              <span>Encrypted text</span>
            </h2>
            {!editingNote && manifest.note && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyNote()}
                  className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] radius-token border text-xs font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
                  style={{
                    borderColor: noteCopied ? 'var(--status-success)' : 'var(--border-hairline)',
                    color: noteCopied ? 'var(--status-success)' : 'var(--text-primary)',
                  }}
                >
                  {noteCopied ? <CheckIcon className="w-3.5 h-3.5 check-pop" /> : <CopyIcon className="w-3.5 h-3.5" />}
                  <TextMorph text={noteCopied ? 'Copied' : 'Copy'} />
                </button>
                <button
                  type="button"
                  onClick={handleDownloadNote}
                  className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] radius-token border text-xs font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <DownloadIcon className="w-3.5 h-3.5" />
                  <span>.txt</span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => {
                    setNoteDraft(manifest.note ?? '');
                    setEditingNote(true);
                  }}
                  className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] radius-token border text-xs font-medium hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <PencilIcon className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              </div>
            )}
          </div>

          {editingNote ? (
            <div className="space-y-3">
              <textarea
                rows={5}
                maxLength={MAX_NOTE_CHARS}
                value={noteDraft}
                disabled={actionBusy}
                autoFocus
                onChange={(e) => setNoteDraft(e.target.value)}
                placeholder="Paste or type text to store encrypted inside this vault..."
                className="w-full px-3.5 py-3 radius-token border text-sm font-mono-tabular resize-y"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--accent-primary)',
                  color: 'var(--text-primary)',
                }}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                  {noteDraft.length.toLocaleString()} / {MAX_NOTE_CHARS.toLocaleString()}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setEditingNote(false)}
                    className="btn-transition px-3 min-h-[44px] radius-token border text-xs font-medium"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleSaveNote()}
                    className="btn-transition px-4 min-h-[44px] radius-token text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      color: 'var(--accent-fg)',
                    }}
                  >
                    {actionBusy ? 'Saving...' : 'Save Text'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <pre
              className="font-mono-tabular text-sm leading-relaxed whitespace-pre-wrap break-words overflow-x-auto max-h-[55vh] overflow-y-auto p-3.5 radius-token border"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {manifest.note}
            </pre>
          )}
        </section>
      )}

      {/* Conflict Banner */}
      {conflictDetected && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 radius-token border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--status-warning)',
          }}
        >
          <div className="space-y-3">
            <p className="text-sm" style={{ color: 'var(--status-warning)' }}>
              This vault was updated from another device. Reload to fetch the latest file list before saving changes.
            </p>
            {turnstileSiteKey && (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                onToken={handleTurnstileToken}
                resetKey={turnstileResetKey}
              />
            )}
          </div>
          <button
            type="button"
            onClick={() => void reloadLatestManifest()}
            disabled={actionBusy}
            className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] radius-token border text-xs font-medium whitespace-nowrap"
            style={{ borderColor: 'var(--status-warning)', color: 'var(--text-primary)' }}
          >
            <RefreshIcon className="w-3.5 h-3.5" />
            Reload latest
          </button>
        </div>
      )}

      {/* Filter, Sort & View Toggle Bar */}
      <section
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-6 border-t"
        style={{ borderColor: 'var(--border-hairline)' }}
      >
        <div className="relative flex-1 max-w-sm">
          <SearchIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none opacity-60" />
          <input
            ref={searchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && searchQuery) {
                setSearchQuery('');
              }
            }}
            placeholder="Filter by name or type  (/)"
            aria-label="Filter files"
            aria-keyshortcuts="/"
            className="w-full pl-9 pr-3 min-h-[44px] radius-token border text-sm"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="sort-select" className="sr-only">
            Sort files
          </label>
          <select
            id="sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="pl-3 pr-9 min-h-[44px] radius-token border text-sm cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <option value="name">Sort: Name</option>
            <option value="size">Sort: Size</option>
            <option value="date">Sort: Date</option>
          </select>

          <div
            role="group"
            aria-label="Layout view"
            className="inline-flex items-center radius-token border overflow-hidden"
            style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
          >
            <button
              type="button"
              onClick={() => setViewMode('folder')}
              aria-pressed={viewMode === 'folder'}
              aria-label="Folder grid view"
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: viewMode === 'folder' ? 'var(--bg-subtle)' : 'transparent',
                color: viewMode === 'folder' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <LayoutGridIcon className="w-3.5 h-3.5" />
              <span>Folder</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              aria-label="List view"
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] text-xs font-medium border-l cursor-pointer"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: viewMode === 'list' ? 'var(--bg-subtle)' : 'transparent',
                color: viewMode === 'list' ? 'var(--text-primary)' : 'var(--text-secondary)',
              }}
            >
              <ListIcon className="w-3.5 h-3.5" />
              <span>List</span>
            </button>
          </div>
        </div>
      </section>

      {statusMessage && (
        <p aria-live="polite" className="text-xs -mt-4" style={{ color: 'var(--text-muted)' }}>
          {statusMessage}
        </p>
      )}

      {workspaceError && (
        <p className="text-sm" role="alert" style={{ color: 'var(--status-danger)' }}>
          {workspaceError}
        </p>
      )}

      {/* Tabs & Folder Breadcrumbs */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 min-w-0">
            <div
              role="tablist"
              aria-label="Vault sections"
              className="inline-flex items-center radius-token border overflow-hidden shrink-0"
              style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-surface)' }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={workspaceTab === 'files'}
                onClick={() => setWorkspaceTab('files')}
                className="btn-transition inline-flex items-center gap-2 px-3.5 min-h-[44px] text-xs font-medium cursor-pointer"
                style={{
                  backgroundColor: workspaceTab === 'files' ? 'var(--bg-subtle)' : 'transparent',
                  color: workspaceTab === 'files' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <FolderIcon className="w-3.5 h-3.5" />
                <span>Files</span>
                <span className="font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                  {activeFiles.length}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={workspaceTab === 'trash'}
                onClick={() => setWorkspaceTab('trash')}
                className="btn-transition inline-flex items-center gap-2 px-3.5 min-h-[44px] text-xs font-medium border-l cursor-pointer"
                style={{
                  borderColor: 'var(--border-hairline)',
                  backgroundColor: workspaceTab === 'trash' ? 'var(--bg-subtle)' : 'transparent',
                  color: workspaceTab === 'trash' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                <TrashIcon className="w-3.5 h-3.5" />
                <span>Recently Deleted</span>
                {trashedFiles.length > 0 && (
                  <span className="font-mono-tabular" style={{ color: 'var(--status-warning)' }}>
                    {trashedFiles.length}
                  </span>
                )}
              </button>
            </div>

            {/* Clickable Folder Breadcrumbs */}
            {workspaceTab === 'files' && !isFilteringGlobally && (
              <nav aria-label="Folder breadcrumbs" className="text-xs min-w-0">
                <ol className="flex flex-wrap items-center gap-x-1 gap-y-1 font-mono-tabular">
                  <li>
                    <button
                      type="button"
                      aria-current={currentFolder === '' ? 'page' : undefined}
                      onClick={() => setCurrentFolder('')}
                      className={`btn-transition inline-flex items-center gap-1.5 px-2.5 min-h-[40px] radius-token cursor-pointer hover:bg-[var(--bg-subtle)] ${
                        currentFolder === '' ? 'font-semibold' : ''
                      }`}
                      style={{
                        color: currentFolder === '' ? 'var(--text-primary)' : 'var(--text-secondary)',
                      }}
                    >
                      <FolderOpenIcon className="w-3.5 h-3.5" />
                      <span>Root</span>
                    </button>
                  </li>
                  {folderBreadcrumbs.map((crumb, idx) => {
                    const isLast = idx === folderBreadcrumbs.length - 1;
                    return (
                      <li key={crumb.path} className="inline-flex items-center gap-1">
                        <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
                          /
                        </span>
                        <button
                          type="button"
                          aria-current={isLast ? 'page' : undefined}
                          onClick={() => setCurrentFolder(crumb.path)}
                          className={`btn-transition px-2.5 min-h-[40px] radius-token cursor-pointer hover:bg-[var(--bg-subtle)] ${
                            isLast ? 'font-semibold' : ''
                          }`}
                          style={{
                            color: isLast ? 'var(--text-primary)' : 'var(--text-secondary)',
                          }}
                        >
                          {crumb.label}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </nav>
            )}
          </div>

          {workspaceTab === 'trash' && trashedFiles.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={actionBusy}
              onClick={() => setEmptyTrashOpen(true)}
              className="border-[var(--status-danger)]/45 text-[var(--status-danger)] hover:bg-[var(--status-danger)]/8"
            >
              Empty Recently Deleted
            </Button>
          )}
        </div>

        {/* Inline New Folder input */}
        {newFolderOpen && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateFolder();
            }}
            className="flex flex-wrap items-center gap-2 p-3 radius-token border content-reveal"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <FolderPlusIcon className="w-4 h-4 shrink-0" />
            <Input
              type="text"
              autoFocus
              value={newFolderDraft}
              onChange={(e) => setNewFolderDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setNewFolderOpen(false);
              }}
              placeholder={
                currentFolder ? 'Subfolder name (e.g. drafts/v2)' : 'Folder name (e.g. docs/2027)'
              }
              aria-label="New folder name"
              className="flex-1 min-w-[200px] font-mono-tabular text-xs"
            />
            <Button type="submit" size="sm" disabled={actionBusy || !newFolderDraft.trim()}>
              Create Folder
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => setNewFolderOpen(false)}>
              Cancel
            </Button>
          </form>
        )}
      </section>

      {workspaceTab === 'files' && activeFiles.length > 1 && (
        <div
          role="group"
          aria-label="Filter by file category"
          className="flex flex-wrap items-center gap-2 -mt-2"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'images', label: 'Images' },
              { id: 'docs', label: 'Docs' },
              { id: 'media', label: 'Media' },
              { id: 'other', label: 'Other' },
            ] as const
          )
            .filter((chip) => chip.id === 'all' || categoryCounts[chip.id] > 0)
            .map((chip) => {
              const active = categoryFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategoryFilter(chip.id)}
                  className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[36px] radius-token border text-xs font-medium tabular-nums cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                    borderColor: active ? 'var(--accent-primary)' : 'var(--border-hairline)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  <span>{chip.label}</span>
                  <span style={{ color: 'var(--text-muted)' }}>{categoryCounts[chip.id]}</span>
                </button>
              );
            })}
        </div>
      )}

      {/* Recently Deleted 30-Day View */}
      {workspaceTab === 'trash' ? (
        <section className="space-y-4 content-reveal">
          <p className="text-xs max-w-[68ch]" style={{ color: 'var(--text-secondary)' }}>
            Deleted files stay recoverable for 30 days inside your encrypted manifest before being permanently purged.
          </p>
          {trashedFiles.length === 0 ? (
            <div
              className="py-12 px-6 border-t border-b text-sm"
              style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
            >
              Recently Deleted is empty.
            </div>
          ) : (
            <ul
              className="divide-y border radius-token"
              style={{
                borderColor: 'var(--border-hairline)',
                backgroundColor: 'var(--bg-surface)',
              }}
            >
              {trashedFiles.map((entry) => {
                const daysLeft = entry.deletedAt ? getTrashRemainingLabel(entry.deletedAt, nowMs) : '30 days left';
                return (
                  <li
                    key={entry.id}
                    className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    style={{ borderColor: 'var(--border-hairline)' }}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileTypeIcon
                          mimeType={entry.mimeType}
                          filename={entry.name}
                          className="w-4 h-4 shrink-0 opacity-70"
                        />
                        <span className="text-sm font-medium truncate">{entry.name}</span>
                      </div>
                      <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                        {entry.folder ? `/${entry.folder}` : 'Root'} · {formatBytes(entry.size)} ·{' '}
                        <span style={{ color: 'var(--status-warning)' }}>{daysLeft}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => void handleRestoreFile(entry)}
                      >
                        <RotateCcwIcon className="w-3.5 h-3.5" />
                        <span>Restore</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={actionBusy}
                        onClick={() => setDeleteFileTarget(entry)}
                        aria-label={`Permanently delete ${entry.name}`}
                        style={{ color: 'var(--status-danger)' }}
                      >
                        <TrashIcon className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Delete Now</span>
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        /* Active Folders & Files Section */
        <section className="space-y-6">
          {/* Subfolders */}
          {visibleSubfolders.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-[11px] uppercase tracking-wider font-medium" style={{ color: 'var(--text-muted)' }}>
                Folders
              </p>
              <div
                className={
                  viewMode === 'folder'
                    ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5'
                    : 'divide-y border-t border-b'
                }
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {visibleSubfolders.map((sub) => (
                  <button
                    key={sub.path}
                    type="button"
                    onClick={() => setCurrentFolder(sub.path)}
                    className={
                      viewMode === 'folder'
                        ? 'interactive-card radius-token border px-4 py-3 flex items-center gap-3 text-left cursor-pointer'
                        : 'interactive-row w-full px-2 py-2.5 flex items-center justify-between gap-3 text-left cursor-pointer min-h-[48px]'
                    }
                    style={{
                      backgroundColor: viewMode === 'folder' ? 'var(--bg-surface)' : 'transparent',
                      borderColor: 'var(--border-hairline)',
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <FolderIcon className="w-4 h-4 shrink-0" />
                      <span className="text-sm font-semibold truncate">{sub.name}</span>
                    </div>
                    <span className="text-xs font-mono-tabular whitespace-nowrap ml-auto shrink-0" style={{ color: 'var(--text-muted)' }}>
                      <OdometerValue value={sub.fileCount} /> {sub.fileCount === 1 ? 'item' : 'items'}
                      {sub.totalBytes > 0 ? ` · ${formatBytes(sub.totalBytes)}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Files */}
          {filteredFiles.length === 0 ? (
            visibleSubfolders.length === 0 ? (
              <div
                className="py-14 px-6 border-t border-b text-left space-y-3"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                <p className="text-sm font-medium">
                  {activeFiles.length === 0
                    ? 'This vault has no files yet.'
                    : isFilteringGlobally
                      ? 'No files match your filter.'
                      : 'This folder is empty.'}
                </p>
                <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                  {isFilteringGlobally
                    ? 'Clear the search field or category filter to show all files.'
                    : 'Upload files or create a new text/code file inside this folder.'}
                </p>
                {!isFilteringGlobally && (
                  <div className="pt-1 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => addInputRef.current?.click()}
                      className="btn-transition px-4 min-h-[44px] radius-token border text-sm font-medium cursor-pointer"
                      style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}
                    >
                      Add Files
                    </button>
                    <button
                      type="button"
                      onClick={() => setNewFileOpen(true)}
                      className="btn-transition px-4 min-h-[44px] radius-token border text-sm font-medium cursor-pointer"
                      style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                    >
                      New File
                    </button>
                  </div>
                )}
              </div>
            ) : null
          ) : viewMode === 'folder' ? (
            /* Upgraded Folder Grid View */
            <div className="space-y-2.5">
              {visibleSubfolders.length > 0 && (
                <p className="text-[11px] uppercase tracking-wider font-medium" style={{ color: 'var(--text-muted)' }}>
                  Files
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filteredFiles.map((entry) => {
                  const isCollapsing = collapsingIds.has(entry.id);
                  return (
                    <article
                      key={entry.id}
                      className={`interactive-card radius-token border p-4 flex flex-col justify-between gap-4 ${
                        isCollapsing ? 'row-collapsing' : ''
                      }`}
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border-hairline)',
                      }}
                    >
                      <div className="space-y-3 min-w-0">
                        <div className="flex items-start justify-between gap-3">
                          <span
                            className="w-10 h-10 radius-token border flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-hairline)',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <FileTypeIcon
                              mimeType={entry.mimeType}
                              filename={entry.name}
                              className="w-5 h-5"
                            />
                          </span>
                          <span
                            className="text-[11px] font-mono-tabular px-2 py-0.5 radius-token border shrink-0"
                            style={{
                              backgroundColor: 'var(--bg-subtle)',
                              borderColor: 'var(--border-hairline)',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {getShortMimeLabel(entry.mimeType, entry.name)}
                          </span>
                        </div>

                        {renamingId === entry.id ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={renameDraft}
                              maxLength={255}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void handleRenameConfirm(entry.id);
                                if (e.key === 'Escape') setRenamingId(null);
                              }}
                              autoFocus
                              className="w-full px-2.5 min-h-[44px] radius-token border text-sm"
                              style={{
                                backgroundColor: 'var(--bg-canvas)',
                                borderColor: 'var(--accent-primary)',
                                color: 'var(--text-primary)',
                              }}
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleRenameConfirm(entry.id)}
                                className="btn-transition px-3 min-h-[44px] radius-token text-xs font-medium cursor-pointer"
                                style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-fg)' }}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setRenamingId(null)}
                                className="btn-transition px-3 min-h-[44px] radius-token border text-xs cursor-pointer"
                                style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1 min-w-0">
                            <button
                              type="button"
                              onClick={() => void handlePreview(entry)}
                              className="w-full text-sm font-semibold text-left truncate block hover:underline min-h-[44px] cursor-pointer"
                              title={getFullFilePath(entry)}
                            >
                              {entry.name}
                            </button>
                            <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                              {formatBytes(entry.size)}
                              <span className="mx-1.5" aria-hidden="true">
                                ·
                              </span>
                              <span className="tabular-nums">{formatDate(entry.uploadedAt)}</span>
                              {isFilteringGlobally && entry.folder && (
                                <>
                                  <span className="mx-1.5" aria-hidden="true">·</span>
                                  <span>/{entry.folder}</span>
                                </>
                              )}
                            </p>
                          </div>
                        )}
                      </div>

                      <div
                        className="flex flex-wrap items-center justify-between gap-1 pt-2 border-t -mx-1"
                        style={{ borderColor: 'var(--border-hairline)' }}
                      >
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => void handlePreview(entry)}
                            aria-label={`Preview ${entry.name}`}
                            className="btn-transition px-2.5 min-h-[40px] radius-token text-xs font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownload(entry)}
                            aria-label={`Download ${entry.name}`}
                            className="btn-transition inline-flex items-center justify-center min-w-[40px] min-h-[40px] radius-token hover:bg-[var(--bg-subtle)] cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <DownloadIcon className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => setMoveFileTarget(entry)}
                            disabled={actionBusy}
                            aria-label={`Move ${entry.name}`}
                            title="Move to folder"
                            className="btn-transition inline-flex items-center justify-center min-w-[38px] min-h-[40px] radius-token hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <FolderInputIcon className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(entry.id);
                              setRenameDraft(entry.name);
                            }}
                            disabled={actionBusy}
                            className="btn-transition px-2 min-h-[40px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              replaceTargetIdRef.current = entry.id;
                              replaceInputRef.current?.click();
                            }}
                            disabled={actionBusy}
                            className="btn-transition px-2 min-h-[40px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSoftDeleteFile(entry)}
                            disabled={actionBusy}
                            aria-label={`Move ${entry.name} to Recently Deleted`}
                            className="btn-transition inline-flex items-center justify-center min-w-[40px] min-h-[40px] radius-token hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                            style={{ color: 'var(--status-danger)' }}
                          >
                            <TrashIcon className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            <>
              {/* Mobile stacked file list with native CSS swipe-to-reveal actions */}
              <ul
                className="md:hidden divide-y border-t border-b overflow-hidden"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {filteredFiles.map((entry, idx) => {
                  const isCollapsing = collapsingIds.has(entry.id);
                  const swipeActions: SwipeActionItem[] = [
                    {
                      id: 'move',
                      label: 'Move',
                      ariaLabel: `Move ${entry.name}`,
                      icon: <FolderInputIcon className="w-4 h-4" />,
                      onClick: () => setMoveFileTarget(entry),
                    },
                    {
                      id: 'download',
                      label: 'Save',
                      ariaLabel: `Download ${entry.name}`,
                      icon: <DownloadIcon className="w-4 h-4" />,
                      onClick: () => void handleDownload(entry),
                    },
                    {
                      id: 'delete',
                      label: 'Delete',
                      ariaLabel: `Delete ${entry.name}`,
                      icon: <TrashIcon className="w-4 h-4" />,
                      tone: 'danger',
                      onClick: () => void handleSoftDeleteFile(entry),
                    },
                  ];
                  return (
                    <li
                      key={entry.id}
                      className={`delete-collapse-wrapper ${isCollapsing ? 'is-collapsing' : ''}`}
                      style={{ borderColor: 'var(--border-hairline)' }}
                    >
                      <div>
                        <SwipeActionRow actions={swipeActions} showHint={idx === 0}>
                          <div className="py-3.5 pr-4 space-y-2">
                            {renamingId === entry.id ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={renameDraft}
                                  maxLength={255}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') void handleRenameConfirm(entry.id);
                                    if (e.key === 'Escape') setRenamingId(null);
                                  }}
                                  autoFocus
                                  className="px-2.5 min-h-[44px] flex-1 min-w-[160px] radius-token border text-sm"
                                  style={{
                                    backgroundColor: 'var(--bg-canvas)',
                                    borderColor: 'var(--accent-primary)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleRenameConfirm(entry.id)}
                                  className="btn-transition px-3 min-h-[44px] radius-token text-xs font-medium cursor-pointer"
                                  style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-fg)' }}
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRenamingId(null)}
                                  className="btn-transition px-3 min-h-[44px] radius-token border text-xs cursor-pointer"
                                  style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handlePreview(entry)}
                                className="w-full text-sm font-medium inline-flex items-center gap-2.5 text-left min-h-[44px] min-w-0 hover:underline cursor-pointer"
                              >
                                <FileTypeIcon
                                  mimeType={entry.mimeType}
                                  filename={entry.name}
                                  className="w-4 h-4 shrink-0 opacity-75"
                                />
                                <span className="truncate">{entry.name}</span>
                              </button>
                            )}

                            <div
                              className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono-tabular"
                              style={{ color: 'var(--text-secondary)' }}
                            >
                              <span>{getShortMimeLabel(entry.mimeType, entry.name)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatBytes(entry.size)}</span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">{formatDate(entry.uploadedAt)}</span>
                            </div>

                            <div className="flex flex-wrap items-center gap-1 pt-0.5 -ml-2">
                              <button
                                type="button"
                                onClick={() => void handlePreview(entry)}
                                aria-label={`Preview ${entry.name}`}
                                className="btn-transition px-2.5 min-h-[44px] radius-token text-xs font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => setMoveFileTarget(entry)}
                                disabled={actionBusy}
                                className="btn-transition px-2.5 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Move
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(entry.id);
                                  setRenameDraft(entry.name);
                                }}
                                disabled={actionBusy}
                                className="btn-transition px-2.5 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSoftDeleteFile(entry)}
                                disabled={actionBusy}
                                aria-label={`Delete ${entry.name}`}
                                className="btn-transition inline-flex items-center justify-center min-w-[44px] min-h-[44px] radius-token hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                                style={{ color: 'var(--status-danger)' }}
                              >
                                <TrashIcon className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </SwipeActionRow>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {/* Desktop table: crisp aligned columns */}
              <div className="hidden md:block border-t border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      className="border-b text-xs font-medium"
                      style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                    >
                      <th className="py-3 pr-4 font-medium">Name</th>
                      <th className="py-3 px-4 font-medium whitespace-nowrap">Type</th>
                      <th className="py-3 px-4 font-medium text-right whitespace-nowrap">Size</th>
                      <th className="py-3 px-4 font-medium whitespace-nowrap">Uploaded</th>
                      <th className="py-3 pl-4 font-medium text-right whitespace-nowrap">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--border-hairline)' }}>
                    {filteredFiles.map((entry) => {
                      const isCollapsing = collapsingIds.has(entry.id);
                      return (
                        <tr
                          key={entry.id}
                          className={`interactive-row ${isCollapsing ? 'row-collapsing' : ''}`}
                          style={{ borderColor: 'var(--border-hairline)' }}
                        >
                          <td className="py-2.5 pr-4 min-w-[180px] max-w-[340px]">
                            {renamingId === entry.id ? (
                              <div className="flex items-center gap-2">
                                <input
                                  type="text"
                                  value={renameDraft}
                                  maxLength={255}
                                  onChange={(e) => setRenameDraft(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') void handleRenameConfirm(entry.id);
                                    if (e.key === 'Escape') setRenamingId(null);
                                  }}
                                  autoFocus
                                  className="px-2.5 min-h-[44px] flex-1 min-w-0 radius-token border text-sm"
                                  style={{
                                    backgroundColor: 'var(--bg-canvas)',
                                    borderColor: 'var(--accent-primary)',
                                    color: 'var(--text-primary)',
                                  }}
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleRenameConfirm(entry.id)}
                                  className="btn-transition px-2.5 min-h-[44px] radius-token text-xs font-medium cursor-pointer"
                                  style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-fg)' }}
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setRenamingId(null)}
                                  className="btn-transition px-2.5 min-h-[44px] radius-token border text-xs cursor-pointer"
                                  style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => void handlePreview(entry)}
                                className="text-sm font-medium inline-flex items-center gap-2.5 truncate max-w-full text-left hover:underline min-h-[44px] cursor-pointer"
                                title={getFullFilePath(entry)}
                              >
                                <FileTypeIcon
                                  mimeType={entry.mimeType}
                                  filename={entry.name}
                                  className="w-4 h-4 shrink-0 opacity-75"
                                />
                                <span className="truncate">{entry.name}</span>
                                {isFilteringGlobally && entry.folder && (
                                  <span
                                    className="text-[11px] font-mono-tabular shrink-0"
                                    style={{ color: 'var(--text-muted)' }}
                                  >
                                    /{entry.folder}
                                  </span>
                                )}
                              </button>
                            )}
                          </td>
                          <td
                            className="py-3.5 px-4 text-xs font-mono-tabular whitespace-nowrap"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {getShortMimeLabel(entry.mimeType, entry.name)}
                          </td>
                          <td
                            className="py-3.5 px-4 text-xs font-mono-tabular text-right whitespace-nowrap"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {formatBytes(entry.size)}
                          </td>
                          <td
                            className="py-3.5 px-4 text-xs tabular-nums whitespace-nowrap"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {formatDate(entry.uploadedAt)}
                          </td>
                          <td className="py-3.5 pl-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handlePreview(entry)}
                                aria-label={`Preview ${entry.name}`}
                                className="btn-transition px-2.5 min-h-[40px] radius-token text-xs font-medium hover:bg-[var(--bg-subtle)] cursor-pointer"
                                style={{ color: 'var(--text-primary)' }}
                              >
                                Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownload(entry)}
                                aria-label={`Download ${entry.name}`}
                                className="btn-transition inline-flex items-center justify-center min-w-[40px] min-h-[40px] radius-token hover:bg-[var(--bg-subtle)] cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                <DownloadIcon className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setMoveFileTarget(entry)}
                                disabled={actionBusy}
                                aria-label={`Move ${entry.name}`}
                                title="Move to folder"
                                className="btn-transition px-2.5 min-h-[40px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Move
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setRenamingId(entry.id);
                                  setRenameDraft(entry.name);
                                }}
                                disabled={actionBusy}
                                className="btn-transition px-2.5 min-h-[40px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Rename
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  replaceTargetIdRef.current = entry.id;
                                  replaceInputRef.current?.click();
                                }}
                                disabled={actionBusy}
                                className="btn-transition px-2.5 min-h-[40px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                                style={{ color: 'var(--text-secondary)' }}
                              >
                                Replace
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSoftDeleteFile(entry)}
                                disabled={actionBusy}
                                aria-label={`Delete ${entry.name}`}
                                className="btn-transition inline-flex items-center justify-center min-w-[40px] min-h-[40px] radius-token hover:bg-[var(--bg-subtle)] disabled:opacity-50 cursor-pointer"
                                style={{ color: 'var(--status-danger)' }}
                              >
                                <TrashIcon className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {/* Danger / Report Footer Row */}
      <section className="flex flex-wrap items-center justify-between gap-4 pt-2 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => setReportOpen(true)}
            className="btn-transition inline-flex items-center gap-1.5 hover:underline min-h-[44px] cursor-pointer"
            style={{ color: 'var(--text-muted)' }}
          >
            <FlagIcon className="w-3.5 h-3.5" />
            <span>Report vault</span>
          </button>
          <span className="font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
            Expires {formatExactDateTime(meta.expiresAt)}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={actionBusy}
          onClick={() => setDeleteVaultOpen(true)}
          className="min-h-[44px] border-[var(--status-danger)]/45 text-[var(--status-danger)] hover:border-[var(--status-danger)] hover:bg-[var(--status-danger)]/8"
        >
          <TrashIcon className="w-3.5 h-3.5" />
          <span>Delete Vault</span>
        </Button>
      </section>

      <PreviewModal
        preview={preview}
        loading={previewLoading}
        error={previewError}
        onClose={closePreview}
        onDownload={(entry) => void handleDownload(entry)}
        hasPrev={previewIndex > 0}
        hasNext={previewIndex >= 0 && previewIndex < filteredFiles.length - 1}
        positionLabel={
          previewIndex >= 0 ? `${previewIndex + 1} / ${filteredFiles.length}` : undefined
        }
        onPrev={() => {
          if (previewIndex > 0) void handlePreview(filteredFiles[previewIndex - 1]);
        }}
        onNext={() => {
          if (previewIndex >= 0 && previewIndex < filteredFiles.length - 1) {
            void handlePreview(filteredFiles[previewIndex + 1]);
          }
        }}
      />

      <NewFileModal
        open={newFileOpen}
        currentFolder={currentFolder}
        busy={actionBusy}
        onClose={() => setNewFileOpen(false)}
        onCreate={handleCreateNewFile}
      />

      <MoveFileModal
        file={moveFileTarget}
        folders={allFolders}
        busy={actionBusy}
        onClose={() => setMoveFileTarget(null)}
        onMove={handleMoveFile}
      />

      <VaultCreatedModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        vaultId={vaultId}
        expiresAt={meta.expiresAt}
        title="Share vault link"
        onCopied={() => {
          logAccountEvent({ action: 'link_copied', vaultId });
        }}
      />

      <ReportModal open={reportOpen} onClose={() => setReportOpen(false)} vaultId={vaultId} />

      <ConfirmModal
        open={Boolean(deleteFileTarget)}
        onClose={() => {
          if (!actionBusy) setDeleteFileTarget(null);
        }}
        onConfirm={() => void handleDeleteFileConfirm()}
        title="Permanently delete file?"
        description={
          deleteFileTarget
            ? `Permanently purge "${deleteFileTarget.name}" from this encrypted vault? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete Permanently"
        busy={actionBusy}
        destructive
      />

      <ConfirmModal
        open={emptyTrashOpen}
        onClose={() => {
          if (!actionBusy) setEmptyTrashOpen(false);
        }}
        onConfirm={() => void handleEmptyTrashConfirm()}
        title="Empty Recently Deleted?"
        description={`Permanently delete all ${trashedFiles.length} item${trashedFiles.length === 1 ? '' : 's'} in Recently Deleted? This cannot be undone.`}
        confirmLabel="Empty Trash"
        busy={actionBusy}
        destructive
      />

      <ConfirmModal
        open={deleteVaultOpen}
        onClose={() => {
          if (!actionBusy) setDeleteVaultOpen(false);
        }}
        onConfirm={() => void handleDeleteVaultConfirm()}
        title="Delete vault permanently?"
        description={`This will permanently delete "${manifest.vaultName}" (${vaultId}) and all encrypted files inside it. This action cannot be undone.`}
        confirmLabel="Delete Vault"
        busy={actionBusy}
        destructive
      />

      <ToastViewport toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
