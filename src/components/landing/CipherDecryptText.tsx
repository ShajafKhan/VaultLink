import { useEffect, useRef, useState } from 'react';

const CIPHER_GLYPHS = '*#$@!%&*?+=~^';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isStaticChar(char: string): boolean {
  return char === ' ' || char === '\n' || char === '.' || char === ',' || char === ':' || char === '-';
}

interface CipherDecryptTextProps {
  text: string;
  /** Total duration of the left-to-right decrypt sweep in ms. */
  durationMs?: number;
  /** Increment to replay the decrypt animation on demand. */
  replayKey?: number;
  className?: string;
}

/**
 * On-load left-to-right cipher decrypt reveal for the hero headline.
 * Renders readable plaintext during SSR and when prefers-reduced-motion is active.
 */
export function CipherDecryptText({
  text,
  durationMs = 1150,
  replayKey = 0,
  className = '',
}: CipherDecryptTextProps) {
  const [lockedCount, setLockedCount] = useState<number>(text.length);
  const [frameTick, setFrameTick] = useState<number>(0);
  const rafRef = useRef<number | null>(null);
  const lastStepRef = useRef<number>(0);

  useEffect(() => {
    if (prefersReducedMotion() || text.length === 0) {
      setLockedCount(text.length);
      return;
    }

    const start = performance.now();
    lastStepRef.current = 0;
    setLockedCount(0);

    const tick = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / durationMs);
      // Ease-out curve so the opening scramble feels crisp and settles cleanly.
      const eased = 1 - Math.pow(1 - progress, 1.35);
      const nextLocked = Math.floor(eased * text.length);

      setLockedCount(nextLocked);

      // Update cipher glyphs at ~22fps (every 45ms) so it stays legible and never flashes rapidly.
      if (now - lastStepRef.current >= 45) {
        lastStepRef.current = now;
        setFrameTick((prev) => prev + 1);
      }

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setLockedCount(text.length);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [text, durationMs, replayKey]);

  const chars = Array.from(text);

  return (
    <span className={className} aria-label={text}>
      <span aria-hidden="true">
        {chars.map((char, idx) => {
          if (idx < lockedCount || isStaticChar(char)) {
            return <span key={idx}>{char}</span>;
          }
          const glyphIndex = (frameTick * 7 + idx * 13 + idx * idx) % CIPHER_GLYPHS.length;
          const glyph = CIPHER_GLYPHS[glyphIndex];
          return (
            <span key={idx} className="cipher-glyph">
              {glyph}
            </span>
          );
        })}
      </span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
