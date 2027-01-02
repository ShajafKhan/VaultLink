import { useEffect, useRef } from 'react';

/**
 * Restrained landing-page-only cursor follower.
 * Hidden on touch/coarse-pointer devices and disabled under prefers-reduced-motion.
 */
export function CursorFollower() {
  const circleRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const isFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!isFinePointer || prefersReduced) return;

    const el = circleRef.current;
    if (!el) return;

    const radius = 56;
    let targetX = -200;
    let targetY = -200;
    let currentX = -200;
    let currentY = -200;
    let scale = 1;
    let targetScale = 1;
    let visible = false;
    let rafId: number | null = null;

    const render = () => {
      currentX += (targetX - currentX) * 0.14;
      currentY += (targetY - currentY) * 0.14;
      scale += (targetScale - scale) * 0.16;

      el.style.transform = `translate3d(${currentX - radius}px, ${currentY - radius}px, 0) scale(${scale})`;

      const dx = Math.abs(targetX - currentX);
      const dy = Math.abs(targetY - currentY);
      const ds = Math.abs(targetScale - scale);
      if (dx > 0.25 || dy > 0.25 || ds > 0.005) {
        rafId = requestAnimationFrame(render);
      } else {
        rafId = null;
      }
    };

    const schedule = () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(render);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      targetX = e.clientX;
      targetY = e.clientY;
      if (!visible) {
        visible = true;
        currentX = targetX;
        currentY = targetY;
        el.classList.add('is-visible');
      }
      const interactive = (e.target as HTMLElement | null)?.closest('a, button, summary, input');
      if (interactive) {
        targetScale = 1.28;
        el.classList.add('is-hovering');
      } else {
        targetScale = 1;
        el.classList.remove('is-hovering');
      }
      schedule();
    };

    const onMouseLeave = () => {
      visible = false;
      el.classList.remove('is-visible', 'is-hovering');
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', onMouseLeave);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', onMouseLeave);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  return <div ref={circleRef} aria-hidden="true" className="cursor-follower" />;
}
