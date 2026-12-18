"use client";

import { useEffect, useState } from "react";

/**
 * Prevents skeleton / spinner flicker on fast responses.
 * Returns `true` only if `isLoading` remains true for longer than `delayMs`.
 */
export function useDelayedLoading(isLoading: boolean, delayMs = 160): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [isLoading, delayMs]);

  return isLoading && visible;
}
