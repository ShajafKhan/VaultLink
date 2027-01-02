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
  FileTextIcon,
  FileTypeIcon,
  FlagIcon,
  FolderOpenIcon,
  LayoutGridIcon,
  ListIcon,
  LockIcon,
  PencilIcon,
  RefreshIcon,
  SearchIcon,
  ShareIcon,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
} from '../components/Icons';
import { type ActivePreview, PreviewModal } from '../components/PreviewModal';
import { ReportModal } from '../components/ReportModal';
import { TurnstileWidget } from '../components/TurnstileWidget';
import { shouldInterceptLink } from '../components/Breadcrumb';
import { VaultCreatedModal } from '../components/VaultCreatedModal';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { ProgressButton } from '../components/ui/progress-button';
import { Skeleton } from '../components/ui/skeleton';
import {
  classifyFileCategory,
  type FileCategory,
  formatTimeRemaining,
} from '../lib/zip';

interface VaultPageProps {
  vaultId: string;
  onNavigate: (path: string) => void;
}

type SortKey = 'name' | 'size' | 'date';
type ViewMode = 'folder' | 'list';

function readInitialQuery(): { q: string; sort: SortKey; view: ViewMode } {
  const params = new URLSearchParams(window.location.search);
  const q = params.get('q') ?? '';
  const rawSort = params.get('sort');
  const sort: SortKey = rawSort === 'size' || rawSort === 'date' ? rawSort : 'name';
  const rawView = params.get('view');
  const view: ViewMode = rawView === 'list' ? 'list' : 'folder';
  return { q, sort, view };
}

export function VaultPage({ vaultId, onNavigate }: VaultPageProps) {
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
      const qs = params.toString();
      const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
      window.history.replaceState(null, '', nextUrl);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchQuery, sortBy, viewMode, manifest]);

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

      setSessionKey(encryptionKey);
      setEditTokenHex(derivedEdit);
      setManifest(decrypted);
      setManifestVersion(activeMeta.manifestVersion);
      setPassphrase('');
      setConflictDetected(false);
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
    const encrypted = await encryptManifest(sessionKey, nextManifest);
    try {
      const result = await commitManifest(vaultId, editTokenHex, {
        expectedVersion: manifestVersion,
        manifestIv: encrypted.ivBase64,
        committedFileIds,
        removedFileIds,
      });
      const uploadRes = await uploadEncryptedBlob(result.manifestUploadUrl, encrypted.ciphertext);
      const finalVersion = uploadRes.manifestVersion ?? result.manifestVersion;
      const finalTotalBytes = uploadRes.totalBytes ?? result.totalBytes;
      setManifest(nextManifest);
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
      const ok = await saveManifest({ ...manifest, vaultName: trimmed });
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
        });
        addedIds.push(fileId);
      }

      const nextManifest: VaultManifest = {
        ...manifest,
        version: 1,
        canary: CANARY_VALUE,
        vaultName: manifest.vaultName,
        files: [...manifest.files, ...addedEntries],
      };
      const ok = await saveManifest(nextManifest, addedIds);
      if (ok) {
        setStatusMessage(`Added ${addedEntries.length} file${addedEntries.length === 1 ? '' : 's'}.`);
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Unable to add files.');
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
            }
          : item
      );

      const ok = await saveManifest({ ...manifest, files: nextFiles }, [newId], [targetId]);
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
    const trimmed = sanitizeFilename(renameDraft);
    if (!renameDraft.trim()) {
      setRenamingId(null);
      return;
    }
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const nextFiles = manifest.files.map((f) => (f.id === fileId ? { ...f, name: trimmed } : f));
      const ok = await saveManifest({ ...manifest, files: nextFiles });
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

  async function handleDeleteFileConfirm() {
    if (!deleteFileTarget || !manifest || !editTokenHex || actionBusy) return;
    setActionBusy(true);
    setWorkspaceError(null);
    try {
      const targetId = deleteFileTarget.id;
      const targetName = deleteFileTarget.name;
      const nextFiles = manifest.files.filter((f) => f.id !== targetId);
      const ok = await saveManifest({ ...manifest, files: nextFiles }, [], [targetId]);
      if (ok) {
        setStatusMessage(`Deleted ${targetName}.`);
        setDeleteFileTarget(null);
      }
    } catch (err) {
      setWorkspaceError(err instanceof ApiError ? err.message : 'Failed to delete file.');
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
    if (manifest.files.length === 0 && !manifest.note) return;

    setZipBusy(true);
    setWorkspaceError(null);
    const totalItems = manifest.files.length + (manifest.note ? 1 : 0);
    let completed = 0;

    try {
      const archive: Record<string, Uint8Array> = {};
      const usedNames = new Set<string>();

      if (manifest.note) {
        usedNames.add('note.txt');
        archive['note.txt'] = new TextEncoder().encode(manifest.note);
        completed += 1;
      }

      for (const entry of manifest.files) {
        setStatusMessage(`Decrypting ${completed + 1}/${totalItems}: ${entry.name}...`);
        const plain = await decryptFileEntry(entry);
        const baseName = sanitizeFilename(entry.name);
        let entryName = baseName;
        let counter = 2;
        while (usedNames.has(entryName.toLowerCase())) {
          const dot = baseName.lastIndexOf('.');
          entryName =
            dot > 0
              ? `${baseName.slice(0, dot)} (${counter})${baseName.slice(dot)}`
              : `${baseName} (${counter})`;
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

  // Live countdown ticker for short-lived vaults (< 48h left)
  useEffect(() => {
    if (!meta) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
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

  const categoryCounts = useMemo(() => {
    const counts: Record<FileCategory, number> = { all: 0, images: 0, docs: 0, media: 0, other: 0 };
    if (!manifest) return counts;
    counts.all = manifest.files.length;
    for (const file of manifest.files) {
      counts[classifyFileCategory(file.mimeType, file.name)] += 1;
    }
    return counts;
  }, [manifest]);
  const filteredFiles = useMemo(() => {
    if (!manifest) return [];
    const query = searchQuery.trim().toLowerCase();
    const list = manifest.files.filter((f) => {
      if (categoryFilter !== 'all' && classifyFileCategory(f.mimeType, f.name) !== categoryFilter) {
        return false;
      }
      if (!query) return true;
      return f.name.toLowerCase().includes(query) || f.mimeType.toLowerCase().includes(query);
    });

    list.sort((a, b) => {
      if (sortBy === 'size') return b.size - a.size;
      if (sortBy === 'date') return Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt);
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [manifest, searchQuery, sortBy, categoryFilter]);

  const totalPlaintextBytes = useMemo(
    () => (manifest ? manifest.files.reduce((sum, f) => sum + f.size, 0) : 0),
    [manifest]
  );

  const storagePercent = Math.min(100, (totalPlaintextBytes / MAX_VAULT_BYTES) * 100);
  const liveCountdown = meta ? formatTimeRemaining(meta.expiresAt, nowMs) : null;

  // Loading skeleton matching layout geometry with shimmer handoff
  if (loadingMeta) {
    return (
      <div className="max-w-[480px] space-y-6" aria-busy="true">
        <p role="status" className="sr-only">
          Loading vault metadata...
        </p>
        <div className="space-y-2.5">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-48" />
        </div>
        <div className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-11 w-full" />
        </div>
        <Skeleton className="h-11 w-40" />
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
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="font-mono-tabular">{vaultId}</span>
            {meta && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {isNeverExpire(meta.expiresAt) ? 'Never expires' : `Expires ${formatDate(meta.expiresAt)}`}
                </span>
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

  // Screen 4: Decrypted Vault Workspace
  return (
    <div
      className="relative space-y-8 handoff-in"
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
          <p className="text-base font-semibold">Drop files to encrypt and add to this vault</p>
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
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-6">
        <div className="space-y-2 min-w-0">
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
                className="text-2xl font-semibold px-2.5 py-1 min-h-[44px] radius-token border"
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
                className="btn-transition px-3 min-h-[44px] radius-token text-xs font-medium"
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
                className="btn-transition px-3 min-h-[44px] radius-token border text-xs font-medium"
                style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
            </div>
          ) : (
            <h1 className="text-2xl sm:text-3xl font-semibold truncate flex items-center gap-2.5">
              <FolderOpenIcon className="w-6 h-6 shrink-0" />
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(manifest.vaultName);
                  setEditingTitle(true);
                }}
                className="text-left hover:underline focus-visible:outline-2 min-h-[44px] inline-flex items-center truncate"
                title="Click to rename folder"
              >
                {manifest.vaultName}
              </button>
            </h1>
          )}

          <div
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
            style={{ color: 'var(--text-secondary)' }}
          >
            <span className="font-mono-tabular">{vaultId}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {formatBytes(totalPlaintextBytes)} / {formatBytes(MAX_VAULT_BYTES)}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {manifest.files.length} file{manifest.files.length === 1 ? '' : 's'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {isNeverExpire(meta.expiresAt)
                ? 'Never expires'
                : (liveCountdown ?? `Expires ${formatDate(meta.expiresAt)}`)}
            </span>
          </div>

          <div
            className="h-1.5 w-full max-w-xs radius-token overflow-hidden mt-1"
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

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={actionBusy || zipBusy}
            onClick={() => addInputRef.current?.click()}
            className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token text-sm font-medium whitespace-nowrap disabled:opacity-60"
            style={{
              backgroundColor: 'var(--accent-primary)',
              color: 'var(--accent-fg)',
            }}
          >
            <UploadIcon className="w-4 h-4" />
            Add Files
          </button>
          {(manifest.files.length > 0 || manifest.note) && (
            <button
              type="button"
              disabled={actionBusy || zipBusy}
              onClick={() => void handleDownloadAllZip()}
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] disabled:opacity-60"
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
              className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)] disabled:opacity-60"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              <FileTextIcon className="w-4 h-4" />
              Add Text
            </button>
          )}
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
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
            className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-sm font-medium whitespace-nowrap hover:bg-[var(--bg-subtle)]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            <LockIcon className="w-4 h-4" />
            Lock Vault
          </button>
        </div>
      </section>

      {/* Decrypted Pasted Text (shown directly on decrypt without file preview) */}
      {(manifest.note || editingNote) && (
        <section
          aria-label="Encrypted text"
          className="radius-token border p-4 sm:p-5 space-y-3 handoff-in"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <FileTextIcon className="w-4 h-4" />
              <span>Encrypted text</span>
            </h2>
            {!editingNote && manifest.note && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyNote()}
                  className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] radius-token border text-xs font-medium hover:bg-[var(--bg-subtle)]"
                  style={{
                    borderColor: noteCopied ? 'var(--status-success)' : 'var(--border-hairline)',
                    color: noteCopied ? 'var(--status-success)' : 'var(--text-primary)',
                  }}
                >
                  {noteCopied ? <CheckIcon className="w-3.5 h-3.5 check-pop" /> : <CopyIcon className="w-3.5 h-3.5" />}
                  <span>{noteCopied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadNote}
                  className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] radius-token border text-xs font-medium hover:bg-[var(--bg-subtle)]"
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
                  className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] radius-token border text-xs font-medium hover:bg-[var(--bg-subtle)] disabled:opacity-50"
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
            className="px-3 min-h-[44px] radius-token border text-sm"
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
              className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] text-xs font-medium cursor-pointer"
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
              className="btn-transition inline-flex items-center gap-1.5 px-3 min-h-[44px] text-xs font-medium border-l cursor-pointer"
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

      {manifest.files.length > 1 && (
        <div
          role="group"
          aria-label="Filter by file category"
          className="flex flex-wrap items-center gap-2 -mt-4"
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

      {/* File Table */}
      <section>
        {filteredFiles.length === 0 ? (
          <div
            className="py-14 px-6 border-t border-b text-left space-y-3"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <p className="text-sm font-medium">
              {manifest.files.length === 0 ? 'This vault has no files yet.' : 'No files match your filter.'}
            </p>
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {manifest.files.length === 0
                ? 'Add files to encrypt and store them inside this folder.'
                : 'Clear the search field to show all encrypted files.'}
            </p>
            {manifest.files.length === 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => addInputRef.current?.click()}
                  className="btn-transition px-4 min-h-[44px] radius-token border text-sm font-medium"
                  style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-primary)' }}
                >
                  Add First File
                </button>
              </div>
            )}
          </div>
        ) : viewMode === 'folder' ? (
          /* Folder grid view layout */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredFiles.map((entry) => (
              <article
                key={entry.id}
                className="radius-token border p-4 flex flex-col justify-between gap-4 transition-colors duration-150 hover:border-[var(--text-muted)]"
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
                          className="btn-transition px-3 min-h-[44px] radius-token text-xs font-medium"
                          style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-fg)' }}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingId(null)}
                          className="btn-transition px-3 min-h-[44px] radius-token border text-xs"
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
                        className="w-full text-sm font-semibold text-left truncate block hover:underline min-h-[44px]"
                        title={entry.name}
                      >
                        {entry.name}
                      </button>
                      <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                        {formatBytes(entry.size)}
                        <span className="mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span className="tabular-nums">{formatDate(entry.uploadedAt)}</span>
                      </p>
                    </div>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-1 pt-2 border-t -mx-1"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void handlePreview(entry)}
                      aria-label={`Preview ${entry.name}`}
                      className="btn-transition px-2.5 min-h-[44px] radius-token text-xs font-medium hover:bg-[var(--bg-subtle)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownload(entry)}
                      aria-label={`Download ${entry.name}`}
                      className="btn-transition inline-flex items-center justify-center min-w-[44px] min-h-[44px] radius-token hover:bg-[var(--bg-subtle)]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <DownloadIcon className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(entry.id);
                        setRenameDraft(entry.name);
                      }}
                      disabled={actionBusy}
                      className="btn-transition px-2 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50"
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
                      className="btn-transition px-2 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteFileTarget(entry)}
                      disabled={actionBusy}
                      aria-label={`Delete ${entry.name}`}
                      className="btn-transition inline-flex items-center justify-center min-w-[44px] min-h-[44px] radius-token hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      style={{ color: 'var(--status-danger)' }}
                    >
                      <TrashIcon className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <>
            {/* Mobile stacked file list: zero horizontal scrolling */}
            <ul
              className="md:hidden divide-y border-t border-b"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {filteredFiles.map((entry) => (
                <li
                  key={entry.id}
                  className="py-3.5 space-y-2"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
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
                        className="btn-transition px-3 min-h-[44px] radius-token text-xs font-medium"
                        style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-fg)' }}
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setRenamingId(null)}
                        className="btn-transition px-3 min-h-[44px] radius-token border text-xs"
                        style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handlePreview(entry)}
                      className="w-full text-sm font-medium inline-flex items-center gap-2.5 text-left min-h-[44px] min-w-0 hover:underline"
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
                      className="btn-transition px-2.5 min-h-[44px] radius-token text-xs font-medium hover:bg-[var(--bg-subtle)]"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownload(entry)}
                      aria-label={`Download ${entry.name}`}
                      className="btn-transition inline-flex items-center gap-1.5 px-2.5 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)]"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      <DownloadIcon className="w-4 h-4" />
                      <span>Download</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingId(entry.id);
                        setRenameDraft(entry.name);
                      }}
                      disabled={actionBusy}
                      className="btn-transition px-2.5 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50"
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
                      className="btn-transition px-2.5 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      Replace
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteFileTarget(entry)}
                      disabled={actionBusy}
                      aria-label={`Delete ${entry.name}`}
                      className="btn-transition inline-flex items-center justify-center min-w-[44px] min-h-[44px] radius-token hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                      style={{ color: 'var(--status-danger)' }}
                    >
                      <TrashIcon className="w-4 h-4" />
                    </button>
                  </div>
                </li>
              ))}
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
                  {filteredFiles.map((entry) => (
                    <tr
                      key={entry.id}
                      className="hover:bg-[var(--bg-surface)]"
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
                              className="btn-transition px-2.5 min-h-[44px] radius-token text-xs font-medium"
                              style={{ backgroundColor: 'var(--accent-primary)', color: 'var(--accent-fg)' }}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingId(null)}
                              className="btn-transition px-2.5 min-h-[44px] radius-token border text-xs"
                              style={{ borderColor: 'var(--border-hairline)', color: 'var(--text-secondary)' }}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handlePreview(entry)}
                            className="text-sm font-medium inline-flex items-center gap-2.5 truncate max-w-full text-left hover:underline min-h-[44px]"
                          >
                            <FileTypeIcon
                              mimeType={entry.mimeType}
                              filename={entry.name}
                              className="w-4 h-4 shrink-0 opacity-75"
                            />
                            <span className="truncate">{entry.name}</span>
                          </button>
                        )}
                      </td>
                      <td
                        className="py-2.5 px-4 text-xs font-mono-tabular whitespace-nowrap"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {getShortMimeLabel(entry.mimeType, entry.name)}
                      </td>
                      <td
                        className="py-2.5 px-4 text-xs font-mono-tabular text-right whitespace-nowrap"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {formatBytes(entry.size)}
                      </td>
                      <td
                        className="py-2.5 px-4 text-xs tabular-nums whitespace-nowrap"
                        style={{ color: 'var(--text-secondary)' }}
                      >
                        {formatDate(entry.uploadedAt)}
                      </td>
                      <td className="py-2.5 pl-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handlePreview(entry)}
                            aria-label={`Preview ${entry.name}`}
                            className="btn-transition px-2.5 min-h-[44px] radius-token text-xs font-medium hover:bg-[var(--bg-subtle)]"
                            style={{ color: 'var(--text-primary)' }}
                          >
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownload(entry)}
                            aria-label={`Download ${entry.name}`}
                            className="btn-transition inline-flex items-center justify-center min-w-[44px] min-h-[44px] radius-token hover:bg-[var(--bg-subtle)]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <DownloadIcon className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(entry.id);
                              setRenameDraft(entry.name);
                            }}
                            disabled={actionBusy}
                            className="btn-transition px-2.5 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50"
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
                            className="btn-transition px-2.5 min-h-[44px] radius-token text-xs hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteFileTarget(entry)}
                            disabled={actionBusy}
                            aria-label={`Delete ${entry.name}`}
                            className="btn-transition inline-flex items-center justify-center min-w-[44px] min-h-[44px] radius-token hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                            style={{ color: 'var(--status-danger)' }}
                          >
                            <TrashIcon className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Danger / Report Footer Row */}
      <section className="flex flex-wrap items-center justify-between gap-4 pt-2 text-xs">
        <button
          type="button"
          onClick={() => setReportOpen(true)}
          className="btn-transition inline-flex items-center gap-1.5 hover:underline min-h-[44px]"
          style={{ color: 'var(--text-muted)' }}
        >
          <FlagIcon className="w-3.5 h-3.5" />
          <span>Report vault</span>
        </button>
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
      />

      <VaultCreatedModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        vaultId={vaultId}
        expiresAt={meta.expiresAt}
        title="Share vault link"
      />

      <ReportModal open={reportOpen} onClose={() => setReportOpen(false)} vaultId={vaultId} />

      <ConfirmModal
        open={Boolean(deleteFileTarget)}
        onClose={() => {
          if (!actionBusy) setDeleteFileTarget(null);
        }}
        onConfirm={() => void handleDeleteFileConfirm()}
        title="Delete file"
        description={
          deleteFileTarget
            ? `Permanently delete "${deleteFileTarget.name}" from this encrypted vault? This cannot be undone.`
            : ''
        }
        confirmLabel="Delete File"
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
    </div>
  );
}
