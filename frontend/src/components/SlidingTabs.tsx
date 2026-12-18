"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef } from "react";

export interface SlidingTabItem<T extends string = string> {
  key: T;
  label: React.ReactNode;
}

interface SlidingTabsProps<T extends string = string> {
  items: SlidingTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * transitions-dev — 16 · Tabs sliding (.t-tabs / .t-tabs-pill / .t-tab).
 * First paint and resize snap without a transition; user clicks animate smoothly.
 */
export function SlidingTabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = "",
}: SlidingTabsProps<T>) {
  const barRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const mountedRef = useRef(false);

  const moveTo = useCallback((key: string, animate: boolean) => {
    const pill = pillRef.current;
    const tab = tabRefs.current[key];
    if (!pill || !tab) return;

    if (!animate) {
      const prev = pill.style.transition;
      pill.style.transition = "none";
      pill.style.transform = `translateX(${tab.offsetLeft}px)`;
      pill.style.width = `${tab.offsetWidth}px`;
      void pill.offsetWidth;
      pill.style.transition = prev;
    } else {
      pill.style.transform = `translateX(${tab.offsetLeft}px)`;
      pill.style.width = `${tab.offsetWidth}px`;
    }
  }, []);

  useLayoutEffect(() => {
    moveTo(value, mountedRef.current);
    mountedRef.current = true;
  }, [value, items.length, moveTo]);

  useEffect(() => {
    const onResize = () => moveTo(value, false);
    window.addEventListener("resize", onResize);
    const bar = barRef.current;
    const ro = bar && typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    if (bar && ro) ro.observe(bar);
    return () => {
      window.removeEventListener("resize", onResize);
      ro?.disconnect();
    };
  }, [value, moveTo]);

  return (
    <div
      ref={barRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`t-tabs max-w-full overflow-x-auto ${className}`}
    >
      <span ref={pillRef} className="t-tabs-pill" aria-hidden="true" />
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
            onClick={() => onChange(item.key)}
            className="t-tab"
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
