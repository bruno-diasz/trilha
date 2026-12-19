"use client";

import { useEffect, useState } from "react";

interface CountUpProps {
  to: number | string;
  duration?: number;
  animateOnMount?: boolean;
  className?: string;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/**
 * Smooth vertical digit-reel (odometer) counter.
 * Accepts a number or formatted string (e.g. "2h 15m", "45 min") — digits roll smoothly while text stays crisp.
 * Respects prefers-reduced-motion.
 */
export function CountUp({
  to,
  duration = 750,
  animateOnMount = true,
  className = "",
}: CountUpProps) {
  const [settled, setSettled] = useState(!animateOnMount);

  useEffect(() => {
    if (!animateOnMount) {
      setSettled(true);
      return;
    }
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced) {
      setSettled(true);
      return;
    }

    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setSettled(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [animateOnMount]);

  const displayStr =
    typeof to === "number"
      ? String(Number.isFinite(to) ? Math.max(0, Math.round(to)) : 0)
      : to;
  const chars = displayStr.split("");

  let digitOrder = 0;

  return (
    <span
      className={`inline-flex items-baseline tabular-nums ${className}`}
      aria-label={displayStr}
    >
      {chars.map((char, idx) => {
        if (char < "0" || char > "9") {
          return (
            <span key={`${idx}-${char}`} aria-hidden="true" className="whitespace-pre">
              {char}
            </span>
          );
        }

        const digit = Number(char);
        const target = settled ? digit : 0;
        const delayMs = digitOrder * 65;
        digitOrder++;

        return (
          <span
            key={idx}
            aria-hidden="true"
            className="relative inline-block h-[1.15em] overflow-hidden align-bottom leading-[1.15em]"
            style={{
              maskImage:
                "linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)",
              WebkitMaskImage:
                "linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)",
            }}
          >
            <span
              className="flex flex-col will-change-transform motion-reduce:!transition-none"
              style={{
                transform: `translateY(-${target * 10}%)`,
                transitionProperty: "transform",
                transitionDuration: `${duration}ms`,
                transitionTimingFunction: "var(--ease-smooth-out, cubic-bezier(0.22, 1, 0.36, 1))",
                transitionDelay: `${delayMs}ms`,
              }}
            >
              {DIGITS.map((d) => (
                <span key={d} className="block h-[1.15em] leading-[1.15em]">
                  {d}
                </span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}
