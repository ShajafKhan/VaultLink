import { useEffect, useRef, useState } from 'react';
import { CloseIcon, UndoIcon } from '../Icons';

export interface ToastMessage {
  id: string;
  message: string;
  tone?: 'default' | 'success' | 'warning' | 'danger';
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

interface ToastViewportProps {
  toasts: readonly ToastMessage[];
  onDismiss: (id: string) => void;
}

function ToastItem({ toast, onDismiss }: { toast: ToastMessage; onDismiss: (id: string) => void }) {
  const [closing, setClosing] = useState(false);
  const pausedRef = useRef(false);
  const remainingRef = useRef(toast.durationMs ?? 7000);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);

  const triggerDismiss = () => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(() => onDismiss(toast.id), 190);
  };

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const startTimer = () => {
    clearTimer();
    if (remainingRef.current <= 0) return;
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      if (!pausedRef.current) {
        triggerDismiss();
      }
    }, remainingRef.current);
  };

  const pauseTimer = () => {
    if (pausedRef.current) return;
    pausedRef.current = true;
    clearTimer();
    const elapsed = Date.now() - startedAtRef.current;
    remainingRef.current = Math.max(1500, remainingRef.current - elapsed);
  };

  const resumeTimer = () => {
    if (!pausedRef.current) return;
    pausedRef.current = false;
    startTimer();
  };

  useEffect(() => {
    startTimer();
    return () => clearTimer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id]);

  const borderColor =
    toast.tone === 'success'
      ? 'var(--status-success)'
      : toast.tone === 'warning'
        ? 'var(--status-warning)'
        : toast.tone === 'danger'
          ? 'var(--status-danger)'
          : 'var(--border-hairline)';

  return (
    <div
      role="status"
      aria-live="polite"
      data-closing={closing ? 'true' : 'false'}
      onMouseEnter={pauseTimer}
      onMouseLeave={resumeTimer}
      onFocusCapture={pauseTimer}
      onBlurCapture={resumeTimer}
      className="toast-item flex items-center gap-3 px-4 py-2.5 radius-token border text-sm"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor,
        color: 'var(--text-primary)',
      }}
    >
      <span className="flex-1 min-w-0 leading-snug">{toast.message}</span>
      {toast.actionLabel && toast.onAction && (
        <button
          type="button"
          onClick={() => {
            toast.onAction?.();
            triggerDismiss();
          }}
          className="btn-transition inline-flex items-center gap-1.5 px-2.5 min-h-[36px] radius-token border text-xs font-semibold whitespace-nowrap cursor-pointer hover:bg-[var(--bg-subtle)]"
          style={{
            borderColor: 'var(--accent-primary)',
            color: 'var(--text-primary)',
          }}
        >
          <UndoIcon className="w-3.5 h-3.5" />
          <span>{toast.actionLabel}</span>
        </button>
      )}
      <button
        type="button"
        onClick={triggerDismiss}
        aria-label="Dismiss notification"
        className="btn-transition inline-flex items-center justify-center min-w-[36px] min-h-[36px] -mr-1.5 radius-token cursor-pointer hover:bg-[var(--bg-subtle)]"
        style={{ color: 'var(--text-muted)' }}
      >
        <CloseIcon className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

/**
 * Accessible toast stack region pinned inside safe-area bounds.
 * Auto-dismiss pauses on hover or keyboard focus.
 */
export function ToastViewport({ toasts, onDismiss }: ToastViewportProps) {
  if (toasts.length === 0) return null;

  return (
    <div role="region" aria-label="Notifications" className="toast-region">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
