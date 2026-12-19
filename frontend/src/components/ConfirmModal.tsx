"use client";

import React from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";
import { AnimatedModal } from "@/components/AnimatedModal";

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  secondaryAction?: {
    label: string;
    onClick: () => void;
    icon?: React.ReactNode;
  };
  tone?: "danger" | "warning" | "default";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  secondaryAction,
  tone = "danger",
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const iconWrapClass =
    tone === "danger"
      ? "border-red-400/30 bg-red-500/12 text-red-300"
      : tone === "warning"
        ? "border-amber-400/30 bg-amber-500/12 text-amber-300"
        : "border-[var(--p-accent)]/30 bg-[var(--p-accent)]/12 text-[var(--p-accent)]";

  const confirmBtnClass =
    tone === "danger"
      ? "inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-[8px] border border-red-400/40 bg-red-500/20 px-3.5 text-xs font-semibold text-red-200 transition hover:bg-red-500/30 disabled:opacity-45 cursor-pointer"
      : tone === "warning"
        ? "inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-[8px] border border-amber-400/40 bg-amber-500/20 px-3.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/30 disabled:opacity-45 cursor-pointer"
        : "btn-primary !min-h-[36px] text-xs";

  return (
    <AnimatedModal open={open} canClose={!busy} onClose={onCancel} ariaLabel={title}>
      <div className="surface-card w-full max-w-md space-y-5 p-5 shadow-2xl sm:p-6">
        <div className="flex items-start gap-3.5">
          <span
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[9px] border ${iconWrapClass}`}
          >
            <AlertTriangle className="h-4 w-4" />
          </span>

          <div className="min-w-0 flex-1 space-y-1.5">
            <h2 className="text-base font-medium leading-snug text-white">{title}</h2>
            <div className="text-xs leading-relaxed text-[var(--p-muted)]">{description}</div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Fechar"
            className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white disabled:opacity-40 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--p-border)] pt-4">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="btn-secondary !min-h-[36px] text-xs"
          >
            {cancelLabel}
          </button>

          {secondaryAction && (
            <button
              type="button"
              onClick={secondaryAction.onClick}
              disabled={busy}
              className="btn-secondary !min-h-[36px] border-[var(--p-accent)]/35 text-xs text-[var(--p-accent)] hover:border-[var(--p-accent)]/60"
            >
              {secondaryAction.icon}
              {secondaryAction.label}
            </button>
          )}

          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={confirmBtnClass}
          >
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </AnimatedModal>
  );
}
