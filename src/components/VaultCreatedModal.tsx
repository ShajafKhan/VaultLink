import { useState } from 'react';
import { formatDate } from '../crypto/engine';
import { CopyIcon } from './Icons';
import { Modal } from './Modal';
import { QrCode } from './QrCode';

interface VaultCreatedModalProps {
  open: boolean;
  onClose: () => void;
  vaultId: string;
  expiresAt: string;
  title?: string;
  onOpenVault?: () => void;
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
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      description="Anyone with this link and your passphrase can view and manage the folder. VaultLink cannot recover a lost passphrase."
    >
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-6">
          <div className="shrink-0">
            <QrCode value={shareUrl} size={136} />
          </div>
          <div className="space-y-3 min-w-0 flex-1 w-full">
            <div>
              <label
                htmlFor="vault-share-url-input"
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--text-secondary)' }}
              >
                Shareable link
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
                <button
                  type="button"
                  onClick={handleCopy}
                  className="btn-transition inline-flex items-center gap-1.5 px-3.5 min-h-[44px] radius-token border text-xs font-medium whitespace-nowrap shrink-0 hover:bg-[var(--bg-subtle)]"
                  style={{
                    borderColor: 'var(--border-hairline)',
                    color: copied ? 'var(--status-success)' : 'var(--text-primary)',
                  }}
                >
                  <CopyIcon className="w-3.5 h-3.5" />
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span>
                ID: <span className="font-mono-tabular">{vaultId}</span>
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">Expires {formatDate(expiresAt)}</span>
            </div>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t"
          style={{ borderColor: 'var(--border-hairline)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="btn-transition px-4 min-h-[44px] radius-token border text-sm font-medium hover:bg-[var(--bg-subtle)]"
            style={{
              borderColor: 'var(--border-hairline)',
              color: 'var(--text-primary)',
            }}
          >
            Close
          </button>
          {onOpenVault && (
            <button
              type="button"
              onClick={onOpenVault}
              className="btn-transition px-4 min-h-[44px] radius-token text-sm font-medium whitespace-nowrap"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-fg)',
              }}
            >
              Open Vault
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
