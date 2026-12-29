import { Modal } from './Modal';
import { Button } from './ui/button';
import { HoldToDeleteButton } from './ui/hold-to-delete-button';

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
      <div className="space-y-4 pt-2">
        {destructive && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            Press and hold the delete button (or hold Space/Enter) to prevent accidental removal.
          </p>
        )}
        <div className="flex items-center justify-end gap-3">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {destructive ? (
            <HoldToDeleteButton
              label={`Hold to ${confirmLabel}`}
              holdingLabel="Keep holding..."
              onConfirm={onConfirm}
              busy={busy}
            />
          ) : (
            <Button onClick={onConfirm} disabled={busy}>
              {busy ? 'Working...' : confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
