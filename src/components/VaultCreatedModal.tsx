import { useState } from 'react';
import { formatDate } from '../crypto/engine';
import { FeedbackModal } from './FeedbackModal';
import { CheckIcon, CopyIcon, ExternalLinkIcon, LinkIcon } from './Icons';
import { Modal } from './Modal';
import { QrCode } from './QrCode';
import { Button } from './ui/button';

interface VaultCreatedModalProps {
  open: boolean;
  onClose: () => void;
  vaultId: string;
  expiresAt: string;
  title?: string;
  onOpenVault?: () => void;
}

function formatExpiry(iso: string): string {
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

export function VaultCreatedModal({
  open,
  onClose,
  vaultId,
  expiresAt,
  title = 'Vault ready to share',
  onOpenVault,
}: VaultCreatedModalProps) {
  const [copied, setCopied] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const shareUrl = `${window.location.origin}/v/${vaultId}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const input = document.getElementById('vault-share-url-input') as HTMLInputElement | null;
      input?.select();
    }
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
                    {copied ? 'Copied' : 'Copy'}
                  </Button>
                </div>
                <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>
                  Send the passphrase in a separate app (for example, SMS or Signal instead of the same email).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
                <span>
                  ID: <span className="font-mono-tabular">{vaultId}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Expires {formatExpiry(expiresAt)}</span>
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
