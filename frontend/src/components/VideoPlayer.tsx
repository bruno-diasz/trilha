"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Download,
  HardDrive,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
} from "lucide-react";
import { apiFetch, Lesson, lessonStreamUrl } from "@/lib/api";
import { formatDuration } from "@/lib/format";

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

interface VideoPlayerProps {
  lesson: Lesson;
  autoStart?: boolean;
  initialTimeSeconds?: number | null;
  theaterMode?: boolean;
  onToggleTheater?: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onProgressUpdated: (lessonId: string, position: number, isCompleted: boolean) => void;
  onPrevLesson: () => void;
  onNextLesson: () => void;
  onTimeRefReady?: (getTime: () => number, seekTo: (sec: number) => void) => void;
  onOfflineStatusChange?: () => void;
}

export function VideoPlayer({
  lesson,
  autoStart = false,
  initialTimeSeconds = null,
  theaterMode = false,
  onToggleTheater,
  hasPrev,
  hasNext,
  onProgressUpdated,
  onPrevLesson,
  onNextLesson,
  onTimeRefReady,
  onOfflineStatusChange,
}: VideoPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastSavedRef = useRef<number>(0);
  const [speed, setSpeed] = useState<number>(() => {
    if (typeof window === "undefined") return 1;
    const saved = Number(localStorage.getItem("tg_cursos_speed"));
    return SPEEDS.includes(saved) ? saved : 1;
  });
  const [autoPlayNext, setAutoPlayNext] = useState(true);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [offlineJob, setOfflineJob] = useState<{ status: string; percent: number } | null>(null);
  const [playbackError, setPlaybackError] = useState(false);

  const saveProgress = useCallback(
    async (position: number, explicitCompleted?: boolean) => {
      const pos = Math.floor(position);
      try {
        const res = await apiFetch<{ position_seconds: number; is_completed: boolean }>(
          `/api/lessons/${lesson.id}/progress`,
          {
            method: "PUT",
            body: JSON.stringify({
              position_seconds: pos,
              ...(explicitCompleted !== undefined ? { is_completed: explicitCompleted } : {}),
            }),
          }
        );
        lastSavedRef.current = pos;
        onProgressUpdated(lesson.id, res.position_seconds, res.is_completed);
      } catch {
        // silent fail during background heartbeat
      }
    },
    [lesson.id, onProgressUpdated]
  );

  useEffect(() => {
    if (!onTimeRefReady) return;
    onTimeRefReady(
      () => Math.floor(videoRef.current?.currentTime || 0),
      (sec: number) => {
        if (videoRef.current) {
          videoRef.current.currentTime = sec;
          videoRef.current.play().catch(() => {});
        }
      }
    );
  }, [onTimeRefReady, lesson.id]);

  useEffect(() => {
    setCountdown(null);
    setPlaybackError(false);
    lastSavedRef.current = lesson.progress.position_seconds || 0;
  }, [lesson.id, lesson.progress.position_seconds]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
    if (typeof window !== "undefined") {
      localStorage.setItem("tg_cursos_speed", String(speed));
    }
  }, [speed, lesson.id]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const vid = videoRef.current;
      if (!vid) return;

      if (e.code === "Space" || e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (vid.paused) vid.play().catch(() => {});
        else vid.pause();
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        vid.currentTime = Math.min(vid.duration || 0, vid.currentTime + 10);
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        vid.currentTime = Math.max(0, vid.currentTime - 10);
      } else if (e.key.toLowerCase() === "m") {
        vid.muted = !vid.muted;
      } else if (e.key.toLowerCase() === "f") {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
        else vid.requestFullscreen().catch(() => {});
      } else if (e.key.toLowerCase() === "t" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (onToggleTheater) {
          e.preventDefault();
          onToggleTheater();
        }
      } else if (e.shiftKey && e.key.toLowerCase() === "n") {
        if (hasNext) {
          e.preventDefault();
          onNextLesson();
        }
      } else if (e.shiftKey && e.key.toLowerCase() === "p") {
        if (hasPrev) {
          e.preventDefault();
          onPrevLesson();
        }
      } else if (e.key === ">") {
        const idx = SPEEDS.indexOf(speed);
        if (idx < SPEEDS.length - 1) setSpeed(SPEEDS[idx + 1]);
      } else if (e.key === "<") {
        const idx = SPEEDS.indexOf(speed);
        if (idx > 0) setSpeed(SPEEDS[idx - 1]);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [speed, hasNext, hasPrev, onNextLesson, onPrevLesson, onToggleTheater]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      onNextLesson();
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(timer);
  }, [countdown, onNextLesson]);

  useEffect(() => {
    if (!offlineJob || offlineJob.status !== "downloading") return;
    const interval = setInterval(async () => {
      try {
        const status = await apiFetch<{ status: string; percent: number }>(
          `/api/lessons/${lesson.id}/offline/status`
        );
        setOfflineJob(status);
        if (status.status === "completed") {
          onOfflineStatusChange?.();
        }
      } catch {
        // ignore
      }
    }, 1500);
    return () => clearInterval(interval);
  }, [offlineJob, lesson.id, onOfflineStatusChange]);

  async function handleStartOffline() {
    try {
      const res = await apiFetch<{ status: string; percent: number }>(
        `/api/lessons/${lesson.id}/offline`,
        { method: "POST" }
      );
      setOfflineJob(res);
      if (res.status === "completed") {
        onOfflineStatusChange?.();
      }
    } catch {
      // ignore
    }
  }

  function handleLoadedMetadata() {
    const vid = videoRef.current;
    if (!vid) return;
    vid.playbackRate = speed;
    if (initialTimeSeconds !== null && initialTimeSeconds >= 0) {
      vid.currentTime = Math.min(initialTimeSeconds, vid.duration || initialTimeSeconds);
    } else {
      const savedPos = lesson.progress.position_seconds || 0;
      if (savedPos > 3 && savedPos < (vid.duration || Infinity) - 5) {
        vid.currentTime = savedPos;
      }
    }
    if (autoStart) {
      vid.play().catch(() => {});
    }
  }

  function handleTimeUpdate() {
    const vid = videoRef.current;
    if (!vid) return;
    const current = Math.floor(vid.currentTime);
    if (Math.abs(current - lastSavedRef.current) >= 5) {
      saveProgress(current);
    }
  }

  function handlePause() {
    if (videoRef.current) {
      saveProgress(videoRef.current.currentTime);
    }
  }

  function handleEnded() {
    if (videoRef.current) {
      saveProgress(videoRef.current.duration || lesson.duration_seconds, true);
    }
    if (autoPlayNext && hasNext) {
      setCountdown(5);
    }
  }

  const streamUrl = lessonStreamUrl(lesson.id);
  const downloadUrl = lessonStreamUrl(lesson.id, true);

  return (
    <div className="space-y-3">
      <div className="relative aspect-video w-full overflow-hidden rounded-[10px] border border-[var(--p-border)] bg-black">
        {!lesson.is_browser_playable || playbackError ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <AlertTriangle className="h-9 w-9 text-[var(--p-accent)]" />
            <h3 className="text-base font-medium text-white">
              Formato de vídeo incompatível com o navegador
            </h3>
            <p className="max-w-md text-xs text-[var(--p-muted)]">
              Este arquivo ({lesson.file_name || lesson.mime_type}) usa um contêiner como MKV/AVI.
              Baixe o vídeo para reproduzir em um player local como VLC ou MPV.
            </p>
            <a href={downloadUrl} className="btn-primary mt-2">
              <Download className="h-4 w-4" />
              Baixar vídeo
            </a>
          </div>
        ) : (
          <video
            key={lesson.id}
            ref={videoRef}
            src={streamUrl}
            controls
            playsInline
            onLoadedMetadata={handleLoadedMetadata}
            onTimeUpdate={handleTimeUpdate}
            onPause={handlePause}
            onEnded={handleEnded}
            onError={() => setPlaybackError(true)}
            className="h-full w-full bg-black"
          />
        )}

        {countdown !== null && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm">
            <p className="font-mono-num text-sm text-[var(--p-muted)]">
              Próxima aula em {countdown}s
            </p>
            <div className="mt-4 flex items-center gap-2.5">
              <button
                onClick={() => {
                  setCountdown(null);
                  onNextLesson();
                }}
                className="btn-primary"
              >
                <SkipForward className="h-4 w-4" />
                Avançar agora
              </button>
              <button onClick={() => setCountdown(null)} className="btn-secondary">
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Unified player controls bar */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              if (videoRef.current) videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
            }}
            className="btn-secondary !min-h-[34px] !px-2.5 font-mono-num text-xs"
            title="Voltar 10s (J ou ←)"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            -10s
          </button>
          <button
            onClick={() => {
              if (videoRef.current) videoRef.current.currentTime += 10;
            }}
            className="btn-secondary !min-h-[34px] !px-2.5 font-mono-num text-xs"
            title="Avançar 10s (L ou →)"
          >
            <RotateCw className="h-3.5 w-3.5" />
            +10s
          </button>

          <div
            className="flex items-center gap-0.5 rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-0.5"
            role="group"
            aria-label="Velocidade de reprodução"
          >
            {SPEEDS.map((s) => (
              <button
                key={s}
                onClick={() => setSpeed(s)}
                className={`font-mono-num rounded-[6px] px-2 py-1 text-[11px] font-medium transition ${
                  speed === s
                    ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
                    : "text-[var(--p-muted)] hover:text-white"
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex cursor-pointer items-center gap-1.5 pr-1 text-[var(--p-muted)]">
            <input
              type="checkbox"
              checked={autoPlayNext}
              onChange={(e) => setAutoPlayNext(e.target.checked)}
              className="accent-[var(--p-accent)]"
            />
            Auto-play
          </label>

          {lesson.is_cached_offline ? (
            <span className="font-mono-num inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-2.5 text-[11px] text-[var(--p-accent)]">
              <HardDrive className="h-3.5 w-3.5" />
              Offline pronto
            </span>
          ) : offlineJob?.status === "downloading" ? (
            <span className="font-mono-num inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2.5 text-[11px] text-white">
              <HardDrive className="h-3.5 w-3.5 animate-pulse text-[var(--p-accent)]" />
              Baixando {offlineJob.percent}%
            </span>
          ) : (
            <button
              onClick={handleStartOffline}
              className="btn-secondary !min-h-[34px] !px-2.5 text-xs"
              title="Salvar aula em disco para reprodução offline"
            >
              <HardDrive className="h-3.5 w-3.5" />
              Salvar offline
            </button>
          )}

          <button
            onClick={() =>
              saveProgress(
                videoRef.current?.currentTime || lesson.progress.position_seconds,
                !lesson.progress.is_completed
              )
            }
            className={
              lesson.progress.is_completed
                ? "inline-flex min-h-[34px] items-center gap-1.5 rounded-[8px] border border-[var(--p-accent)]/40 bg-[var(--p-accent)]/15 px-3 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/25"
                : "btn-secondary !min-h-[34px] !px-3 text-xs"
            }
          >
            <Check className="h-3.5 w-3.5" />
            {lesson.progress.is_completed ? "Aula concluída" : "Marcar como concluída"}
          </button>

          {onToggleTheater && (
            <button
              type="button"
              onClick={onToggleTheater}
              className="btn-secondary hidden !min-h-[34px] !px-2.5 text-xs lg:inline-flex"
              title="Modo teatro (T)"
            >
              {theaterMode ? (
                <PanelRightOpen className="h-3.5 w-3.5" />
              ) : (
                <PanelRightClose className="h-3.5 w-3.5" />
              )}
              {theaterMode ? "Modo padrão" : "Modo teatro"}
            </button>
          )}

          {hasPrev && (
            <button onClick={onPrevLesson} className="btn-secondary !min-h-[34px] !px-3 text-xs">
              <SkipBack className="h-3.5 w-3.5" />
              Anterior
            </button>
          )}

          {hasNext && (
            <button onClick={onNextLesson} className="btn-primary !min-h-[34px] !px-3 text-xs">
              Próxima
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
        Atalhos: Espaço (play/pause) · J/L (±10s) · Shift+P/N (anterior/próxima) · T (teatro) · &lt;/&gt; (velocidade) · F (tela cheia)
        {lesson.duration_seconds > 0 && ` · Duração ${formatDuration(lesson.duration_seconds)}`}
      </p>
    </div>
  );
}
