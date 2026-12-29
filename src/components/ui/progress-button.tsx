import { type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { cn } from '../../lib/utils';

interface ProgressButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  progress?: number | null; // 0..100 when active
  busy?: boolean;
  busyLabel?: string;
  done?: boolean;
  doneLabel?: string;
  children: ReactNode;
}

export function ProgressButton({
  progress = null,
  busy = false,
  busyLabel = 'Working...',
  done = false,
  doneLabel = 'Done',
  className,
  disabled,
  type = 'submit',
  children,
  ...props
}: ProgressButtonProps) {
  const clamped =
    progress !== null && Number.isFinite(progress)
      ? Math.max(0, Math.min(100, Math.round(progress)))
      : null;

  return (
    <button
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cn(
        'btn-transition relative overflow-hidden inline-flex items-center gap-2 radius-token text-sm font-semibold min-h-[46px] px-5 whitespace-nowrap select-none cursor-pointer',
        'disabled:cursor-not-allowed',
        busy
          ? 'min-w-[230px] justify-between px-4 bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)]'
          : done
            ? 'justify-center bg-[var(--status-success)] text-[var(--accent-fg)]'
            : 'justify-center bg-[var(--accent-primary)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] active:bg-[var(--accent-active)]',
        className
      )}
      {...props}
    >
      {/* GPU-accelerated determinate progress fill */}
      {busy && (
        <span
          aria-hidden="true"
          className="progress-btn-fill absolute inset-0 origin-left pointer-events-none"
          style={{
            backgroundColor: 'var(--accent-primary)',
            opacity: 0.22,
            transform: `scaleX(${clamped !== null ? clamped / 100 : 0.35})`,
          }}
        />
      )}

      {/* Subtle indeterminate sweep when progress number isn't known */}
      {busy && clamped === null && (
        <span
          aria-hidden="true"
          className="progress-indeterminate absolute inset-y-0 left-0 w-1/2 pointer-events-none"
        />
      )}

      <span className="relative z-10 inline-flex items-center gap-2 min-w-0 truncate">
        {busy ? (
          <>
            <Loader2 className="w-4 h-4 shrink-0 animate-spin" aria-hidden="true" />
            <span className="truncate">{busyLabel}</span>
          </>
        ) : done ? (
          <>
            <Check className="w-4 h-4 shrink-0 check-pop" aria-hidden="true" />
            <span>{doneLabel}</span>
          </>
        ) : (
          children
        )}
      </span>

      {busy && clamped !== null && (
        <span className="relative z-10 text-xs font-mono-tabular pl-2 shrink-0 opacity-90">
          {clamped}%
        </span>
      )}
    </button>
  );
}
