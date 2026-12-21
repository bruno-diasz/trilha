"use client";

import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";

/**
 * Mounts children only once the placeholder gets close to the visible area.
 * Stays mounted afterwards, so scrolling back never re-triggers layout jumps.
 */
export function LazyMount({
  children,
  placeholderHeight,
  rootRef,
  rootMargin = "800px 0px",
  forceMount = false,
}: {
  children: ReactNode | (() => ReactNode);
  placeholderHeight: number;
  rootRef?: RefObject<HTMLElement | null>;
  rootMargin?: string;
  forceMount?: boolean;
}) {
  const [mounted, setMounted] = useState(forceMount);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (forceMount) setMounted(true);
  }, [forceMount]);

  useEffect(() => {
    if (mounted) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setMounted(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setMounted(true);
          observer.disconnect();
        }
      },
      { root: rootRef?.current ?? null, rootMargin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [mounted, rootRef, rootMargin]);

  if (mounted) return <>{typeof children === "function" ? children() : children}</>;
  return <div ref={ref} style={{ height: placeholderHeight }} aria-hidden="true" />;
}

/**
 * Invisible marker that calls `onVisible` when it approaches the visible area.
 * Give it a `key` tied to the rendered count so it re-observes after each batch
 * (otherwise a sentinel that stays inside the margin would never fire again).
 */
export function LoadMoreSentinel({
  onVisible,
  rootRef,
  rootMargin = "600px 0px",
}: {
  onVisible: () => void;
  rootRef?: RefObject<HTMLElement | null>;
  rootMargin?: string;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cbRef = useRef(onVisible);
  cbRef.current = onVisible;

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          observer.disconnect();
          cbRef.current();
        }
      },
      { root: rootRef?.current ?? null, rootMargin }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [rootRef, rootMargin]);

  return <div ref={ref} className="h-px w-full" aria-hidden="true" />;
}
