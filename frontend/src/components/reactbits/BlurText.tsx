"use client";

import { useEffect, useRef, useState } from "react";

interface BlurTextProps {
  text: string;
  delay?: number;
  className?: string;
  as?: "h1" | "h2" | "h3" | "p" | "span";
}

/**
 * React Bits — BlurText (word-by-word blurred rise reveal, zero-dependency, respects prefers-reduced-motion).
 */
export function BlurText({
  text,
  delay = 40,
  className = "",
  as: Tag = "h1",
}: BlurTextProps) {
  const words = text.split(" ");
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const node = ref.current;
    if (!node) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(node);

    return () => observer.disconnect();
  }, []);

  return (
    <Tag className={className} aria-label={text}>
      <span ref={ref} className="inline">
        {words.map((word, index) => (
          <span
            key={`${word}-${index}`}
            aria-hidden="true"
            className="inline-block will-change-[transform,filter,opacity] motion-reduce:!transform-none motion-reduce:!opacity-100 motion-reduce:!blur-none motion-reduce:!transition-none"
            style={{
              opacity: visible ? 1 : 0,
              filter: visible ? "blur(0px)" : "blur(6px)",
              transform: visible ? "translateY(0)" : "translateY(8px)",
              transitionProperty: "opacity, filter, transform",
              transitionDuration: "var(--duration-very-slow, 500ms)",
              transitionTimingFunction: "var(--ease-smooth-out, cubic-bezier(0.22, 1, 0.36, 1))",
              transitionDelay: visible ? `${index * delay}ms` : "0ms",
              marginRight: index < words.length - 1 ? "0.28em" : undefined,
            }}
          >
            {word}
          </span>
        ))}
      </span>
    </Tag>
  );
}
