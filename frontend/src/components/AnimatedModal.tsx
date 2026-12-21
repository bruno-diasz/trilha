"use client";

import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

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
  const mountedRef = useRef(open);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);

  useEffect(() => {
    const cancelRafs = () => {
      if (raf1Ref.current !== null) {
        cancelAnimationFrame(raf1Ref.current);
        raf1Ref.current = null;
      }
      if (raf2Ref.current !== null) {
        cancelAnimationFrame(raf2Ref.current);
        raf2Ref.current = null;
      }
    };

    if (open) {
      if (timerRef.current) clearTimeout(timerRef.current);
      cancelRafs();
      mountedRef.current = true;
      setMounted(true);
      setPhase("opening");
      raf1Ref.current = requestAnimationFrame(() => {
        raf2Ref.current = requestAnimationFrame(() => setPhase("open"));
      });
      return cancelRafs;
    }

    if (mountedRef.current) {
      cancelRafs();
      setPhase("closing");
      const closeMs =
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--modal-close-dur")
        ) || 150;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        mountedRef.current = false;
        setMounted(false);
      }, closeMs);
    }
  }, [open]);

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
      if (raf1Ref.current !== null) cancelAnimationFrame(raf1Ref.current);
      if (raf2Ref.current !== null) cancelAnimationFrame(raf2Ref.current);
    };
  }, []);

  if (!mounted || typeof document === "undefined") return null;

  const stateClass = phase === "open" ? "is-open" : phase === "closing" ? "is-closing" : "";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      onClick={() => {
        if (canClose && onClose) onClose();
      }}
      className={`t-modal-backdrop fixed inset-0 z-[80] overflow-y-auto overscroll-contain p-3 backdrop-blur-sm sm:p-4 ${backdropClassName} ${stateClass}`}
    >
      <div className="flex min-h-full w-full items-center justify-center">
        <div
          onClick={(e) => e.stopPropagation()}
          className={`t-modal flex w-full justify-center ${stateClass}`}
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
