import { type ReactNode, useEffect, useRef } from 'react';

interface ElasticScrollWrapperProps {
  children: ReactNode;
  className?: string;
}

const MAX_PULL_PX = 36;
const DAMPING = 0.25;

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function hasOpenModal(): boolean {
  return Boolean(document.querySelector('[role="dialog"], dialog[open]'));
}

export function ElasticScrollWrapper({ children, className = '' }: ElasticScrollWrapperProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let rawPull = 0;
    let pullY = 0;
    let resetTimer: number | null = null;
    let touchStartY: number | null = null;

    const applyTransform = (offset: number, springBack: boolean) => {
      pullY = offset;
      if (offset === 0) {
        rawPull = 0;
      }
      el.style.willChange = offset === 0 && !springBack ? 'auto' : 'transform';
      el.style.transition = springBack
        ? 'transform 380ms cubic-bezier(0.22, 1.35, 0.36, 1)'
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
      return sign * Math.min(MAX_PULL_PX, Math.pow(Math.abs(raw), 0.78) * DAMPING * 2.1);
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
        rawPull = Math.max(-220, Math.min(220, rawPull - e.deltaY * 0.4));
        applyTransform(dampPull(rawPull), false);
        scheduleSnapBack(100);
      } else if (pullY !== 0) {
        applyTransform(0, true);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || prefersReducedMotion() || hasOpenModal()) {
        touchStartY = null;
        return;
      }
      touchStartY = e.touches[0]?.clientY ?? null;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (touchStartY === null || e.touches.length !== 1 || prefersReducedMotion() || hasOpenModal()) return;
      const currentY = e.touches[0]?.clientY;
      if (currentY === undefined) return;
      const delta = currentY - touchStartY;

      if ((delta > 0 && isAtTop()) || (delta < 0 && isAtBottom())) {
        rawPull = delta;
        applyTransform(dampPull(delta), false);
      } else if (pullY !== 0) {
        applyTransform(0, true);
        touchStartY = null;
      }
    };

    const onTouchEnd = () => {
      touchStartY = null;
      if (pullY !== 0) {
        applyTransform(0, true);
      }
    };

    const onTransitionEnd = (e: TransitionEvent) => {
      if (e.target === el && e.propertyName === 'transform' && pullY === 0) {
        el.style.willChange = 'auto';
      }
    };

    el.addEventListener('transitionend', onTransitionEnd);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      if (resetTimer !== null) window.clearTimeout(resetTimer);
      el.removeEventListener('transitionend', onTransitionEnd);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
}
