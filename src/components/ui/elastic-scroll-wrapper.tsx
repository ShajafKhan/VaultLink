import { type ReactNode, useEffect, useRef } from 'react';

interface ElasticScrollWrapperProps {
  children: ReactNode;
}

const MAX_PULL_PX = 42;
const DAMPING = 0.28;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function hasOpenModal(): boolean {
  return Boolean(document.querySelector('[role="dialog"], dialog[open]'));
}

export function ElasticScrollWrapper({ children }: ElasticScrollWrapperProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let pullY = 0;
    let resetTimer: number | null = null;
    let touchStartY: number | null = null;

    const applyTransform = (offset: number, springBack: boolean) => {
      pullY = offset;
      el.style.transition = springBack
        ? 'transform 420ms cubic-bezier(0.22, 1.4, 0.36, 1)'
        : 'none';
      el.style.transform = offset === 0 ? '' : `translate3d(0, ${offset}px, 0)`;
    };

    const scheduleSnapBack = (delayMs = 90) => {
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        applyTransform(0, true);
      }, delayMs);
    };

    const dampPull = (raw: number) => {
      const sign = raw >= 0 ? 1 : -1;
      return sign * Math.min(MAX_PULL_PX, Math.pow(Math.abs(raw), 0.78) * DAMPING * 2.2);
    };

    const isAtTop = () => window.scrollY <= 1;
    const isAtBottom = () =>
      window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;

    const onWheel = (e: WheelEvent) => {
      if (prefersReducedMotion() || hasOpenModal()) return;
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;

      const pullingDown = e.deltaY < 0 && isAtTop();
      const pullingUp = e.deltaY > 0 && isAtBottom();

      if (pullingDown || pullingUp) {
        const next = dampPull(pullY - e.deltaY * 0.45);
        applyTransform(next, false);
        scheduleSnapBack(100);
      } else if (pullY !== 0) {
        applyTransform(0, true);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (prefersReducedMotion() || hasOpenModal()) return;
      touchStartY = e.touches[0]?.clientY ?? null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (touchStartY === null || prefersReducedMotion() || hasOpenModal()) return;
      const currentY = e.touches[0]?.clientY;
      if (currentY === undefined) return;
      const delta = currentY - touchStartY;

      if (delta > 0 && isAtTop()) {
        applyTransform(dampPull(delta), false);
      } else if (delta < 0 && isAtBottom()) {
        applyTransform(dampPull(delta), false);
      }
    };

    const onTouchEnd = () => {
      touchStartY = null;
      if (pullY !== 0) {
        applyTransform(0, true);
      }
    };

    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  return (
    <div ref={containerRef} className="min-h-screen flex flex-col will-change-transform">
      {children}
    </div>
  );
}
