import { type KeyboardEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { cn } from '../../lib/utils';

interface HoldToDeleteButtonProps {
  label: string;
  holdingLabel?: string;
  holdDurationMs?: number;
  onConfirm: () => void;
  disabled?: boolean;
  busy?: boolean;
  className?: string;
  size?: 'default' | 'sm';
}

export function HoldToDeleteButton({
  label,
  holdingLabel = 'Keep holding...',
  holdDurationMs = 1100,
  onConfirm,
  disabled = false,
  busy = false,
  className,
  size = 'default',
}: HoldToDeleteButtonProps) {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [completed, setCompleted] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const confirmedRef = useRef(false);

  const stopHold = useCallback((reset = true) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    if (reset) {
      setProgress(0);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const beginHold = useCallback(() => {
    if (disabled || busy || confirmedRef.current) return;
    setHolding(true);
    setCompleted(false);
    startTimeRef.current = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTimeRef.current;
      const ratio = Math.min(1, elapsed / holdDurationMs);
      setProgress(ratio);

      if (ratio >= 1) {
        confirmedRef.current = true;
        setCompleted(true);
        stopHold(false);
        onConfirm();
        window.setTimeout(() => {
          confirmedRef.current = false;
          setCompleted(false);
          setProgress(0);
        }, 400);
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [busy, disabled, holdDurationMs, onConfirm, stopHold]);

  function handlePointerDown(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    beginHold();
  }

  function handlePointerUp() {
    if (!confirmedRef.current) stopHold(true);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
      e.preventDefault();
      beginHold();
    }
  }

  function handleKeyUp(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      if (!confirmedRef.current) stopHold(true);
    }
  }

  return (
    <button
      type="button"
      disabled={disabled || busy}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerUp}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onContextMenu={(e) => e.preventDefault()}
      aria-label={`${label}. Hold for ${Math.round(holdDurationMs / 100) / 10} seconds to confirm.`}
      className={cn(
        'btn-transition relative overflow-hidden inline-flex items-center justify-center gap-2 radius-token border font-medium whitespace-nowrap select-none touch-none cursor-pointer',
        size === 'sm' ? 'min-h-[44px] px-3 text-xs' : 'min-h-[44px] px-4 text-sm',
        'border-[var(--status-danger)]/45 text-[var(--status-danger)] bg-[var(--bg-surface)]',
        'hover:bg-[var(--status-danger)]/8 hover:border-[var(--status-danger)]',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        holding && 'hold-shaking border-[var(--status-danger)]',
        className
      )}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 origin-left pointer-events-none"
        style={{
          backgroundColor: 'var(--status-danger)',
          transform: `scaleX(${progress})`,
          transition: holding ? 'none' : 'transform 180ms ease-out',
        }}
      />

      <span className="relative z-10 inline-flex items-center gap-1.5">
        <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>
          {busy
            ? 'Deleting...'
            : completed
              ? 'Deleted'
              : holding
                ? holdingLabel
                : label}
        </span>
      </span>

      {/* High-contrast light label revealed precisely over the filled bar */}
      {progress > 0 && (
        <span
          aria-hidden="true"
          className="absolute inset-0 z-20 inline-flex items-center justify-center gap-1.5 pointer-events-none"
          style={{
            color: 'oklch(0.98 0.005 25)',
            clipPath: `inset(0 ${Math.max(0, (1 - progress) * 100)}% 0 0)`,
          }}
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>
            {busy
              ? 'Deleting...'
              : completed
                ? 'Deleted'
                : holding
                  ? holdingLabel
                  : label}
          </span>
        </span>
      )}
    </button>
  );
}
