import { useCallback, useId, useState } from 'react';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  decryptBytes,
  deriveVaultKeys,
  encryptBytes,
  generateSaltBase64,
} from '../../crypto/engine';
import { PBKDF2_ITERATIONS } from '../../shared/schemas';
import {
  CheckIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  KeyIcon,
  LockIcon,
  RefreshIcon,
  ShieldCheckIcon,
  UnlockIcon,
} from '../Icons';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { TextMorph } from '../ui/text-motion';

interface EncryptionResult {
  saltBase64: string;
  ivBase64: string;
  ivHex: string;
  ciphertextBase64: string;
  plaintextBytes: number;
  ciphertextBytes: number;
  deriveMs: number;
  encryptMs: number;
  encryptedWithPassphrase: string;
}

const SAMPLE_PRESETS = [
  {
    id: 'note',
    label: 'Handover note',
    text: 'Staging credentials moved to the team password manager. Rotate the webhook secret on Monday before 10:00 UTC.',
  },
  {
    id: 'invoice',
    label: 'Invoice metadata',
    text: 'Invoice #2027-014 | Client: Northstar Studio | Net 15 | Reference: Contract section 4.2',
  },
  {
    id: 'journal',
    label: 'Private draft',
    text: 'Q1 roadmap priorities: reduce cold-start latency, ship read-only share links, schedule external security review.',
  },
] as const;

const PASSPHRASE_WORDS = [
  'amber',
  'basalt',
  'cedar',
  'cobalt',
  'flint',
  'harbor',
  'linen',
  'quartz',
  'river',
  'slate',
  'spruce',
  'timber',
];

function generateDemoPassphrase(): string {
  const random = new Uint32Array(3);
  crypto.getRandomValues(random);
  const w1 = PASSPHRASE_WORDS[random[0] % PASSPHRASE_WORDS.length];
  const w2 = PASSPHRASE_WORDS[random[1] % PASSPHRASE_WORDS.length];
  const num = 10 + (random[2] % 90);
  return `${w1}-${w2}-${num}`;
}

export function LiveEncryptionWorkbench() {
  const messageId = useId();
  const passphraseId = useId();

  const [message, setMessage] = useState<string>(SAMPLE_PRESETS[0].text);
  const [passphrase, setPassphrase] = useState<string>('harbor-quartz-42');
  const [showPassphrase, setShowPassphrase] = useState<boolean>(true);
  const [activeView, setActiveView] = useState<'browser' | 'server'>('browser');
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    'Runs strictly inside your browser via crypto.subtle.'
  );
  const [result, setResult] = useState<EncryptionResult | null>(null);
  const [decryptState, setDecryptState] = useState<{
    status: 'idle' | 'ok' | 'error';
    text: string;
    ms?: number;
  }>({ status: 'idle', text: '' });
  const [copiedCipher, setCopiedCipher] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const runEncrypt = useCallback(
    async (overrideText?: string, overridePassphrase?: string) => {
      const targetText = overrideText ?? message;
      const targetPass = overridePassphrase ?? passphrase;

      if (!targetText.trim()) {
        setValidationError('Enter a short message or select a sample note to encrypt.');
        return;
      }
      if (targetPass.length < 8) {
        setValidationError('Use at least 8 characters to match VaultLink passphrase rules.');
        return;
      }
      if (typeof crypto === 'undefined' || !crypto.subtle) {
        setValidationError('Web Crypto API is unavailable in this browser context.');
        return;
      }

      setValidationError(null);
      setIsBusy(true);
      setDecryptState({ status: 'idle', text: '' });
      setStatusMessage(
        `Deriving key (${PBKDF2_ITERATIONS.toLocaleString()} PBKDF2 SHA-256 rounds)...`
      );

      try {
        const saltBase64 = generateSaltBase64();
        const t0 = performance.now();
        const keys = await deriveVaultKeys(targetPass, saltBase64);
        const t1 = performance.now();

        const encoded = new TextEncoder().encode(targetText);
        const encrypted = await encryptBytes(keys.encryptionKey, encoded);
        const t2 = performance.now();

        const ivBytes = base64ToBytes(encrypted.ivBase64);
        const cipherBytes = new Uint8Array(encrypted.ciphertext);

        setResult({
          saltBase64,
          ivBase64: encrypted.ivBase64,
          ivHex: bytesToHex(ivBytes),
          ciphertextBase64: bytesToBase64(cipherBytes),
          plaintextBytes: encoded.byteLength,
          ciphertextBytes: cipherBytes.byteLength,
          deriveMs: Math.max(1, Math.round(t1 - t0)),
          encryptMs: Math.max(1, Math.round(t2 - t1)),
          encryptedWithPassphrase: targetPass,
        });
        setActiveView('server');
        setStatusMessage(
          `Encrypted locally in ${Math.max(1, Math.round(t2 - t0))} ms. Nothing was sent over the network.`
        );
      } catch {
        setValidationError('Encryption failed in this browser context. Try again.');
        setStatusMessage('Ready.');
      } finally {
        setIsBusy(false);
      }
    },
    [message, passphrase]
  );

  const runDecrypt = useCallback(async () => {
    if (!result) return;
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      setValidationError('Web Crypto API is unavailable in this browser context.');
      return;
    }

    setIsBusy(true);
    setValidationError(null);
    setStatusMessage('Verifying passphrase and AES-256-GCM authentication tag...');

    try {
      const t0 = performance.now();
      const keys = await deriveVaultKeys(passphrase, result.saltBase64);
      const cipherBytes = base64ToBytes(result.ciphertextBase64);
      const decryptedBuffer = await decryptBytes(
        keys.encryptionKey,
        cipherBytes.buffer,
        result.ivBase64
      );
      const plaintext = new TextDecoder().decode(decryptedBuffer);
      const elapsed = Math.max(1, Math.round(performance.now() - t0));

      setDecryptState({ status: 'ok', text: plaintext, ms: elapsed });
      setActiveView('browser');
      setStatusMessage(`Decrypted and verified in ${elapsed} ms.`);
    } catch {
      setDecryptState({
        status: 'error',
        text: 'Authentication tag rejected. The passphrase does not match the encrypted blob.',
      });
      setStatusMessage('Decryption rejected: wrong passphrase.');
    } finally {
      setIsBusy(false);
    }
  }, [passphrase, result]);

  async function handleCopyCipher() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.ciphertextBase64);
      setCopiedCipher(true);
      setTimeout(() => setCopiedCipher(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  return (
    <section
      id="live-demo"
      aria-labelledby="workbench-heading"
      className="pt-10 border-t space-y-6"
      style={{ borderColor: 'var(--border-hairline)' }}
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5 max-w-[60ch]">
          <h2 id="workbench-heading" className="text-xl sm:text-2xl font-semibold tracking-tight">
            Try client-side encryption right now
          </h2>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            This workbench calls the exact Web Crypto API routine VaultLink uses for vaults. Edit the text, encrypt locally, then compare what your browser holds with what the server receives.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Compare browser and server views"
          className="inline-flex items-center p-1 radius-token border self-start sm:self-auto shrink-0"
          style={{
            backgroundColor: 'var(--bg-subtle)',
            borderColor: 'var(--border-hairline)',
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'browser'}
            onClick={() => setActiveView('browser')}
            className="min-h-[38px] px-3 text-xs font-medium rounded-[4px] btn-transition cursor-pointer"
            style={{
              backgroundColor: activeView === 'browser' ? 'var(--bg-surface)' : 'transparent',
              color: activeView === 'browser' ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            Browser sees
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'server'}
            onClick={() => setActiveView('server')}
            className="min-h-[38px] px-3 text-xs font-medium rounded-[4px] btn-transition cursor-pointer"
            style={{
              backgroundColor: activeView === 'server' ? 'var(--bg-surface)' : 'transparent',
              color: activeView === 'server' ? 'var(--text-primary)' : 'var(--text-secondary)',
            }}
          >
            Server sees
          </button>
        </div>
      </div>

      <div
        className="grid grid-cols-1 lg:grid-cols-12 border radius-token overflow-hidden"
        style={{
          borderColor: 'var(--border-hairline)',
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        {/* Left: Controls & Plaintext Input */}
        <div
          className="lg:col-span-6 p-5 sm:p-6 space-y-5 border-b lg:border-b-0 lg:border-r"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor={messageId} className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                Sample payload
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                {SAMPLE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setMessage(preset.text);
                      setDecryptState({ status: 'idle', text: '' });
                      if (validationError) setValidationError(null);
                    }}
                    className="px-2.5 min-h-[32px] text-xs rounded-[4px] border btn-transition cursor-pointer"
                    style={{
                      borderColor:
                        message === preset.text ? 'var(--text-muted)' : 'var(--border-hairline)',
                      color:
                        message === preset.text ? 'var(--text-primary)' : 'var(--text-secondary)',
                      backgroundColor:
                        message === preset.text ? 'var(--bg-subtle)' : 'transparent',
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              id={messageId}
              rows={4}
              value={message}
              maxLength={600}
              onChange={(e) => {
                setMessage(e.target.value);
                if (validationError) setValidationError(null);
              }}
              className="w-full p-3 text-sm radius-token border resize-none focus-visible:outline-2"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
              placeholder="Write a note to encrypt locally..."
            />
            <div className="flex items-center justify-between text-xs font-mono-tabular" style={{ color: 'var(--text-muted)' }}>
              <span>{new TextEncoder().encode(message).byteLength} bytes UTF-8</span>
              <span>AES-256-GCM (+16 byte auth tag)</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={passphraseId} className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                Passphrase
              </label>
              <button
                type="button"
                onClick={() => {
                  const next = generateDemoPassphrase();
                  setPassphrase(next);
                  setShowPassphrase(true);
                  if (validationError) setValidationError(null);
                }}
                className="inline-flex items-center gap-1 text-xs underline underline-offset-2 min-h-[32px] cursor-pointer hover:text-[var(--text-primary)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <KeyIcon className="w-3.5 h-3.5" />
                <span>Generate</span>
              </button>
            </div>
            <div className="flex items-stretch gap-2">
              <div className="relative flex-1 min-w-0">
                <Input
                  id={passphraseId}
                  type={showPassphrase ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  value={passphrase}
                  onChange={(e) => {
                    setPassphrase(e.target.value);
                    if (validationError) setValidationError(null);
                  }}
                  className="font-mono-tabular text-xs pr-11"
                  placeholder="At least 8 characters"
                />
                <button
                  type="button"
                  onClick={() => setShowPassphrase((v) => !v)}
                  aria-label={showPassphrase ? 'Hide passphrase' : 'Show passphrase'}
                  className="absolute right-0 top-0 h-full w-11 inline-flex items-center justify-center cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {showPassphrase ? (
                    <EyeOffIcon className="w-4 h-4" />
                  ) : (
                    <EyeIcon className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
            {result && passphrase !== result.encryptedWithPassphrase && (
              <p className="text-xs" style={{ color: 'var(--status-warning)' }}>
                Passphrase modified. Click Decrypt &amp; verify to watch the GCM tag reject it.
              </p>
            )}
          </div>

          {validationError && (
            <p className="text-xs" role="alert" style={{ color: 'var(--status-danger)' }}>
              {validationError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <Button
              type="button"
              disabled={isBusy}
              onClick={() => void runEncrypt()}
            >
              {result ? <RefreshIcon className="w-4 h-4" /> : <LockIcon className="w-4 h-4" />}
              <TextMorph text={result ? 'Re-encrypt (new IV)' : 'Encrypt locally'} />
            </Button>

            {result && (
              <Button
                type="button"
                variant="outline"
                disabled={isBusy}
                onClick={() => void runDecrypt()}
              >
                <UnlockIcon className="w-4 h-4" />
                <span>Decrypt &amp; verify</span>
              </Button>
            )}
          </div>

          <p
            aria-live="polite"
            className="text-xs font-mono-tabular pt-1"
            style={{ color: 'var(--text-muted)' }}
          >
            {statusMessage}
          </p>
        </div>

        {/* Right: Output Comparison Panel */}
        <div
          className="lg:col-span-6 p-5 sm:p-6 flex flex-col justify-between gap-5"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          {activeView === 'browser' ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                  In-memory browser state
                </span>
                <span
                  className="text-xs font-mono-tabular"
                  style={{
                    color:
                      decryptState.status === 'ok'
                        ? 'var(--status-success)'
                        : decryptState.status === 'error'
                          ? 'var(--status-danger)'
                          : 'var(--text-muted)',
                  }}
                >
                  {decryptState.status === 'ok'
                    ? 'Verified plaintext'
                    : decryptState.status === 'error'
                      ? 'Tag mismatch'
                      : result
                        ? 'Key derived in RAM'
                        : 'Awaiting encryption'}
                </span>
              </div>

              {decryptState.status === 'error' ? (
                <div
                  role="alert"
                  className="p-4 radius-token border text-sm space-y-1"
                  style={{
                    borderColor: 'var(--status-danger)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--status-danger)',
                  }}
                >
                  <p className="font-semibold">Decryption rejected</p>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    {decryptState.text}
                  </p>
                </div>
              ) : (
                <div
                  className="p-4 radius-token border text-sm leading-relaxed min-h-[112px] break-words"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                  }}
                >
                  {decryptState.status === 'ok' ? decryptState.text : message || 'Empty payload'}
                </div>
              )}

              <dl className="grid grid-cols-2 gap-4 pt-2 text-xs">
                <div className="space-y-1">
                  <dt style={{ color: 'var(--text-muted)' }}>Passphrase stored</dt>
                  <dd className="font-mono-tabular font-medium" style={{ color: 'var(--text-primary)' }}>
                    Never (memory only)
                  </dd>
                </div>
                <div className="space-y-1">
                  <dt style={{ color: 'var(--text-muted)' }}>PBKDF2 derivation</dt>
                  <dd className="font-mono-tabular font-medium" style={{ color: 'var(--text-primary)' }}>
                    {result ? `${result.deriveMs} ms` : `${PBKDF2_ITERATIONS.toLocaleString()} rounds`}
                  </dd>
                </div>
              </dl>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b" style={{ borderColor: 'var(--border-hairline)' }}>
                <span className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--text-secondary)' }}>
                  Opaque payload sent to R2 / D1
                </span>
                {result && (
                  <button
                    type="button"
                    onClick={() => void handleCopyCipher()}
                    className="inline-flex items-center gap-1 text-xs min-h-[32px] cursor-pointer hover:text-[var(--text-primary)]"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {copiedCipher ? <CheckIcon className="w-3.5 h-3.5" /> : <CopyIcon className="w-3.5 h-3.5" />}
                    <span>{copiedCipher ? 'Copied' : 'Copy base64'}</span>
                  </button>
                )}
              </div>

              {result ? (
                <>
                  <div
                    className="p-3.5 radius-token border font-mono-tabular text-xs leading-relaxed break-all max-h-[140px] overflow-y-auto"
                    style={{
                      borderColor: 'var(--border-hairline)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                    }}
                  >
                    {result.ciphertextBase64}
                  </div>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono-tabular">
                    <div className="space-y-0.5 min-w-0">
                      <dt style={{ color: 'var(--text-muted)' }}>IV (12 random bytes)</dt>
                      <dd className="truncate" style={{ color: 'var(--text-secondary)' }} title={result.ivHex}>
                        {result.ivHex}
                      </dd>
                    </div>
                    <div className="space-y-0.5 min-w-0">
                      <dt style={{ color: 'var(--text-muted)' }}>Salt (16 random bytes)</dt>
                      <dd className="truncate" style={{ color: 'var(--text-secondary)' }} title={result.saltBase64}>
                        {result.saltBase64}
                      </dd>
                    </div>
                    <div className="space-y-0.5">
                      <dt style={{ color: 'var(--text-muted)' }}>Blob size</dt>
                      <dd style={{ color: 'var(--text-secondary)' }}>
                        {result.plaintextBytes} B &rarr; {result.ciphertextBytes} B
                      </dd>
                    </div>
                    <div className="space-y-0.5">
                      <dt style={{ color: 'var(--text-muted)' }}>AES-GCM time</dt>
                      <dd style={{ color: 'var(--text-secondary)' }}>
                        {result.encryptMs} ms (derive: {result.deriveMs} ms)
                      </dd>
                    </div>
                  </dl>
                </>
              ) : (
                <div
                  className="p-6 radius-token border border-dashed text-center space-y-2"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: 'var(--text-secondary)',
                  }}
                >
                  <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
                    No ciphertext generated yet
                  </p>
                  <p className="text-xs max-w-[38ch] mx-auto">
                    Click Encrypt locally to derive a 256-bit key and inspect the random IV, salt, and ciphertext bytes.
                  </p>
                </div>
              )}
            </div>
          )}

          <div
            className="flex items-start gap-2 pt-3 border-t text-xs"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-muted)',
            }}
          >
            <ShieldCheckIcon className="w-4 h-4 shrink-0 mt-0.5" />
            <p>
              Try changing a single character of the passphrase after encrypting and clicking Decrypt &amp; verify. AES-256-GCM rejects tampered ciphertext or wrong keys before outputting plaintext.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
