"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { formatHumanDuration } from "@/lib/format";

const PRESETS = [
  { minutes: 15, label: "15m" },
  { minutes: 30, label: "30m" },
  { minutes: 45, label: "45m" },
  { minutes: 60, label: "1h" },
  { minutes: 90, label: "1h30" },
  { minutes: 120, label: "2h" },
  { minutes: 180, label: "3h" },
];

const MIN_DAILY_MINUTES = 5;
const MAX_DAILY_MINUTES = 720; // 12h/day

export function formatDailyGoalCompact(minutes: number): string {
  const safe = Math.max(1, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h}h${String(m).padStart(2, "0")}`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

interface DailyGoalPopoverProps {
  minutes: number;
  onChange: (minutes: number) => void;
}

export function DailyGoalPopover({ minutes, onChange }: DailyGoalPopoverProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<"opening" | "open" | "closing">("opening");
  const [coords, setCoords] = useState<{ top: number; right: number }>({ top: 0, right: 16 });
  const [customHours, setCustomHours] = useState<string>(String(Math.floor(minutes / 60)));
  const [customMins, setCustomMins] = useState<string>(String(minutes % 60));

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const raf1Ref = useRef<number | null>(null);
  const raf2Ref = useRef<number | null>(null);

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const panelWidth = Math.min(256, window.innerWidth - 24);
    const desiredRight = Math.max(12, window.innerWidth - rect.right);
    const maxRight = Math.max(12, window.innerWidth - panelWidth - 12);
    const right = Math.min(desiredRight, maxRight);
    const estimatedHeight = 290;
    const belowTop = rect.bottom + 8;
    const top =
      belowTop + estimatedHeight > window.innerHeight - 16
        ? Math.max(16, rect.top - estimatedHeight - 8)
        : belowTop;
    setCoords({ top, right });
  }, []);

  const closePopover = useCallback(() => {
    setOpen(false);
  }, []);

  const openPopover = useCallback(() => {
    setCustomHours(String(Math.floor(minutes / 60)));
    setCustomMins(String(minutes % 60));
    updatePosition();
    setOpen(true);
  }, [minutes, updatePosition]);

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
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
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
          getComputedStyle(document.documentElement).getPropertyValue("--dropdown-close-dur")
        ) || 150;
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        mountedRef.current = false;
        setMounted(false);
      }, closeMs);
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (raf1Ref.current !== null) cancelAnimationFrame(raf1Ref.current);
      if (raf2Ref.current !== null) cancelAnimationFrame(raf2Ref.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        panelRef.current &&
        !panelRef.current.contains(target) &&
        triggerRef.current &&
        !triggerRef.current.contains(target)
      ) {
        closePopover();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closePopover();
    };

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, closePopover, updatePosition]);

  const parsedHours = Math.max(0, Math.min(12, Math.floor(Number(customHours) || 0)));
  const parsedMins = Math.max(0, Math.min(59, Math.floor(Number(customMins) || 0)));
  const rawTotal = parsedHours * 60 + parsedMins;
  const clampedTotal = Math.max(MIN_DAILY_MINUTES, Math.min(MAX_DAILY_MINUTES, rawTotal));
  const isCustomValid = rawTotal >= MIN_DAILY_MINUTES && rawTotal <= MAX_DAILY_MINUTES;

  function applyCustom(e: React.FormEvent) {
    e.preventDefault();
    if (!isCustomValid) return;
    onChange(clampedTotal);
    closePopover();
  }

  const stateClass = phase === "open" ? "is-open" : phase === "closing" ? "is-closing" : "";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => (open ? closePopover() : openPopover())}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Personalizar meta diária (usada na barra semanal e na estimativa de dias dos cursos)"
        className={`font-mono-num inline-flex shrink-0 items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[10px] transition-colors cursor-pointer ${
          open
            ? "border-[var(--p-accent)]/60 bg-[var(--p-bg)] text-white"
            : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:border-[var(--p-border-strong)] hover:text-white"
        }`}
      >
        <span>Meta: {formatDailyGoalCompact(minutes)}/dia</span>
        <ChevronDown
          className={`h-3 w-3 text-[var(--p-muted)] transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {mounted &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Definir meta diária de estudo"
            data-origin="top-right"
            style={{ top: `${coords.top}px`, right: `${coords.right}px` }}
            className={`t-dropdown surface-card fixed z-50 w-[min(16rem,calc(100vw-1.5rem))] max-h-[80dvh] overflow-y-auto space-y-3.5 p-3.5 shadow-2xl ${stateClass}`}
          >
            <div>
              <p className="text-xs font-medium text-white">Meta diária de estudo</p>
              <p className="mt-0.5 text-[11px] text-[var(--p-muted)]">
                Escolha um atalho ou defina seu próprio tempo.
              </p>
            </div>

            {/* Quick presets */}
            <div className="grid grid-cols-4 gap-1.5">
              {PRESETS.map((p) => {
                const active = minutes === p.minutes;
                return (
                  <button
                    key={p.minutes}
                    type="button"
                    onClick={() => {
                      onChange(p.minutes);
                      closePopover();
                    }}
                    className={`font-mono-num rounded-[6px] border py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                      active
                        ? "border-[var(--p-accent)] bg-[var(--p-accent)]/15 text-[var(--p-accent)]"
                        : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:border-[var(--p-border-strong)] hover:text-white"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            {/* Custom hours + minutes form */}
            <form
              onSubmit={applyCustom}
              className="space-y-2.5 border-t border-[var(--p-border)] pt-3"
            >
              <p className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                Personalizar
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="block text-[10px] text-[var(--p-muted)]">Horas</span>
                  <input
                    type="number"
                    min={0}
                    max={12}
                    inputMode="numeric"
                    value={customHours}
                    onChange={(e) => setCustomHours(e.target.value)}
                    className="field-input font-mono-num min-h-[34px] px-2.5 py-1 text-xs"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] text-[var(--p-muted)]">Minutos</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    inputMode="numeric"
                    value={customMins}
                    onChange={(e) => setCustomMins(e.target.value)}
                    className="field-input font-mono-num min-h-[34px] px-2.5 py-1 text-xs"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="font-mono-num text-[10px] text-[var(--p-muted)]">
                  {isCustomValid
                    ? `= ${formatHumanDuration(clampedTotal * 7 * 60)}/sem`
                    : "Mín. 5 min · Máx. 12h"}
                </span>
                <button
                  type="submit"
                  disabled={!isCustomValid}
                  className="btn-primary min-h-[30px] px-2.5 text-[11px]"
                >
                  <Check className="h-3 w-3" />
                  Aplicar
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
    </>
  );
}
