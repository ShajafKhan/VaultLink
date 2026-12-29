import type { MouseEvent } from 'react';
import type { BreadcrumbItem } from '../shared/seo';

interface BreadcrumbProps {
  items: readonly BreadcrumbItem[];
  onNavigate: (path: string) => void;
}

export function shouldInterceptLink(e: MouseEvent<HTMLAnchorElement>): boolean {
  return !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
}

export function Breadcrumb({ items, onNavigate }: BreadcrumbProps) {
  if (items.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="text-xs" style={{ color: 'var(--text-muted)' }}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={item.href} className="inline-flex items-center gap-2">
              {idx > 0 && (
                <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>
                  /
                </span>
              )}
              {isLast ? (
                <span aria-current="page" style={{ color: 'var(--text-secondary)' }}>
                  {item.label}
                </span>
              ) : (
                <a
                  href={item.href}
                  onClick={(e) => {
                    if (!shouldInterceptLink(e)) return;
                    e.preventDefault();
                    onNavigate(item.href);
                  }}
                  className="hover:underline inline-flex items-center min-h-[44px] -my-2.5"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {item.label}
                </a>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
