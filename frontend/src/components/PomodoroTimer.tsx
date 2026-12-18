"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Coffee, Pause, Play, RotateCcw, Timer, X } from "lucide-react";

type Phase = "focus" | "break";

const PRESETS = [
  { label: "25 / 5", focusMin: 25, breakMin: 5 },
  { label: "50 / 10", focusMin: 50, breakMin: 10 },
];

function playSoftChime() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [528, 660, 792];
    notes.forEach((freq, idx) => {
      const start = ctx.currentTime + idx * 0.22;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.46);
    });
  } catch {
    // ignore audio errors
  }
}

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function PomodoroTimer() {
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [toggleInit, setToggleInit] = useState(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [presetIdx, setPresetIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>("focus");
  const [running, setRunning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(PRESETS[0].focusMin * 60);
  const [fullscreenOnFocus, setFullscreenOnFocus] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("trilha_pomodoro_fs") === "1";
  });
  const [banner, setBanner] = useState<string | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const preset = PRESETS[presetIdx];

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          playSoftChime();
          if (phase === "focus") {
            // Pause any playing video when focus session ends
            document.querySelectorAll("video").forEach((v) => {
              if (!v.paused) v.pause();
            });
            if (document.fullscreenElement === document.documentElement) {
              document.exitFullscreen().catch(() => {});
            }
            setPhase("break");
            setBanner(`Foco concluído! Faça uma pausa de ${preset.breakMin} min.`);
            return preset.breakMin * 60;
          } else {
            setPhase("focus");
            setRunning(false);
            setBanner("Pausa finalizada! Pronto para o próximo ciclo.");
            return preset.focusMin * 60;
          }
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, phase, preset.breakMin, preset.focusMin]);

  const closePopover = useCallback(() => {
    setOpen((prev) => {
      if (!prev) return prev;
      setClosing(true);
      const closeMs =
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--dropdown-close-dur")
        ) || 150;
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      closeTimerRef.current = setTimeout(() => {
        setClosing(false);
      }, closeMs);
      return false;
    });
  }, []);

  function togglePopover() {
    if (open) {
      closePopover();
    } else {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      setClosing(false);
      setOpen(true);
      setBanner(null);
    }
  }

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        closePopover();
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open, closePopover]);

  function selectPreset(idx: number) {
    setPresetIdx(idx);
    setRunning(false);
    setPhase("focus");
    setSecondsLeft(PRESETS[idx].focusMin * 60);
    setBanner(null);
  }

  function handleReset() {
    setRunning(false);
    setPhase("focus");
    setSecondsLeft(preset.focusMin * 60);
    setBanner(null);
  }

  const isActive = running || secondsLeft !== preset.focusMin * 60 || phase === "break";

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("trilha-pomodoro", {
        detail: {
          active: isActive,
          phase,
          label: formatClock(secondsLeft),
        },
      })
    );
  }, [isActive, phase, secondsLeft]);

  return (
    <div ref={popoverRef} className="relative">
      <button
        type="button"
        onClick={togglePopover}
        title="Timer Pomodoro"
        aria-label="Timer Pomodoro"
        aria-expanded={open}
        className={`font-mono-num inline-flex min-h-[40px] items-center gap-1.5 rounded-[8px] border px-2.5 text-xs transition cursor-pointer sm:min-h-[36px] ${
          isActive
            ? phase === "break"
              ? "border-sky-400/40 bg-sky-500/12 text-sky-300"
              : "border-[var(--p-accent)]/40 bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
            : "border-transparent text-[var(--p-muted)] hover:border-[var(--p-border)] hover:bg-[var(--p-surface)] hover:text-white"
        }`}
      >
        {phase === "break" && isActive ? (
          <Coffee className="h-3.5 w-3.5" />
        ) : (
          <Timer className="h-3.5 w-3.5" />
        )}
        {isActive && <span>{formatClock(secondsLeft)}</span>}
      </button>

      <div
        role="dialog"
        aria-label="Timer Pomodoro"
        aria-hidden={!open}
        data-origin="top-right"
        className={`t-dropdown surface-card fixed right-3 top-[62px] z-50 w-[min(17rem,calc(100vw-1.5rem))] space-y-4 p-4 shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-64 ${
          open ? "is-open" : closing ? "is-closing" : ""
        }`}
      >
        <div className="flex items-center justify-between">
          <span className="font-mono-num text-[11px] uppercase tracking-wider text-[var(--p-muted)]">
            {phase === "focus" ? "Pomodoro · Foco" : "Pomodoro · Pausa"}
          </span>
          <button
            type="button"
            onClick={closePopover}
            tabIndex={open ? 0 : -1}
            aria-label="Fechar timer"
            className="text-[var(--p-muted)] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <p className="font-mono-num text-center text-3xl font-medium tracking-tight text-white">
          {formatClock(secondsLeft)}
        </p>

        <div className="grid grid-cols-2 gap-1.5">
          {PRESETS.map((p, idx) => (
            <button
              key={p.label}
              type="button"
              tabIndex={open ? 0 : -1}
              onClick={() => selectPreset(idx)}
              className={`font-mono-num rounded-[6px] border py-1.5 text-[11px] transition cursor-pointer ${
                presetIdx === idx
                  ? "border-[var(--p-accent)]/50 bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                  : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
              }`}
            >
              {p.label} min
            </button>
          ))}
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-[var(--p-muted)]">Tela cheia no foco</span>
          <button
            type="button"
            role="switch"
            tabIndex={open ? 0 : -1}
            aria-checked={fullscreenOnFocus}
            aria-label="Tela cheia ao iniciar foco"
            data-on={fullscreenOnFocus ? "true" : "false"}
            onClick={() => {
              setToggleInit(true);
              const next = !fullscreenOnFocus;
              setFullscreenOnFocus(next);
              if (typeof window !== "undefined") {
                localStorage.setItem("trilha_pomodoro_fs", next ? "1" : "0");
              }
            }}
            className={`t-toggle relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border p-0.5 cursor-pointer ${
              toggleInit ? "is-init" : ""
            } ${
              fullscreenOnFocus
                ? "border-[var(--p-accent)] bg-[var(--p-accent)]"
                : "border-[var(--p-border-strong)] bg-[var(--p-bg)]"
            }`}
          >
            <span
              className={`t-toggle-thumb inline-block h-3.5 w-3.5 rounded-full ${
                fullscreenOnFocus
                  ? "bg-[var(--p-accent-ink)]"
                  : "bg-white/60"
              }`}
            />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={() => {
              const nextRunning = !running;
              setRunning(nextRunning);
              setBanner(null);
              if (
                nextRunning &&
                phase === "focus" &&
                fullscreenOnFocus &&
                !document.fullscreenElement
              ) {
                document.documentElement.requestFullscreen().catch(() => {});
                closePopover();
              }
            }}
            className="btn-primary !min-h-[34px] flex-1 text-xs"
          >
            {running ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {running ? "Pausar" : "Iniciar"}
          </button>
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            onClick={handleReset}
            aria-label="Reiniciar timer"
            title="Reiniciar"
            className="btn-secondary !min-h-[34px] !w-[34px] !px-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {banner && !open && (
        <div className="surface-card absolute right-0 top-full z-50 mt-2 flex w-72 items-start justify-between gap-2 border-[var(--p-accent)]/40 bg-[#141414]/95 p-3 text-xs text-white shadow-2xl">
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-[var(--p-muted)] hover:text-white cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
