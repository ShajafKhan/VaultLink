import { type FormEvent, useState } from 'react';
import { ApiError, reportVault } from '../api/client';
import type { ReportReason } from '../shared/schemas';
import { Modal } from './Modal';

interface ReportModalProps {
  open: boolean;
  onClose: () => void;
  vaultId: string;
}

const REASON_OPTIONS: { value: ReportReason; label: string }[] = [
  { value: 'malware', label: 'Malware or malicious files' },
  { value: 'phishing', label: 'Phishing or fraud' },
  { value: 'illegal_content', label: 'Illegal content' },
  { value: 'harassment', label: 'Harassment or abuse' },
  { value: 'other', label: 'Other policy violation' },
];

export function ReportModal({ open, onClose, vaultId }: ReportModalProps) {
  const [reason, setReason] = useState<ReportReason>('malware');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await reportVault(vaultId, {
        reason,
        note: note.trim() || undefined,
      });
      setSubmitted(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to submit report right now.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleClose() {
    setSubmitted(false);
    setError(null);
    setNote('');
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Report vault"
      description={`Vault ID: ${vaultId}. Reports are logged without viewing encrypted contents.`}
    >
      {submitted ? (
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-primary)' }}>
            Report received. Thank you for helping keep VaultLink safe.
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleClose}
              className="btn-transition px-4 min-h-[44px] radius-token text-sm font-medium"
              style={{
                backgroundColor: 'var(--accent-primary)',
                color: 'var(--accent-fg)',
              }}
            >
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="report-reason"
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--text-secondary)' }}
            >
              Reason
            </label>
            <select
              id="report-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value as ReportReason)}
              className="w-full px-3 min-h-[44px] radius-token border text-sm"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              {REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="report-note"
              className="block text-xs font-medium mb-1.5"
              style={{ color: 'var(--text-secondary)' }}
            >
              Optional context (max 500 characters)
            </label>
            <textarea
              id="report-note"
              rows={3}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2.5 radius-token border text-sm resize-y"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
              placeholder="Describe the concern without including passphrases."
            />
          </div>

          {error && (
            <p className="text-sm" role="alert" style={{ color: 'var(--status-danger)' }}>
              {error}
            </p>
          )}

          <div
            className="flex items-center justify-end gap-3 pt-4 border-t"
            style={{ borderColor: 'var(--border-hairline)' }}
          >
            <button
              type="button"
              onClick={handleClose}
              className="btn-transition px-4 min-h-[44px] radius-token border text-sm font-medium hover:bg-[var(--bg-subtle)]"
              style={{
                borderColor: 'var(--border-hairline)',
                color: 'var(--text-primary)',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-transition px-4 min-h-[44px] radius-token text-sm font-medium disabled:opacity-60"
              style={{
                backgroundColor: 'var(--status-danger)',
                color: 'oklch(0.98 0.005 25)',
              }}
            >
              {submitting ? 'Submitting...' : 'Submit Report'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
