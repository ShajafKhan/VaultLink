import { Modal } from './Modal';

interface ConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel: string;
  busy?: boolean;
  destructive?: boolean;
}

export function ConfirmModal({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  busy = false,
  destructive = false,
}: ConfirmModalProps) {
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} maxWidthClass="max-w-md">
      <div className="flex items-center justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="btn-transition px-4 min-h-[44px] radius-token border text-sm font-medium hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          style={{
            borderColor: 'var(--border-hairline)',
            color: 'var(--text-primary)',
          }}
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="btn-transition px-4 min-h-[44px] radius-token text-sm font-medium disabled:opacity-60"
          style={{
            backgroundColor: destructive ? 'var(--status-danger)' : 'var(--accent-primary)',
            color: destructive ? 'oklch(0.98 0.005 25)' : 'var(--accent-fg)',
          }}
        >
          {busy ? 'Working...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
