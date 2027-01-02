import { useState } from 'react';
import { formatDate } from '../crypto/engine';
import { isNeverExpire } from '../shared/schemas';
import { FeedbackModal } from './FeedbackModal';
import { CheckIcon, ClockIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, LinkIcon } from './Icons';
import { Modal } from './Modal';
import { QrCode } from './QrCode';
import { Button } from './ui/button';
import { TextDecode, TextMorph } from './ui/text-motion';

interface VaultCreatedModalProps {
  open: boolean;
  onClose: () => void;
  vaultId: string;
  expiresAt: string;
  title?: string;
  onOpenVault?: () => void;
  onCopied?: () => void;
}

function formatExpiry(iso: string): string {
  if (isNeverExpire(iso)) return 'Never';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return formatDate(iso);
  const hoursLeft = (ms - Date.now()) / (1000 * 60 * 60);
  if (hoursLeft > 0 && hoursLeft <= 48) {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(ms));
  }
  return formatDate(iso);
}

function toIcsUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

function escapeIcsText(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function triggerDownload(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function VaultCreatedModal({
  open,
  onClose,
  vaultId,
  expiresAt,
  title = 'Vault ready to share',
  onOpenVault,
  onCopied,
}: VaultCreatedModalProps) {
  const [copied, setCopied] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const shareUrl = `${window.location.origin}/v/${vaultId}`;
  const safeFileId = vaultId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'vault';

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onCopied?.();
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const input = document.getElementById('vault-share-url-input') as HTMLInputElement | null;
      input?.select();
    }
  }

  function handleSaveReceipt() {
    const expiryMs = Date.parse(expiresAt);
    const expiryLine = Number.isNaN(expiryMs)
      ? expiresAt
      : `${new Date(expiryMs).toISOString()} (${formatExpiry(expiresAt)})`;
    // Never include any passphrase in downloaded receipts.
    const text = [
      'VaultLink Receipt',
      `Vault URL: ${shareUrl}`,
      `Expires: ${expiryLine}`,
      '',
      'Note: Your passphrase is intentionally omitted from this receipt.',
    ].join('\n');
    triggerDownload(text, 'text/plain;charset=utf-8', `vaultlink-receipt-${safeFileId}.txt`);
  }

  function handleDownloadReminder() {
    const expiryMs = Date.parse(expiresAt);
    if (Number.isNaN(expiryMs)) return;
    const nowMs = Date.now();
    const hoursLeft = (expiryMs - nowMs) / (1000 * 60 * 60);
    // 12 hours before expiry for 24h TTL vaults; otherwise 3 days before expiry.
    const leadMs = hoursLeft <= 36 ? 12 * 60 * 60 * 1000 : 3 * 24 * 60 * 60 * 1000;
    const startMs = Math.max(nowMs + 5 * 60 * 1000, expiryMs - leadMs);
    const startDate = new Date(startMs);
    const endDate = new Date(startMs + 30 * 60 * 1000);
    const stampDate = new Date(nowMs);
    const summary = escapeIcsText('VaultLink expiry reminder');
    const description = escapeIcsText(
      `Your encrypted vault expires on ${formatExpiry(expiresAt)}.\nLink: ${shareUrl}\nPassphrase is intentionally not included.`
    );
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//VaultLink//Expiry Reminder//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:vaultlink-expiry-${safeFileId}@vaultlink`,
      `DTSTAMP:${toIcsUtc(stampDate)}`,
      `DTSTART:${toIcsUtc(startDate)}`,
      `DTEND:${toIcsUtc(endDate)}`,
      `SUMMARY:${summary}`,
      `DESCRIPTION:${description}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${summary}`,
      'TRIGGER:PT0M',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\r\n');
    triggerDownload(ics, 'text/calendar;charset=utf-8', `vaultlink-reminder-${safeFileId}.ics`);
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={title}
        description="Anyone with this link and your passphrase can view and manage the folder. VaultLink cannot recover a lost passphrase."
      >
        <div className="space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
            <div className="shrink-0 p-2 radius-token border" style={{ borderColor: 'var(--border-hairline)', backgroundColor: 'var(--bg-canvas)' }}>
              <QrCode value={shareUrl} size={132} />
            </div>
            <div className="space-y-3 min-w-0 flex-1 w-full">
              <div>
                <label
                  htmlFor="vault-share-url-input"
                  className="flex items-center gap-1.5 text-xs font-medium mb-1.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <LinkIcon className="w-3.5 h-3.5" />
                  <span>Shareable link</span>
                </label>
                <div className="flex items-stretch gap-2">
                  <input
                    id="vault-share-url-input"
                    type="text"
                    readOnly
                    value={shareUrl}
                    onFocus={(e) => e.currentTarget.select()}
                    className="font-mono-tabular text-xs px-3 py-2.5 min-h-[44px] flex-1 min-w-0 radius-token border"
                    style={{
                      backgroundColor: 'var(--bg-canvas)',
                      borderColor: 'var(--border-hairline)',
                      color: 'var(--text-primary)',
                    }}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleCopy}
                    className="shrink-0"
                    style={{
                      color: copied ? 'var(--status-success)' : 'var(--text-primary)',
                      borderColor: copied ? 'var(--status-success)' : undefined,
                    }}
                  >
                    {copied ? (
                      <CheckIcon className="w-3.5 h-3.5 check-pop" />
                    ) : (
                      <CopyIcon className="w-3.5 h-3.5" />
                    )}
                    <TextMorph text={copied ? 'Copied' : 'Copy'} />
                  </Button>
                </div>
                <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                  Send the passphrase in a separate app (for example, SMS or Signal instead of the same email).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>
                  ID: <TextDecode text={vaultId} className="font-mono-tabular" />
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {isNeverExpire(expiresAt) ? 'Never expires' : `Expires ${formatExpiry(expiresAt)}`}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button variant="outline" size="sm" onClick={handleSaveReceipt}>
                  <DownloadIcon className="w-3.5 h-3.5" />
                  Save Receipt (.txt)
                </Button>
                {!isNeverExpire(expiresAt) && (
                  <Button variant="outline" size="sm" onClick={handleDownloadReminder}>
                    <ClockIcon className="w-3.5 h-3.5" />
                    Expiry Reminder (.ics)
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <Button variant="outline" onClick={onClose}>
              Close
            </Button>
            {onOpenVault && (
              <Button onClick={onOpenVault}>
                <span>Open Vault</span>
                <ExternalLinkIcon className="w-3.5 h-3.5" />
              </Button>
            )}
          </div>

          <div className="text-center">
            <button
              type="button"
              onClick={() => setFeedbackOpen(true)}
              className="text-xs underline inline-flex items-center justify-center min-h-[44px] px-2 hover:text-[var(--text-primary)] cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
            >
              First time using VaultLink? Share quick feedback
            </button>
          </div>
        </div>
      </Modal>
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </>
  );
}
