import { useEffect, useRef, useState } from 'react';

const DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;
const DECODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ234567890123456789abcdef';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

interface OdometerValueProps {
  value: string | number;
  className?: string;
  'aria-label'?: string;
}

/**
 * Rolling digit odometer for file counts, storage stats, and DD:HH:MM:SS countdowns.
 * Uses GPU-only transform translateY and automatically respects prefers-reduced-motion.
 */
export function OdometerValue({ value, className = '', 'aria-label': ariaLabel }: OdometerValueProps) {
  const str = String(value);

  return (
    <span className={`odometer-root ${className}`.trim()} aria-label={ariaLabel ?? str}>
      <span aria-hidden="true" className="inline-flex items-baseline">
        {Array.from(str).map((char, idx) => {
          const isDigit = char >= '0' && char <= '9';
          if (!isDigit) {
            return (
              <span key={`sep-${idx}`} className="inline-block">
                {char === ' ' ? '\u00A0' : char}
              </span>
            );
          }
          const digit = Number(char);
          return (
            <span key={`slot-${str.length - idx}`} className="odometer-slot">
              <span
                className="odometer-strip"
                style={{ transform: `translate3d(0, -${digit * 1.2}em, 0)` }}
              >
                {DIGITS.map((d) => (
                  <span key={d} className="odometer-digit">
                    {d}
                  </span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
      <span className="sr-only">{str}</span>
    </span>
  );
}

interface TextMorphProps {
  text: string;
  className?: string;
}

/**
 * Smoothly transitions between changing short labels or status states.
 */
export function TextMorph({ text, className = '' }: TextMorphProps) {
  return (
    <span key={text} className={`text-morph ${className}`.trim()}>
      {text}
    </span>
  );
}

interface TextDecodeProps {
  text: string;
  durationMs?: number;
  className?: string;
}

/**
 * Subtle decode reveal for vault IDs, hashes, or status labels.
 * Immediately displays final text when prefers-reduced-motion is enabled.
 */
export function TextDecode({ text, durationMs = 380, className = '' }: TextDecodeProps) {
  const [display, setDisplay] = useState(text);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    if (prefersReducedMotion() || text.length === 0) {
      setDisplay(text);
      return;
    }

    const start = performance.now();
    const length = text.length;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs);
      const lockedCount = Math.floor(progress * length);
      let next = '';
      for (let i = 0; i < length; i++) {
        const ch = text[i];
        if (i < lockedCount || ch === ' ' || ch === '-' || ch === '_' || ch === ':' || ch === '/') {
          next += ch;
        } else {
          const idx = Math.floor((now * 0.08 + i * 7) % DECODE_ALPHABET.length);
          next += DECODE_ALPHABET[idx];
        }
      }
      setDisplay(next);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        setDisplay(text);
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, [text, durationMs]);

  return (
    <span className={className} aria-label={text}>
      <span aria-hidden="true">{display}</span>
      <span className="sr-only">{text}</span>
    </span>
  );
}
