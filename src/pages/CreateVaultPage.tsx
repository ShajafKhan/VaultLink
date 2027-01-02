import { type ChangeEvent, type DragEvent, type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  commitManifest,
  createVault,
  deleteVault,
  getAppConfig,
  presignFileUpload,
  uploadEncryptedBlob,
} from '../api/client';
import {
  deriveVaultKeys,
  encryptBytes,
  encryptManifest,
  evaluatePassphraseStrength,
  formatBytes,
  generateSaltBase64,
  generateStrongPassphrase,
  sanitizeFilename,
  sanitizeMimeType,
} from '../crypto/engine';
import {
  ALLOWED_TTL_DAYS,
  allowedEmailSchema,
  CANARY_VALUE,
  CUSTOM_SLUG_MAX_LENGTH,
  CUSTOM_SLUG_MIN_LENGTH,
  customSlugSchema,
  DEFAULT_TTL_DAYS,
  formatAccessModeLabel,
  formatTtlLabel,
  GCM_TAG_OVERHEAD_BYTES,
  MAX_ALLOWED_EMAILS,
  MAX_CUSTOM_TTL_DAYS,
  MAX_FILE_BYTES,
  MAX_NOTE_CHARS,
  MAX_VAULT_BYTES,
  MIN_PASSPHRASE_LENGTH,
  slugifyFolderName,
  VAULT_ACCESS_MODES,
  type ManifestFileEntry,
  type TtlDays,
  type VaultAccessMode,
} from '../shared/schemas';
import {
  ClockIcon,
  CloseIcon,
  EyeIcon,
  EyeOffIcon,
  FileTextIcon,
  FileTypeIcon,
  FolderLockIcon,
  KeyIcon,
  LinkIcon,
  ShieldCheckIcon,
  UploadIcon,
} from '../components/Icons';
import { Breadcrumb, shouldInterceptLink } from '../components/Breadcrumb';
import { TurnstileWidget } from '../components/TurnstileWidget';
import { VaultCreatedModal } from '../components/VaultCreatedModal';
import { Badge } from '../components/ui/badge';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { ProgressButton } from '../components/ui/progress-button';
import { logAccountEvent } from '../lib/activityLog';
import { createVaultActivityEntry } from '../lib/vaultFs';
import { getRouteMeta } from '../shared/seo';

interface CreateVaultPageProps {
  isSignedIn?: boolean;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
}

interface QueuedFile {
  id: string;
  file: File;
}

const DEFAULT_FOLDER_NAME = 'Encrypted Folder';

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CreateVaultPage({ isSignedIn = false, onNavigate }: CreateVaultPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropzoneRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const expirySecretClicksRef = useRef<number[]>([]);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [vaultName, setVaultName] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [ttlDays, setTtlDays] = useState<TtlDays>(DEFAULT_TTL_DAYS);
  const [expiryMode, setExpiryMode] = useState<'preset' | 'custom' | 'never'>('preset');
  const [customExpiryInput, setCustomExpiryInput] = useState('');
  const [customExpiryError, setCustomExpiryError] = useState<string | null>(null);
  const [neverUnlockVisible, setNeverUnlockVisible] = useState(false);
  const [accessMode, setAccessMode] = useState<VaultAccessMode>('guest');
  const [allowedEmailsInput, setAllowedEmailsInput] = useState('');
  const [allowedEmailsError, setAllowedEmailsError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [justDropped, setJustDropped] = useState(false);

  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [fileError, setFileError] = useState<string | null>(null);
  const [slugError, setSlugError] = useState<string | null>(null);
  const [passphraseError, setPassphraseError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [progressDone, setProgressDone] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [createdVault, setCreatedVault] = useState<{ vaultId: string; expiresAt: string } | null>(null);

  useEffect(() => {
    let active = true;
    getAppConfig()
      .then((cfg) => {
        if (!active) return;
        setTurnstileSiteKey(cfg.turnstileEnabled && cfg.turnstileSiteKey ? cfg.turnstileSiteKey : null);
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

  const estimatedManifestOverhead = useMemo(() => {
    const encoder = new TextEncoder();
    const noteBytes = pastedText ? encoder.encode(pastedText).byteLength : 0;
    const nameBytes = encoder.encode(vaultName.trim() || DEFAULT_FOLDER_NAME).byteLength;
    const fileMetaBytes = queuedFiles.reduce(
      (sum, item) => sum + 140 + encoder.encode(item.file.name).byteLength,
      0
    );
    // Base JSON envelope + canary + version + GCM auth tag
    return 96 + nameBytes + noteBytes + fileMetaBytes + GCM_TAG_OVERHEAD_BYTES;
  }, [queuedFiles, pastedText, vaultName]);
  const totalQueuedBytes = queuedFiles.reduce(
    (sum, item) => sum + item.file.size + GCM_TAG_OVERHEAD_BYTES,
    estimatedManifestOverhead
  );
  const storagePercent = Math.min(100, (totalQueuedBytes / MAX_VAULT_BYTES) * 100);
  const remainingBytes = Math.max(0, MAX_VAULT_BYTES - totalQueuedBytes);
  const strength = evaluatePassphraseStrength(passphrase);

  const suggestedSlug = useMemo(() => {
    const raw = slugifyFolderName(vaultName);
    if (raw.length >= CUSTOM_SLUG_MIN_LENGTH) return raw;
    return 'team-docs';
  }, [vaultName]);

  const [previewHost, setPreviewHost] = useState('vaultlink-app.pages.dev');

  useEffect(() => {
    if (window.location.hostname !== 'vaultlink-app.pages.dev') {
      setPreviewHost(window.location.host);
    }
  }, []);

  const trimmedSlugPreview = customSlug.trim();
  const previewUrl = trimmedSlugPreview
    ? `${previewHost}/v/${trimmedSlugPreview}`
    : `Auto-generated ID (e.g. ${previewHost}/v/aB3xK9mP2q)`;

  function triggerDropFeedback() {
    setJustDropped(true);
    window.setTimeout(() => setJustDropped(false), 380);
  }

  function addFiles(incoming: FileList | File[]) {
    if (busy) return;
    const list = Array.from(incoming);
    if (list.length === 0) return;

    const accepted: QueuedFile[] = [];
    let runningTotal = totalQueuedBytes;
    const rejectedMessages: string[] = [];

    for (const file of list) {
      if (file.size === 0) {
        rejectedMessages.push(`"${file.name}" is empty and was skipped.`);
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        rejectedMessages.push(`"${file.name}" exceeds the 50 MB per-file limit.`);
        continue;
      }
      const encryptedSize = file.size + GCM_TAG_OVERHEAD_BYTES;
      if (runningTotal + encryptedSize > MAX_VAULT_BYTES) {
        rejectedMessages.push(`"${file.name}" exceeds the 250 MB vault storage limit.`);
        continue;
      }
      runningTotal += encryptedSize;
      accepted.push({ id: crypto.randomUUID(), file });
    }

    if (accepted.length > 0) {
      setQueuedFiles((prev) => [...prev, ...accepted]);
      triggerDropFeedback();
    }
    if (rejectedMessages.length === 1) {
      setFileError(rejectedMessages[0]);
    } else if (rejectedMessages.length > 1) {
      setFileError(`${rejectedMessages.length} files skipped: ${rejectedMessages[0]}`);
    } else {
      setFileError(null);
    }
    setSubmitError(null);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files) {
      addFiles(e.target.files);
      e.target.value = '';
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragActive(false);
    if (busy) return;
    if (e.dataTransfer.files) {
      addFiles(e.dataTransfer.files);
    }
  }

  function removeFile(id: string) {
    if (busy) return;
    setQueuedFiles((prev) => prev.filter((item) => item.id !== id));
    setFileError(null);
  }

  function handleGeneratePassphrase() {
    const generated = generateStrongPassphrase(4);
    setPassphrase(generated);
    setShowPassphrase(true);
    setPassphraseError(null);
  }

  function validatePassphrase(value: string): boolean {
    if (value.length < MIN_PASSPHRASE_LENGTH) {
      setPassphraseError(`Enter at least ${MIN_PASSPHRASE_LENGTH} characters.`);
      return false;
    }
    setPassphraseError(null);
    return true;
  }

  function validateSlug(value: string): boolean {
    const trimmed = value.trim();
    if (!trimmed) {
      setSlugError(null);
      return true;
    }
    const parsed = customSlugSchema.safeParse(trimmed);
    if (!parsed.success) {
      setSlugError(parsed.error.issues[0]?.message ?? 'Invalid custom URL.');
      return false;
    }
    setSlugError(null);
    return true;
  }

  function applySuggestedSlug() {
    setCustomSlug(suggestedSlug);
    validateSlug(suggestedSlug);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;

    setSubmitError(null);
    setProgressDone(false);

    const validSlug = validateSlug(customSlug);
    const validPass = validatePassphrase(passphrase);
    const hasFiles = queuedFiles.length > 0;
    const hasNote = pastedText.trim().length > 0;
    const hasContent = hasFiles || hasNote;
    if (!hasContent) {
      setFileError('Add at least one file or paste text before creating a vault.');
    }

    let resolvedCustomExpiresAt: string | undefined;
    if (expiryMode === 'custom') {
      const parsedMs = customExpiryInput ? new Date(customExpiryInput).getTime() : Number.NaN;
      const nowMs = Date.now();
      const maxMs = nowMs + MAX_CUSTOM_TTL_DAYS * 24 * 60 * 60 * 1000;
      if (Number.isNaN(parsedMs)) {
        setCustomExpiryError('Choose a valid date and time.');
        document.getElementById('vault-custom-expiry-input')?.focus();
        return;
      }
      if (parsedMs < nowMs + 10 * 60 * 1000) {
        setCustomExpiryError('Expiration must be at least 10 minutes from now.');
        document.getElementById('vault-custom-expiry-input')?.focus();
        return;
      }
      if (parsedMs > maxMs) {
        setCustomExpiryError(`Custom expiration cannot exceed ${MAX_CUSTOM_TTL_DAYS} days from now.`);
        document.getElementById('vault-custom-expiry-input')?.focus();
        return;
      }
      setCustomExpiryError(null);
      resolvedCustomExpiresAt = new Date(parsedMs).toISOString();
    } else {
      setCustomExpiryError(null);
    }

    let parsedAllowedEmails: string[] = [];
    const effectiveAccessMode: VaultAccessMode = isSignedIn ? accessMode : 'guest';
    if (effectiveAccessMode === 'owner' && allowedEmailsInput.trim().length > 0) {
      const rawEmails = allowedEmailsInput
        .split(/[\s,;]+/)
        .map((e) => e.trim())
        .filter(Boolean);
      if (rawEmails.length > MAX_ALLOWED_EMAILS) {
        setAllowedEmailsError(`You can invite up to ${MAX_ALLOWED_EMAILS} email addresses.`);
        document.getElementById('vault-allowed-emails-input')?.focus();
        return;
      }
      const validated: string[] = [];
      for (const candidate of rawEmails) {
        const res = allowedEmailSchema.safeParse(candidate);
        if (!res.success) {
          setAllowedEmailsError(`Invalid email address: ${candidate}`);
          document.getElementById('vault-allowed-emails-input')?.focus();
          return;
        }
        validated.push(res.data);
      }
      parsedAllowedEmails = Array.from(new Set(validated));
    }
    setAllowedEmailsError(null);

    if (!validSlug) {
      document.getElementById('vault-slug-input')?.focus();
      return;
    }
    if (!validPass) {
      document.getElementById('vault-passphrase-input')?.focus();
      return;
    }
    if (!hasContent) {
      dropzoneRef.current?.focus();
      return;
    }

    if (turnstileSiteKey && !turnstileToken) {
      setSubmitError('Complete the bot verification check before creating a vault.');
      return;
    }

    setBusy(true);
    setProgressPct(8);
    setStatusMessage('Deriving keys locally...');

    let createdVaultId: string | null = null;
    let createdEditTokenHex: string | null = null;

    try {
      const salt = generateSaltBase64();
      const { encryptionKey, editTokenHex, editTokenHashHex } = await deriveVaultKeys(
        passphrase,
        salt
      );
      createdEditTokenHex = editTokenHex;

      const cleanVaultName = vaultName.trim() || DEFAULT_FOLDER_NAME;
      const trimmedSlug = customSlug.trim().toLowerCase();

      setProgressPct(20);
      setStatusMessage('Creating encrypted vault...');
      const initialManifest = {
        version: 1 as const,
        canary: CANARY_VALUE as typeof CANARY_VALUE,
        vaultName: cleanVaultName,
        ...(hasNote ? { note: pastedText } : {}),
        files: [] as ManifestFileEntry[],
      };
      const initialEncrypted = await encryptManifest(encryptionKey, initialManifest);

      const created = await createVault({
        salt,
        manifestIv: initialEncrypted.ivBase64,
        editTokenHash: editTokenHashHex,
        ...(expiryMode === 'never'
          ? { neverExpire: true }
          : expiryMode === 'custom' && resolvedCustomExpiresAt
            ? { expiresAt: resolvedCustomExpiresAt }
            : { ttlDays }),
        ...(effectiveAccessMode !== 'guest' ? { accessMode: effectiveAccessMode } : {}),
        ...(effectiveAccessMode === 'owner' && parsedAllowedEmails.length > 0
          ? { allowedEmails: parsedAllowedEmails }
          : {}),
        ...(trimmedSlug ? { customSlug: trimmedSlug } : {}),
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      createdVaultId = created.vaultId;

      await uploadEncryptedBlob(created.manifestUploadUrl, initialEncrypted.ciphertext);
      setProgressPct(30);

      const committedEntries: ManifestFileEntry[] = [];
      const committedFileIds: string[] = [];
      const fileCount = queuedFiles.length;

      for (let i = 0; i < fileCount; i++) {
        const { id, file } = queuedFiles[i];
        const basePct = 30 + (i / fileCount) * 58;
        const midPct = 30 + ((i + 0.5) / fileCount) * 58;

        setProgressPct(Math.round(basePct));
        setStatusMessage(`Encrypting ${i + 1} of ${fileCount}...`);
        const rawBytes = await file.arrayBuffer();
        const encrypted = await encryptBytes(encryptionKey, rawBytes);

        setProgressPct(Math.round(midPct));
        setStatusMessage(`Uploading ${i + 1} of ${fileCount}...`);
        const presign = await presignFileUpload(created.vaultId, editTokenHex, {
          fileId: id,
          sizeBytes: encrypted.ciphertext.byteLength,
        });
        await uploadEncryptedBlob(presign.uploadUrl, encrypted.ciphertext);

        committedEntries.push({
          id,
          name: sanitizeFilename(file.name),
          mimeType: sanitizeMimeType(file.type),
          size: file.size,
          iv: encrypted.ivBase64,
          uploadedAt: new Date().toISOString(),
        });
        committedFileIds.push(id);
      }

      setProgressPct(92);
      setStatusMessage('Finalizing manifest...');
      const finalManifest = {
        version: 1 as const,
        canary: CANARY_VALUE as typeof CANARY_VALUE,
        vaultName: cleanVaultName,
        ...(hasNote ? { note: pastedText } : {}),
        files: committedEntries,
        activityLog: [
          createVaultActivityEntry(
            'vault_created',
            cleanVaultName,
            `${committedEntries.length} file${committedEntries.length === 1 ? '' : 's'}`
          ),
        ],
      };
      const finalEncrypted = await encryptManifest(encryptionKey, finalManifest);
      const committed = await commitManifest(created.vaultId, editTokenHex, {
        expectedVersion: created.manifestVersion,
        manifestIv: finalEncrypted.ivBase64,
        committedFileIds,
      });
      await uploadEncryptedBlob(committed.manifestUploadUrl, finalEncrypted.ciphertext);

      logAccountEvent({
        action: 'vault_created',
        vaultId: created.vaultId,
      });

      setProgressPct(100);
      setProgressDone(true);
      setStatusMessage('Vault created and ready to share.');
      setQueuedFiles([]);
      setPastedText('');
      setPassphrase('');
      setVaultName('');
      setCustomSlug('');
      setShowPassphrase(false);
      setCreatedVault({
        vaultId: created.vaultId,
        expiresAt: created.expiresAt,
      });

      window.setTimeout(() => {
        setProgressDone(false);
        setProgressPct(null);
      }, 1800);
    } catch (err) {
      if (createdVaultId && createdEditTokenHex) {
        await deleteVault(createdVaultId, createdEditTokenHex).catch(() => undefined);
      }
      setProgressPct(null);
      setProgressDone(false);
      setStatusMessage('');
      if (err instanceof ApiError && err.status === 409) {
        setSlugError(err.message);
      } else {
        setSubmitError(
          err instanceof ApiError
            ? err.message
            : 'Encryption or upload failed. Please try again.'
        );
      }
    } finally {
      setBusy(false);
      if (turnstileSiteKey) {
        setTurnstileResetKey((k) => k + 1);
      }
    }
  }

  const strengthColor =
    strength.score >= 3
      ? 'var(--status-success)'
      : strength.score === 2
        ? 'var(--status-warning)'
        : 'var(--status-danger)';

  const { breadcrumbs } = getRouteMeta({ page: 'new' });

  return (
    <div className="space-y-10 sm:space-y-14 handoff-in">
      <div className="space-y-4">
        <Breadcrumb items={breadcrumbs} onNavigate={onNavigate} />
        {/* Compact Upload-First Home Hero */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2.5 max-w-[64ch]">
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">
              Drop files. Lock them locally. Share one link.
            </h1>
            <p className="text-base" style={{ color: 'var(--text-secondary)' }}>
              Everything is encrypted with AES-256-GCM inside your browser before upload. No account required and zero plaintext leaves your device.{' '}
              <a
                href="/privacy"
                onClick={(e) => {
                  if (!shouldInterceptLink(e)) return;
                  e.preventDefault();
                  onNavigate('/privacy');
                }}
                className="underline hover:text-[var(--text-primary)]"
              >
                See what the server stores
              </a>
              .
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Badge variant="accent">
            <ShieldCheckIcon className="w-3.5 h-3.5" />
            AES-256-GCM
          </Badge>
          <Badge>
            <ClockIcon className="w-3.5 h-3.5" />
            24h to 360d TTL
          </Badge>
        </div>
      </section>
      </div>

      <form onSubmit={handleSubmit} noValidate className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        {/* Left Column: Upload Dropzone & Queued Files (Jakob's law) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <label className="text-sm font-semibold flex items-center gap-2" htmlFor="vault-file-input">
                <FolderLockIcon className="w-4 h-4" />
                <span>Files to encrypt</span>
              </label>
              <div className="text-xs font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
                {formatBytes(totalQueuedBytes)} / {formatBytes(MAX_VAULT_BYTES)}
                <span className="mx-1.5" aria-hidden="true">
                  ·
                </span>
                {formatBytes(remainingBytes)} left
                <span className="hidden sm:inline" style={{ color: 'var(--text-muted)' }}>
                  {' '}(incl. encryption overhead)
                </span>
              </div>
            </div>

            {/* Thin Storage Capacity Bar */}
            <div
              className="h-1.5 w-full radius-token overflow-hidden"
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

          <input
            ref={fileInputRef}
            id="vault-file-input"
            type="file"
            multiple
            onChange={handleFileChange}
            className="sr-only"
          />

          <div
            ref={dropzoneRef}
            onDragEnter={(e) => {
              e.preventDefault();
              if (busy) return;
              dragDepthRef.current += 1;
              setDragActive(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
            }}
            onDragLeave={() => {
              dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
              if (dragDepthRef.current === 0) {
                setDragActive(false);
              }
            }}
            onDrop={handleDrop}
            onClick={() => {
              if (!busy) fileInputRef.current?.click();
            }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (!busy && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            aria-label="Drop files here or click to browse"
            className={`dropzone-idle cursor-pointer radius-token border-2 border-dashed px-6 py-12 flex flex-col items-center justify-center text-center gap-3 min-h-[210px] ${
              dragActive ? 'dropzone-active' : ''
            } ${justDropped ? 'dropzone-landed' : ''}`}
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-hairline)',
            }}
          >
            <div
              className="dropzone-icon-float w-11 h-11 radius-token border flex items-center justify-center"
              style={{
                backgroundColor: dragActive ? 'var(--accent-primary)' : 'var(--bg-subtle)',
                borderColor: dragActive ? 'var(--accent-primary)' : 'var(--border-hairline)',
                color: dragActive ? 'var(--accent-fg)' : 'var(--text-primary)',
              }}
            >
              <UploadIcon className="w-5 h-5" />
            </div>

            <div className="space-y-1">
              <p className="text-sm font-semibold">
                {dragActive ? 'Release to add files to your vault' : 'Drag and drop files here, or click to browse'}
              </p>
              <p className="text-xs max-w-[44ch]" style={{ color: 'var(--text-secondary)' }}>
                Up to 50 MB per file, 250 MB total. Documents, photos, audio, video, and archives are encrypted before leaving your device.
              </p>
            </div>
          </div>

          {fileError && (
            <p className="text-sm" role="alert" style={{ color: 'var(--status-danger)' }}>
              {fileError}
            </p>
          )}

          {queuedFiles.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span className="tabular-nums font-medium">
                  {queuedFiles.length} file{queuedFiles.length === 1 ? '' : 's'} queued
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setQueuedFiles([])}
                  className="btn-transition hover:underline min-h-[44px] px-2 cursor-pointer disabled:opacity-50"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Clear all
                </button>
              </div>
              <ul
                className="divide-y border-t border-b"
                style={{ borderColor: 'var(--border-hairline)' }}
              >
                {queuedFiles.map(({ id, file }, index) => (
                  <li
                    key={id}
                    className="list-item-in flex items-center justify-between gap-3 py-2.5 min-h-[48px]"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      animationDelay: `${Math.min(index * 30, 180)}ms`,
                    }}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span
                        className="w-8 h-8 radius-token border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: 'var(--bg-subtle)',
                          borderColor: 'var(--border-hairline)',
                          color: 'var(--text-secondary)',
                        }}
                      >
                        <FileTypeIcon mimeType={file.type} filename={file.name} className="w-4 h-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{file.name}</p>
                        <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                          {formatBytes(file.size)}
                          <span className="mx-1.5" aria-hidden="true">
                            ·
                          </span>
                          {file.type || 'application/octet-stream'}
                        </p>
                      </div>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => removeFile(id)}
                      aria-label={`Remove ${file.name}`}
                      disabled={busy}
                    >
                      <CloseIcon className="w-4 h-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Paste Text Option */}
          <div className="space-y-2 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="vault-paste-text" className="text-sm font-semibold flex items-center gap-2">
                <FileTextIcon className="w-4 h-4" />
                <span>Paste text</span>
                <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>
                  (optional, shown directly on decrypt)
                </span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    try {
                      const clip = await navigator.clipboard.readText();
                      if (clip) {
                        setPastedText((prev) => (prev ? `${prev}\n${clip}` : clip).slice(0, MAX_NOTE_CHARS));
                        if (fileError) setFileError(null);
                      }
                    } catch {
                      document.getElementById('vault-paste-text')?.focus();
                    }
                  }}
                  className="btn-transition text-xs font-medium min-h-[36px] px-2 radius-token hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Paste clipboard
                </button>
                {pastedText.length > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setPastedText('')}
                    className="btn-transition text-xs min-h-[36px] px-2 radius-token hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    Clear
                  </button>
                )}
                <span className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                  {pastedText.length.toLocaleString()} / {MAX_NOTE_CHARS.toLocaleString()}
                </span>
              </div>
            </div>
            <textarea
              id="vault-paste-text"
              rows={4}
              maxLength={MAX_NOTE_CHARS}
              value={pastedText}
              disabled={busy}
              onChange={(e) => {
                setPastedText(e.target.value);
                if (e.target.value.trim() && fileError) setFileError(null);
              }}
              placeholder="Paste notes, snippets, links, or secrets to encrypt alongside or instead of files..."
              className="w-full px-3.5 py-3 radius-token border text-sm font-mono-tabular resize-y transition-colors duration-150 bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] hover:border-[var(--text-muted)] disabled:opacity-60"
              style={{ borderColor: 'var(--border-hairline)' }}
            />
          </div>
        </div>

        {/* Right Column: Settings, Custom URL, Passphrase, Expiration, Progress Submit */}
        <div
          className="lg:col-span-5 space-y-6 lg:border-l lg:pl-10"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          {/* Folder Label */}
          <div className="space-y-1.5">
            <label htmlFor="vault-name-input" className="block text-sm font-semibold">
              Folder name <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>(optional, encrypted)</span>
            </label>
            <Input
              id="vault-name-input"
              maxLength={120}
              value={vaultName}
              onChange={(e) => setVaultName(e.target.value)}
              placeholder={DEFAULT_FOLDER_NAME}
              disabled={busy}
            />
          </div>

          {/* Custom URL Slug */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="vault-slug-input" className="text-sm font-semibold flex items-center gap-1.5">
                <LinkIcon className="w-3.5 h-3.5" />
                <span>Custom URL</span>
                <span className="font-normal text-xs" style={{ color: 'var(--text-muted)' }}>
                  (optional)
                </span>
              </label>
              {vaultName.trim().length > 0 && slugifyFolderName(vaultName).length >= CUSTOM_SLUG_MIN_LENGTH && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={applySuggestedSlug}
                  className="btn-transition text-xs font-medium min-h-[44px] px-2 radius-token hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  Use folder name
                </button>
              )}
            </div>
            <div
              className="flex items-stretch radius-token border overflow-hidden focus-within:outline-2 focus-within:outline-[var(--accent-primary)] focus-within:outline-offset-1"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: slugError ? 'var(--status-danger)' : 'var(--border-hairline)',
              }}
            >
              <span
                className="hidden sm:inline-flex items-center px-2.5 text-xs font-mono-tabular border-r shrink-0 select-none"
                style={{
                  backgroundColor: 'var(--bg-subtle)',
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-muted)',
                }}
              >
                /v/
              </span>
              <input
                id="vault-slug-input"
                type="text"
                maxLength={CUSTOM_SLUG_MAX_LENGTH}
                autoComplete="off"
                spellCheck={false}
                value={customSlug}
                disabled={busy}
                onChange={(e) => {
                  const normalized = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '');
                  setCustomSlug(normalized);
                  if (slugError) validateSlug(normalized);
                }}
                onBlur={() => validateSlug(customSlug)}
                placeholder={suggestedSlug}
                className="font-mono-tabular flex-1 min-w-0 px-3 min-h-[44px] bg-transparent text-sm focus:outline-none"
                style={{ color: 'var(--text-primary)' }}
              />
            </div>
            {slugError ? (
              <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
                {slugError}
              </p>
            ) : (
              <p className="text-xs font-mono-tabular truncate" style={{ color: 'var(--text-muted)' }}>
                {previewUrl}
              </p>
            )}
          </div>

          {/* Passphrase */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="vault-passphrase-input" className="text-sm font-semibold flex items-center gap-1.5">
                <KeyIcon className="w-3.5 h-3.5" />
                <span>Passphrase</span>
              </label>
              <button
                type="button"
                onClick={handleGeneratePassphrase}
                disabled={busy}
                className="btn-transition text-xs font-medium min-h-[44px] px-2 radius-token hover:bg-[var(--bg-subtle)] cursor-pointer disabled:opacity-50"
                style={{ color: 'var(--accent-primary)' }}
              >
                Generate strong
              </button>
            </div>

            <div className="flex items-stretch gap-2">
              <Input
                id="vault-passphrase-input"
                type={showPassphrase ? 'text' : 'password'}
                autoComplete="new-password"
                spellCheck={false}
                value={passphrase}
                disabled={busy}
                invalid={Boolean(passphraseError)}
                onChange={(e) => {
                  setPassphrase(e.target.value);
                  if (passphraseError) validatePassphrase(e.target.value);
                }}
                onBlur={() => {
                  if (passphrase.length > 0) validatePassphrase(passphrase);
                }}
                placeholder={`Minimum ${MIN_PASSPHRASE_LENGTH} characters`}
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

            <div className="flex items-center justify-between gap-4 pt-0.5">
              <div className="flex gap-1 flex-1 max-w-[200px]" aria-hidden="true">
                {[1, 2, 3, 4].map((step) => (
                  <span
                    key={step}
                    className="strength-segment h-1.5 flex-1 radius-token"
                    style={{
                      backgroundColor:
                        strength.score >= step ? strengthColor : 'var(--border-hairline)',
                    }}
                  />
                ))}
              </div>
              <span
                className="text-xs tabular-nums"
                style={{
                  color: passphrase.length === 0 ? 'var(--text-muted)' : strengthColor,
                }}
              >
                {strength.label}
              </span>
            </div>

            {passphraseError ? (
              <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
                {passphraseError}
              </p>
            ) : (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Never sent to the server. Lost passphrases cannot be recovered.
              </p>
            )}
          </div>

          {/* Access Control (Guest / Account needed / Owner only) */}
          <div className="space-y-2.5">
            <span className="flex items-center gap-1.5 text-sm font-semibold" id="access-mode-label">
              <ShieldCheckIcon className="w-3.5 h-3.5" />
              <span>Who can access</span>
            </span>
            {isSignedIn ? (
              <>
                <div
                  role="radiogroup"
                  aria-labelledby="access-mode-label"
                  className="grid grid-cols-3 gap-2"
                >
                  {VAULT_ACCESS_MODES.map((mode) => {
                    const active = accessMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={busy}
                        onClick={() => {
                          setAccessMode(mode);
                          setAllowedEmailsError(null);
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
                  {accessMode === 'guest' && 'Anyone with the link and passphrase can unlock this vault.'}
                  {accessMode === 'account' && 'Viewers must sign in to a VaultLink account in addition to the passphrase.'}
                  {accessMode === 'owner' && 'Only your account and invited emails below can access this vault.'}
                </p>
                {accessMode === 'owner' && (
                  <div className="space-y-1.5 pt-1">
                    <label htmlFor="vault-allowed-emails-input" className="block text-xs font-medium">
                      Invited emails <span className="font-normal" style={{ color: 'var(--text-muted)' }}>(optional, comma-separated)</span>
                    </label>
                    <Input
                      id="vault-allowed-emails-input"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      value={allowedEmailsInput}
                      disabled={busy}
                      invalid={Boolean(allowedEmailsError)}
                      onChange={(e) => {
                        setAllowedEmailsInput(e.target.value);
                        if (allowedEmailsError) setAllowedEmailsError(null);
                      }}
                      placeholder="alice@example.com, bob@example.com"
                      className="text-xs"
                    />
                    {allowedEmailsError && (
                      <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
                        {allowedEmailsError}
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                Guest access (link + passphrase).{' '}
                <a
                  href="/login"
                  onClick={(e) => {
                    if (!shouldInterceptLink(e)) return;
                    e.preventDefault();
                    onNavigate('/login');
                  }}
                  className="underline hover:text-[var(--text-primary)]"
                >
                  Log in
                </a>{' '}
                to require an account or restrict to specific emails.
              </p>
            )}
          </div>

          {/* Expiration TTL including 24 hours, Custom date/time up to 360d, and secret Never Expire */}
          <div className="space-y-2.5">
            <span
              className="flex items-center gap-1.5 text-sm font-semibold select-none"
              id="ttl-label"
              onClick={() => {
                if (busy) return;
                const now = Date.now();
                const recent = expirySecretClicksRef.current.filter((t) => now - t < 3000);
                recent.push(now);
                expirySecretClicksRef.current = recent;
                if (recent.length >= 5) {
                  expirySecretClicksRef.current = [];
                  setNeverUnlockVisible(true);
                  setExpiryMode('never');
                  setCustomExpiryError(null);
                }
              }}
            >
              <ClockIcon className="w-3.5 h-3.5" />
              <span>Expiration</span>
            </span>
            <div
              role="radiogroup"
              aria-labelledby="ttl-label"
              className="grid grid-cols-3 sm:grid-cols-6 lg:grid-cols-3 gap-2"
            >
              {ALLOWED_TTL_DAYS.map((days) => {
                const active = expiryMode === 'preset' && ttlDays === days;
                return (
                  <button
                    key={days}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={busy}
                    onClick={() => {
                      setExpiryMode('preset');
                      setTtlDays(days);
                      setCustomExpiryError(null);
                    }}
                    className="btn-transition min-h-[44px] px-2.5 radius-token border text-xs font-medium tabular-nums whitespace-nowrap cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                      borderColor: active ? 'var(--accent-primary)' : 'var(--border-hairline)',
                      color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {formatTtlLabel(days)}
                  </button>
                );
              })}
              <button
                type="button"
                role="radio"
                aria-checked={expiryMode === 'custom'}
                disabled={busy}
                onClick={() => {
                  setExpiryMode('custom');
                  if (!customExpiryInput) {
                    const defaultDate = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
                    setCustomExpiryInput(toLocalDateTimeInputValue(defaultDate));
                  }
                }}
                className="btn-transition min-h-[44px] px-2.5 radius-token border text-xs font-medium whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: expiryMode === 'custom' ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                  borderColor: expiryMode === 'custom' ? 'var(--accent-primary)' : 'var(--border-hairline)',
                  color: expiryMode === 'custom' ? 'var(--text-primary)' : 'var(--text-secondary)',
                }}
              >
                Custom
              </button>
              {neverUnlockVisible && (
                <button
                  type="button"
                  role="radio"
                  aria-checked={expiryMode === 'never'}
                  disabled={busy}
                  onClick={() => {
                    setExpiryMode('never');
                    setCustomExpiryError(null);
                  }}
                  className="btn-transition min-h-[44px] px-2.5 radius-token border text-xs font-medium whitespace-nowrap cursor-pointer"
                  style={{
                    backgroundColor: expiryMode === 'never' ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                    borderColor: expiryMode === 'never' ? 'var(--accent-primary)' : 'var(--border-hairline)',
                    color: expiryMode === 'never' ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  Never expire
                </button>
              )}
            </div>

            {expiryMode === 'custom' && (
              <div className="space-y-1.5 pt-1">
                <label htmlFor="vault-custom-expiry-input" className="block text-xs font-medium">
                  Expiration date &amp; time <span className="font-normal" style={{ color: 'var(--text-muted)' }}>(up to {MAX_CUSTOM_TTL_DAYS} days)</span>
                </label>
                <Input
                  id="vault-custom-expiry-input"
                  type="datetime-local"
                  value={customExpiryInput}
                  min={toLocalDateTimeInputValue(new Date(Date.now() + 60 * 60 * 1000))}
                  max={toLocalDateTimeInputValue(new Date(Date.now() + MAX_CUSTOM_TTL_DAYS * 24 * 60 * 60 * 1000))}
                  disabled={busy}
                  invalid={Boolean(customExpiryError)}
                  onChange={(e) => {
                    setCustomExpiryInput(e.target.value);
                    if (customExpiryError) setCustomExpiryError(null);
                  }}
                  className="font-mono-tabular text-xs"
                />
                {customExpiryError && (
                  <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
                    {customExpiryError}
                  </p>
                )}
              </div>
            )}

            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {expiryMode === 'never'
                ? 'Stored without an automatic expiration date until manually deleted.'
                : expiryMode === 'custom'
                  ? `Encrypted blobs and metadata delete automatically at your selected date and time (max ${MAX_CUSTOM_TTL_DAYS} days).`
                  : `Encrypted blobs and metadata delete automatically after ${formatTtlLabel(ttlDays)}.`}
            </p>
          </div>

          {/* Turnstile + Progress Submit */}
          <div className="pt-2 space-y-3">
            {turnstileSiteKey && (
              <TurnstileWidget
                siteKey={turnstileSiteKey}
                onToken={handleTurnstileToken}
                resetKey={turnstileResetKey}
              />
            )}

            {submitError && (
              <p className="text-sm" role="alert" style={{ color: 'var(--status-danger)' }}>
                {submitError}
              </p>
            )}

            <ProgressButton
              type="submit"
              busy={busy}
              busyLabel={statusMessage || 'Encrypting...'}
              progress={progressPct}
              done={progressDone}
              doneLabel="Vault Created"
              className="w-full"
            >
              <FolderLockIcon className="w-4 h-4" />
              <span>Encrypt &amp; Create Vault</span>
            </ProgressButton>

            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              On a shared device, use incognito, preview inline, and click Lock Vault when done.
            </p>

            <div aria-live="polite" className="sr-only">
              {statusMessage}
            </div>
          </div>
        </div>
      </form>

      {createdVault && (
        <VaultCreatedModal
          open={Boolean(createdVault)}
          onClose={() => setCreatedVault(null)}
          vaultId={createdVault.vaultId}
          expiresAt={createdVault.expiresAt}
          onOpenVault={() => {
            const id = createdVault.vaultId;
            setCreatedVault(null);
            onNavigate(`/v/${id}`);
          }}
        />
      )}
    </div>
  );
}
