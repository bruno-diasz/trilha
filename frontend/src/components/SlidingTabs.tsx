"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef } from "react";

export interface SlidingTabItem<T extends string = string> {
  key: T;
  label: React.ReactNode;
  ariaLabel?: string;
  title?: string;
}

interface SlidingTabsProps<T extends string = string> {
  items: SlidingTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  variant?: "pill" | "underline";
  size?: "default" | "compact";
  className?: string;
}

/**
 * transitions-dev — 16 · Tabs sliding (.t-tabs / .t-tabs-pill / .t-tab + underline variant).
 * First paint and container resizes snap without a transition; user clicks glide smoothly.
 */
export function SlidingTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = "pill",
  size = "default",
  className = "",
}: SlidingTabsProps<T>) {
  const barRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const mountedRef = useRef(false);
  const valueRef = useRef(value);
  valueRef.current = value;

  const moveTo = useCallback((key: string, animate: boolean) => {
    const pill = pillRef.current;
    const tab = tabRefs.current[key];
    if (!pill || !tab) return;

    if (!animate) {
      pill.style.transition = "none";
      pill.style.transform = `translateX(${tab.offsetLeft}px)`;
      pill.style.width = `${tab.offsetWidth}px`;
      void pill.offsetWidth;
      pill.style.transition = "";
    } else {
      pill.style.transition = "";
      pill.style.transform = `translateX(${tab.offsetLeft}px)`;
      pill.style.width = `${tab.offsetWidth}px`;
    }
  }, []);

  useLayoutEffect(() => {
    moveTo(value, mountedRef.current);
    mountedRef.current = true;
  }, [value, items.length, moveTo]);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;

    let cancelled = false;
    let lastWidth = bar.offsetWidth;
    const snapCurrent = () => {
      if (!cancelled) moveTo(valueRef.current, false);
    };

    window.addEventListener("resize", snapCurrent);

    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            const nextWidth = bar.offsetWidth;
            if (nextWidth !== lastWidth) {
              lastWidth = nextWidth;
              snapCurrent();
            }
          })
        : null;
    if (ro) ro.observe(bar);

    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(snapCurrent).catch(() => {});
    }

    return () => {
      cancelled = true;
      window.removeEventListener("resize", snapCurrent);
      ro?.disconnect();
    };
  }, [moveTo]);

  const isUnderline = variant === "underline";
  const barClass = isUnderline
    ? `t-tabs-line max-w-full overflow-x-auto ${className}`
    : `t-tabs max-w-full overflow-x-auto ${className}`;
  const indicatorClass = isUnderline ? "t-tabs-line-bar" : "t-tabs-pill";
  const tabClass = isUnderline
    ? "t-tab-line"
    : size === "compact"
      ? "t-tab !min-h-[28px] !px-2.5 !py-0.5"
      : "t-tab";

  return (
    <div
      ref={barRef}
      role="tablist"
      aria-label={ariaLabel}
      className={barClass}
    >
      <span ref={pillRef} className={indicatorClass} aria-hidden="true" />
      {items.map((item) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            ref={(el) => {
              tabRefs.current[item.key] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-label={item.ariaLabel}
            title={item.title}
            onClick={() => onChange(item.key)}
            className={tabClass}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
