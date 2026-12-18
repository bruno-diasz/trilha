"use client";

import React, { useEffect, useRef, useState } from "react";

interface AnimatedModalProps {
  open: boolean;
  onClose?: () => void;
  canClose?: boolean;
  ariaLabel: string;
  backdropClassName?: string;
  children: React.ReactNode;
}

/**
 * Reusable transitions-dev (06 · Modal open / close) wrapper.
 * Handles scale-up open, softer scale-down close, Escape key, and clean unmount after --modal-close-dur.
 */
export function AnimatedModal({
  open,
  onClose,
  canClose = true,
  ariaLabel,
  backdropClassName = "bg-black/75",
  children,
}: AnimatedModalProps) {
  const [mounted, setMounted] = useState(open);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">(open ? "open" : "opening");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (open) {
      if (timerRef.current) clearTimeout(timerRef.current);
      setMounted(true);
      setPhase("opening");
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => setPhase("open"));
      });
      return () => cancelAnimationFrame(raf);
    }

    if (mounted) {
      setPhase("closing");
      const closeMs =
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--modal-close-dur")
        ) || 150;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setMounted(false);
      }, closeMs);
    }
  }, [open, mounted]);

  useEffect(() => {
    if (!open || !canClose || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, canClose, onClose]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!mounted) return null;

  const stateClass = phase === "open" ? "is-open" : phase === "closing" ? "is-closing" : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={() => {
        if (canClose && onClose) onClose();
      }}
      className={`t-modal-backdrop fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-3 backdrop-blur-sm sm:p-4 ${backdropClassName} ${stateClass}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`t-modal my-auto flex w-full justify-center ${stateClass}`}
      >
        {children}
      </div>
    </div>
  );
}
