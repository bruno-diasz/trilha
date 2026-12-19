"use client";

import React, { useRef } from "react";

interface SpotlightCardProps extends React.PropsWithChildren {
  className?: string;
  spotlightColor?: string;
}

/**
 * React Bits — SpotlightCard (adapted for Trilha's dark soot + pale-lime palette).
 * Drives spotlight position and opacity directly via DOM/CSS vars to avoid React re-renders
 * and compositor flicker across sibling cards on hover enter/leave.
 */
export function SpotlightCard({
  children,
  className = "",
  spotlightColor = "rgba(218, 250, 156, 0.11)",
}: SpotlightCardProps) {
  const divRef = useRef<HTMLDivElement>(null);
  const glowRef = useRef<HTMLDivElement>(null);
  const isFocusedRef = useRef(false);

  const setGlowOpacity = (val: string) => {
    if (glowRef.current) {
      glowRef.current.style.opacity = val;
    }
  };

  const handleMouseMove: React.MouseEventHandler<HTMLDivElement> = (e) => {
    const el = divRef.current;
    const glow = glowRef.current;
    if (!el || !glow || isFocusedRef.current) return;
    const rect = el.getBoundingClientRect();
    glow.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
    glow.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
  };

  const handleFocus = () => {
    isFocusedRef.current = true;
    setGlowOpacity("0.6");
  };

  const handleBlur = () => {
    isFocusedRef.current = false;
    setGlowOpacity("0");
  };

  return (
    <div
      ref={divRef}
      onMouseMove={handleMouseMove}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onMouseEnter={() => setGlowOpacity("0.75")}
      onMouseLeave={() => setGlowOpacity("0")}
      className={`relative overflow-hidden ${className}`}
    >
      <div
        ref={glowRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 opacity-0 transition-opacity duration-300 ease-out motion-reduce:hidden"
        style={{
          background: `radial-gradient(circle 280px at var(--spot-x, 50%) var(--spot-y, 50%), ${spotlightColor}, transparent 80%)`,
        }}
      />
      {children}
    </div>
  );
}
