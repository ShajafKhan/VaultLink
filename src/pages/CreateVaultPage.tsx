import { type ChangeEvent, type DragEvent, type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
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
  CANARY_VALUE,
  DEFAULT_TTL_DAYS,
  GCM_TAG_OVERHEAD_BYTES,
  MAX_FILE_BYTES,
  MAX_VAULT_BYTES,
  MIN_PASSPHRASE_LENGTH,
  type ManifestFileEntry,
  type TtlDays,
} from '../shared/schemas';
import { CloseIcon, EyeIcon, EyeOffIcon, UploadIcon } from '../components/Icons';
import { TurnstileWidget } from '../components/TurnstileWidget';
import { VaultCreatedModal } from '../components/VaultCreatedModal';

interface CreateVaultPageProps {
  onNavigate: (path: string) => void;
}

interface QueuedFile {
  id: string;
  file: File;
}

export function CreateVaultPage({ onNavigate }: CreateVaultPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const [queuedFiles, setQueuedFiles] = useState<QueuedFile[]>([]);
  const [vaultName, setVaultName] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [ttlDays, setTtlDays] = useState<TtlDays>(DEFAULT_TTL_DAYS);
  const [dragActive, setDragActive] = useState(false);

  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [fileError, setFileError] = useState<string | null>(null);
  const [passphraseError, setPassphraseError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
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

  const totalQueuedBytes = queuedFiles.reduce(
    (sum, item) => sum + item.file.size + GCM_TAG_OVERHEAD_BYTES,
    0
  );
  const remainingBytes = Math.max(0, MAX_VAULT_BYTES - totalQueuedBytes);
  const strength = evaluatePassphraseStrength(passphrase);

  function addFiles(incoming: FileList | File[]) {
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
    if (e.dataTransfer.files) {
      addFiles(e.dataTransfer.files);
    }
  }

  function removeFile(id: string) {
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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;

    setSubmitError(null);
    const validPass = validatePassphrase(passphrase);
    const hasFiles = queuedFiles.length > 0;
    if (!hasFiles) {
      setFileError('Add at least one file before creating a vault.');
    }
    if (!validPass || !hasFiles) return;

    if (turnstileSiteKey && !turnstileToken) {
      setSubmitError('Complete the bot verification check before creating a vault.');
      return;
    }

    setBusy(true);
    setStatusMessage('Deriving encryption keys locally...');

    let createdVaultId: string | null = null;
    let createdEditTokenHex: string | null = null;

    try {
      const salt = generateSaltBase64();
      const { encryptionKey, editTokenHex, editTokenHashHex } = await deriveVaultKeys(
        passphrase,
        salt
      );
      createdEditTokenHex = editTokenHex;

      const cleanVaultName = vaultName.trim() || 'Encrypted Folder';

      // Create initial manifest and register vault
      setStatusMessage('Creating encrypted vault...');
      const initialManifest = {
        version: 1 as const,
        canary: CANARY_VALUE as typeof CANARY_VALUE,
        vaultName: cleanVaultName,
        files: [] as ManifestFileEntry[],
      };
      const initialEncrypted = await encryptManifest(encryptionKey, initialManifest);

      const created = await createVault({
        salt,
        manifestIv: initialEncrypted.ivBase64,
        editTokenHash: editTokenHashHex,
        ttlDays,
        ...(turnstileToken ? { turnstileToken } : {}),
      });
      createdVaultId = created.vaultId;

      await uploadEncryptedBlob(created.manifestUploadUrl, initialEncrypted.ciphertext);

      // Encrypt and upload each file blob client-side
      const committedEntries: ManifestFileEntry[] = [];
      const committedFileIds: string[] = [];

      for (let i = 0; i < queuedFiles.length; i++) {
        const { id, file } = queuedFiles[i];
        setStatusMessage(`Encrypting file ${i + 1} of ${queuedFiles.length} locally...`);
        const rawBytes = await file.arrayBuffer();
        const encrypted = await encryptBytes(encryptionKey, rawBytes);

        setStatusMessage(`Uploading encrypted file ${i + 1} of ${queuedFiles.length}...`);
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

      // Encrypt and commit updated manifest with all file metadata
      setStatusMessage('Finalizing encrypted manifest...');
      const finalManifest = {
        version: 1 as const,
        canary: CANARY_VALUE as typeof CANARY_VALUE,
        vaultName: cleanVaultName,
        files: committedEntries,
      };
      const finalEncrypted = await encryptManifest(encryptionKey, finalManifest);
      const committed = await commitManifest(created.vaultId, editTokenHex, {
        expectedVersion: created.manifestVersion,
        manifestIv: finalEncrypted.ivBase64,
        committedFileIds,
      });
      await uploadEncryptedBlob(committed.manifestUploadUrl, finalEncrypted.ciphertext);

      setStatusMessage('Vault created.');
      setQueuedFiles([]);
      setPassphrase('');
      setVaultName('');
      setShowPassphrase(false);
      setCreatedVault({
        vaultId: created.vaultId,
        expiresAt: created.expiresAt,
      });
    } catch (err) {
      if (createdVaultId && createdEditTokenHex) {
        await deleteVault(createdVaultId, createdEditTokenHex).catch(() => undefined);
      }
      setStatusMessage('');
      setSubmitError(
        err instanceof ApiError
          ? err.message
          : 'Encryption or upload failed. Please try again.'
      );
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

  return (
    <div className="max-w-[720px] space-y-10">
      <section className="space-y-3">
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight">
          Encrypt a folder before it leaves your browser.
        </h1>
        <p className="text-base max-w-[62ch]" style={{ color: 'var(--text-secondary)' }}>
          Files, filenames, and file types are encrypted locally with AES-256-GCM before upload. Share one link and one passphrase to access them from any browser without signing in.
        </p>
      </section>

      <form onSubmit={handleSubmit} noValidate className="space-y-8">
        {/* Files Region */}
        <section
          className="pt-8 border-t space-y-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <label className="text-sm font-semibold" htmlFor="vault-file-input">
              Files
            </label>
            <div className="text-xs font-mono-tabular" style={{ color: 'var(--text-secondary)' }}>
              {formatBytes(totalQueuedBytes)} / {formatBytes(MAX_VAULT_BYTES)}
              <span className="mx-1.5" aria-hidden="true">
                ·
              </span>
              {formatBytes(remainingBytes)} remaining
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
            onDragEnter={(e) => {
              e.preventDefault();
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
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            aria-label="Select files to encrypt"
            className="btn-transition cursor-pointer radius-token border border-dashed px-6 py-8 flex flex-col items-start gap-2 min-h-[120px] justify-center"
            style={{
              backgroundColor: dragActive ? 'var(--bg-subtle)' : 'var(--bg-surface)',
              borderColor: dragActive ? 'var(--accent-primary)' : 'var(--border-hairline)',
            }}
          >
            <div className="flex items-center gap-2.5 text-sm font-medium">
              <UploadIcon className="w-4 h-4" />
              <span>Drop files here or click to browse</span>
            </div>
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Up to 50 MB per file, 250 MB per vault. Documents, images, text, audio, and video supported.
            </p>
          </div>

          {fileError && (
            <p className="text-sm" role="alert" style={{ color: 'var(--status-danger)' }}>
              {fileError}
            </p>
          )}

          {queuedFiles.length > 0 && (
            <ul
              className="divide-y border-t border-b"
              style={{ borderColor: 'var(--border-hairline)' }}
            >
              {queuedFiles.map(({ id, file }) => (
                <li
                  key={id}
                  className="flex items-center justify-between gap-4 py-2.5 min-h-[44px]"
                  style={{ borderColor: 'var(--border-hairline)' }}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm truncate">{file.name}</p>
                    <p className="text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
                      {formatBytes(file.size)}
                      <span className="mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      {file.type || 'application/octet-stream'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeFile(id)}
                    aria-label={`Remove ${file.name}`}
                    disabled={busy}
                    className="btn-transition flex items-center justify-center min-w-[44px] min-h-[44px] radius-token hover:bg-[var(--bg-subtle)] shrink-0 disabled:opacity-50"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <CloseIcon className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Folder Name & Passphrase */}
        <section
          className="pt-8 border-t space-y-6"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="space-y-1.5">
            <label htmlFor="vault-name-input" className="block text-sm font-semibold">
              Folder label (optional, encrypted)
            </label>
            <input
              id="vault-name-input"
              type="text"
              maxLength={120}
              value={vaultName}
              onChange={(e) => setVaultName(e.target.value)}
              placeholder="Travel Documents"
              disabled={busy}
              className="w-full px-3.5 min-h-[44px] radius-token border text-sm"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="vault-passphrase-input" className="text-sm font-semibold">
                Passphrase
              </label>
              <button
                type="button"
                onClick={handleGeneratePassphrase}
                disabled={busy}
                className="btn-transition text-xs font-medium min-h-[44px] px-2.5 radius-token hover:bg-[var(--bg-subtle)] disabled:opacity-50"
                style={{ color: 'var(--accent-primary)' }}
              >
                Generate strong passphrase
              </button>
            </div>

            <div className="flex items-stretch gap-2">
              <input
                id="vault-passphrase-input"
                type={showPassphrase ? 'text' : 'password'}
                autoComplete="new-password"
                spellCheck={false}
                value={passphrase}
                disabled={busy}
                onChange={(e) => {
                  setPassphrase(e.target.value);
                  if (passphraseError) validatePassphrase(e.target.value);
                }}
                onBlur={() => {
                  if (passphrase.length > 0) validatePassphrase(passphrase);
                }}
                placeholder={`Minimum ${MIN_PASSPHRASE_LENGTH} characters`}
                className="font-mono-tabular flex-1 min-w-0 px-3.5 min-h-[44px] radius-token border text-sm"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: passphraseError ? 'var(--status-danger)' : 'var(--border-hairline)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="button"
                onClick={() => setShowPassphrase((v) => !v)}
                aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                className="btn-transition flex items-center justify-center min-w-[44px] min-h-[44px] radius-token border shrink-0 hover:bg-[var(--bg-subtle)]"
                style={{
                  borderColor: 'var(--border-hairline)',
                  color: 'var(--text-secondary)',
                }}
              >
                {showPassphrase ? (
                  <EyeOffIcon className="w-4 h-4" />
                ) : (
                  <EyeIcon className="w-4 h-4" />
                )}
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 pt-1">
              <div className="flex gap-1 flex-1 max-w-[200px]" aria-hidden="true">
                {[1, 2, 3, 4].map((step) => (
                  <span
                    key={step}
                    className="h-1 flex-1 radius-token"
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
              <p className="text-sm" role="alert" style={{ color: 'var(--status-danger)' }}>
                {passphraseError}
              </p>
            ) : (
              <p className="text-xs max-w-[60ch]" style={{ color: 'var(--text-muted)' }}>
                Passphrases are never sent to the server and cannot be reset or recovered if lost.
              </p>
            )}
          </div>
        </section>

        {/* Expiration TTL */}
        <section
          className="pt-8 border-t space-y-3"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <span className="block text-sm font-semibold" id="ttl-label">
            Expiration
          </span>
          <div
            role="radiogroup"
            aria-labelledby="ttl-label"
            className="grid grid-cols-2 sm:grid-cols-4 gap-2"
          >
            {ALLOWED_TTL_DAYS.map((days) => {
              const active = ttlDays === days;
              return (
                <button
                  key={days}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  disabled={busy}
                  onClick={() => setTtlDays(days)}
                  className="btn-transition min-h-[44px] px-3 radius-token border text-sm font-medium tabular-nums whitespace-nowrap"
                  style={{
                    backgroundColor: active ? 'var(--bg-subtle)' : 'var(--bg-surface)',
                    borderColor: active ? 'var(--accent-primary)' : 'var(--border-hairline)',
                    color: active ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {days} days
                </button>
              );
            })}
          </div>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Encrypted blobs and metadata are removed automatically after the selected period.
          </p>
        </section>

        {/* Submit */}
        <section
          className="pt-8 border-t space-y-4"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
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

          <div className="flex flex-wrap items-center gap-4">
            <button
              type="submit"
              disabled={busy}
              className="btn-transition px-5 min-h-[44px] radius-token text-sm font-medium whitespace-nowrap disabled:opacity-60"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-fg)',
              }}
            >
              {busy ? 'Encrypting & Uploading...' : 'Encrypt & Create Vault'}
            </button>
            <div aria-live="polite" className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              {statusMessage}
            </div>
          </div>
        </section>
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
