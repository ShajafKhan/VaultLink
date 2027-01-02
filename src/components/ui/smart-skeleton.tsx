import { type ReactNode, useEffect, useRef, useState } from 'react';

/**
 * Nielsen Norman Group 300ms rule:
 * Avoid flashing skeleton loaders for fast loads under 300ms.
 */
export function useDelayedLoading(loading: boolean, delayMs = 300): boolean {
  const [showSkeleton, setShowSkeleton] = useState(false);

  useEffect(() => {
    if (!loading) {
      setShowSkeleton(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowSkeleton(true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [loading, delayMs]);

  return loading && showSkeleton;
}

interface SmartLoaderProps {
  loading: boolean;
  skeleton: ReactNode;
  children: ReactNode;
  delayMs?: number;
  className?: string;
}

/**
 * Delays skeleton rendering until `delayMs` (default 300ms), then smoothly
 * cross-fades the resolved content into view.
 */
export function SmartLoader({
  loading,
  skeleton,
  children,
  delayMs = 300,
  className = '',
}: SmartLoaderProps) {
  const showSkeleton = useDelayedLoading(loading, delayMs);
  const hadSkeletonRef = useRef(false);
  const [revealing, setRevealing] = useState(false);

  useEffect(() => {
    if (showSkeleton) {
      hadSkeletonRef.current = true;
    } else if (!loading && hadSkeletonRef.current) {
      hadSkeletonRef.current = false;
      setRevealing(true);
    }
  }, [showSkeleton, loading]);

  if (loading) {
    if (!showSkeleton) {
      return (
        <div className={className} aria-busy="true">
          <p role="status" className="sr-only">
            Loading...
          </p>
        </div>
      );
    }
    return (
      <div className={className} aria-busy="true">
        {skeleton}
      </div>
    );
  }

  return (
    <div className={`${revealing ? 'content-reveal' : ''} ${className}`.trim()}>
      {children}
    </div>
  );
}
