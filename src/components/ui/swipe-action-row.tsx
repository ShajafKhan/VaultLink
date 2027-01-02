import { type ReactNode, useEffect, useRef, useState } from 'react';

export interface SwipeActionItem {
  id: string;
  label: string;
  ariaLabel: string;
  icon?: ReactNode;
  onClick: () => void;
  tone?: 'default' | 'danger' | 'accent';
}

interface SwipeActionRowProps {
  children: ReactNode;
  actions: readonly SwipeActionItem[];
  surface?: 'canvas' | 'surface';
  showHint?: boolean;
  className?: string;
}

/**
 * Native CSS Scroll Snap swipe-to-reveal row for mobile viewports.
 * Includes a subtle edge peek indicator and optional one-time nudge hint so
 * users immediately discover actions behind a horizontal swipe.
 */
export function SwipeActionRow({
  children,
  actions,
  surface = 'canvas',
  showHint = false,
  className = '',
}: SwipeActionRowProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const onScroll = () => {
      setPanelOpen(el.scrollLeft > 24);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  const closePanel = () => {
    scrollerRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
  };

  if (actions.length === 0) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div
      ref={scrollerRef}
      className={`swipe-reveal ${showHint ? 'swipe-hint-nudge' : ''} ${className}`.trim()}
    >
      <div
        className={`swipe-reveal-content ${surface === 'surface' ? 'swipe-reveal-content--surface' : ''}`}
      >
        {children}
        {!panelOpen && <span aria-hidden="true" className="swipe-edge-cue" />}
      </div>
      <div className="swipe-reveal-panel" role="group" aria-label="Swipe actions">
        {actions.map((action) => {
          const bg =
            action.tone === 'danger'
              ? 'var(--status-danger)'
              : action.tone === 'accent'
                ? 'var(--accent-primary)'
                : 'var(--bg-subtle)';
          const fg =
            action.tone === 'danger'
              ? 'var(--danger-fg)'
              : action.tone === 'accent'
                ? 'var(--accent-fg)'
                : 'var(--text-primary)';
          return (
            <button
              key={action.id}
              type="button"
              tabIndex={panelOpen ? 0 : -1}
              aria-label={action.ariaLabel}
              onClick={() => {
                closePanel();
                action.onClick();
              }}
              className="btn-transition flex flex-col items-center justify-center gap-1 min-w-[68px] px-3 text-xs font-medium cursor-pointer border-l"
              style={{
                backgroundColor: bg,
                color: fg,
                borderColor: 'var(--border-hairline)',
              }}
            >
              {action.icon}
              <span>{action.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
