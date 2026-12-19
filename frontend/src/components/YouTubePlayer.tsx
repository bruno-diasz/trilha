"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  Clock,
  ExternalLink,
  Keyboard,
  Maximize,
  Minimize,
  Pause,
  Play,
  PlayCircle,
  Plus,
  RectangleHorizontal,
  RotateCcw,
  RotateCw,
  SkipBack,
  SkipForward,
  StickyNote,
  Volume1,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { apiFetch, Lesson } from "@/lib/api";
import {
  getFullscreenElement,
  toggleElementFullscreen,
  unlockOrientation,
} from "@/lib/fullscreen";
import { MarkdownText } from "@/components/MarkdownText";
import { TimelineMarker } from "@/components/VideoPlayer";
import { formatDuration } from "@/lib/format";
import { setWatchingActivity } from "@/lib/presence";

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

interface YTPlayerInstance {
  getCurrentTime?: () => number;
  getDuration?: () => number;
  getVideoLoadedFraction?: () => number;
  seekTo?: (seconds: number, allowSeekAhead?: boolean) => void;
  playVideo?: () => void;
  pauseVideo?: () => void;
  setVolume?: (volume: number) => void;
  getVolume?: () => number;
  mute?: () => void;
  unMute?: () => void;
  isMuted?: () => boolean;
  setPlaybackRate?: (rate: number) => void;
  unloadModule?: (moduleName: string) => void;
  destroy?: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        config: {
          videoId: string;
          width?: string | number;
          height?: string | number;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onApiChange?: (event: { target: YTPlayerInstance }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const tag = document.createElement("script");
      tag.src = "https://www.youtube.com/iframe_api";
      tag.async = true;
      document.head.appendChild(tag);
    }
  });
  return ytApiPromise;
}

interface YouTubePlayerProps {
  courseId?: string;
  courseTitle?: string;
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
  onNoteCreated?: () => void;
  onFlashcardCreated?: () => void;
  markers?: TimelineMarker[];
}

export function YouTubePlayer({
  courseId,
  courseTitle,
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
  onNoteCreated,
  onFlashcardCreated,
  markers = [],
}: YouTubePlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const hideControlsTimer = useRef<number | null>(null);
  const lastSavedRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  useEffect(() => {
    if (!isPlaying) {
      setWatchingActivity(null, true);
      return;
    }
    setWatchingActivity(
      {
        course_id: courseId || lesson.course_id,
        course_title: courseTitle,
        lesson_id: lesson.id,
        lesson_title: lesson.title,
        lesson_code: lesson.lesson_code,
        is_playing: true,
      },
      true
    );
  }, [courseId, courseTitle, lesson.course_id, lesson.id, lesson.title, lesson.lesson_code, isPlaying]);

  useEffect(() => {
    return () => {
      setWatchingActivity(null, true);
    };
  }, []);
  const [duration, setDuration] = useState(lesson.duration_seconds || 0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [volume, setVolume] = useState<number>(() => {
    if (typeof window === "undefined") return 1;
    const saved = Number(localStorage.getItem("trilha_volume"));
    return Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 1;
  });
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState<number>(() => {
    if (typeof window === "undefined") return 1;
    const saved = Number(localStorage.getItem("trilha_speed"));
    return SPEEDS.includes(saved) ? saved : 1;
  });
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const [isCompleted, setIsCompleted] = useState(lesson.progress.is_completed);
  const [autoPlayNext, setAutoPlayNext] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    const saved = localStorage.getItem("trilha_autoplay");
    return saved === null ? true : saved === "true";
  });
  const [countdown, setCountdown] = useState<number | null>(null);

  // Quick Note / Flashcard overlay inside player (works in fullscreen!)
  const [showQuickNote, setShowQuickNote] = useState(false);
  const [quickMode, setQuickMode] = useState<"note" | "flashcard">("note");
  const [quickNoteTime, setQuickNoteTime] = useState(0);
  const [quickNoteText, setQuickNoteText] = useState("");
  const [quickCardFront, setQuickCardFront] = useState("");
  const [quickCardBack, setQuickCardBack] = useState("");
  const [savingQuickNote, setSavingQuickNote] = useState(false);
  const wasPlayingBeforeNoteRef = useRef(false);

  // Marker inspection card
  const [inspectMarker, setInspectMarker] = useState<TimelineMarker | null>(null);
  const [inspectRevealed, setInspectRevealed] = useState(false);

  // Pomodoro fullscreen HUD
  const [pomoHud, setPomoHud] = useState<{
    running: boolean;
    phase: "focus" | "break";
    secondsLeft: number;
  } | null>(null);

  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const autoPlayNextRef = useRef(autoPlayNext);
  autoPlayNextRef.current = autoPlayNext;
  const hasNextRef = useRef(hasNext);
  hasNextRef.current = hasNext;
  const isCompletedRef = useRef(isCompleted);
  isCompletedRef.current = isCompleted;
  const onProgressUpdatedRef = useRef(onProgressUpdated);
  onProgressUpdatedRef.current = onProgressUpdated;
  const onTimeRefReadyRef = useRef(onTimeRefReady);
  onTimeRefReadyRef.current = onTimeRefReady;
  const autoStartRef = useRef(autoStart);
  autoStartRef.current = autoStart;
  const initialTimeRef = useRef(initialTimeSeconds);
  initialTimeRef.current = initialTimeSeconds;
  const initialProgressRef = useRef(lesson.progress);
  initialProgressRef.current = lesson.progress;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  useEffect(() => {
    setIsCompleted(lesson.progress.is_completed);
    setDuration(lesson.duration_seconds || 0);
    setCurrentTime(lesson.progress.is_completed ? 0 : lesson.progress.position_seconds || 0);
    setCountdown(null);
    setInspectMarker(null);
  }, [lesson.id, lesson.progress.is_completed, lesson.duration_seconds, lesson.progress.position_seconds]);

  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(getFullscreenElement());
      setIsFullscreen(active);
      if (!active) unlockOrientation();
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      unlockOrientation();
    };
  }, []);

  useEffect(() => {
    const onPomo = (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (detail) setPomoHud(detail);
    };
    window.addEventListener("trilha-pomodoro-tick", onPomo);
    return () => window.removeEventListener("trilha-pomodoro-tick", onPomo);
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = window.setTimeout(() => {
      if (isPlayingRef.current) setControlsVisible(false);
    }, 2800);
  }, []);

  const saveProgress = useCallback(
    async (position: number, explicitCompleted?: boolean) => {
      const pos = Math.max(0, Math.floor(position));
      const dur = playerRef.current?.getDuration?.() || lesson.duration_seconds || 0;
      const reachedEnd = dur > 0 && pos / dur >= 0.9;
      const nextCompleted =
        explicitCompleted !== undefined ? explicitCompleted : isCompletedRef.current || reachedEnd;

      try {
        const res = await apiFetch<{ position_seconds: number; is_completed: boolean }>(
          `/api/lessons/${lesson.id}/progress`,
          {
            method: "PUT",
            body: JSON.stringify({
              position_seconds: pos,
              is_completed: explicitCompleted,
            }),
          }
        );
        lastSavedRef.current = pos;
        setIsCompleted(res.is_completed);
        onProgressUpdatedRef.current(lesson.id, res.position_seconds, res.is_completed);
      } catch {
        if (nextCompleted !== isCompletedRef.current) {
          setIsCompleted(nextCompleted);
        }
      }
    },
    [lesson.id, lesson.duration_seconds]
  );

  const saveProgressRef = useRef(saveProgress);
  saveProgressRef.current = saveProgress;

  // Mount YouTube IFrame once per lesson
  useEffect(() => {
    const videoId = lesson.youtube_video_id;
    if (!videoId || !mountRef.current) return;

    let cancelled = false;
    const prog = initialProgressRef.current;
    const initSec = initialTimeRef.current;
    const startAt =
      initSec !== null && initSec !== undefined
        ? Math.max(0, Math.floor(initSec))
        : prog.is_completed
          ? 0
          : Math.max(0, Math.floor(prog.position_seconds || 0));

    const host = document.createElement("div");
    host.style.width = "100%";
    host.style.height = "100%";
    mountRef.current.innerHTML = "";
    mountRef.current.appendChild(host);

    loadYouTubeIframeAPI().then(() => {
      if (cancelled || !window.YT?.Player) return;
      const player = new window.YT.Player(host, {
        videoId,
        width: "100%",
        height: "100%",
        playerVars: {
          controls: 0,
          disablekb: 1,
          fs: 0,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          iv_load_policy: 3,
          cc_load_policy: 0,
          enablejsapi: 1,
          origin: typeof window !== "undefined" ? window.location.origin : "",
          autoplay: autoStartRef.current ? 1 : 0,
          start: startAt,
        },
        events: {
          onReady: (event) => {
            if (cancelled) return;
            playerRef.current = event.target;
            event.target.unloadModule?.("captions");
            event.target.unloadModule?.("cc");
            event.target.setVolume?.(Math.round(volumeRef.current * 100));
            event.target.setPlaybackRate?.(speedRef.current);
            const dur = event.target.getDuration?.() || lesson.duration_seconds || 0;
            if (dur > 0) setDuration(dur);
            onTimeRefReadyRef.current?.(
              () => Math.floor(event.target.getCurrentTime?.() || 0),
              (sec: number) => {
                event.target.seekTo?.(sec, true);
                setCurrentTime(sec);
                event.target.playVideo?.();
              }
            );
          },
          onApiChange: (event) => {
            if (cancelled) return;
            event.target.unloadModule?.("captions");
            event.target.unloadModule?.("cc");
          },
          onStateChange: (event) => {
            if (cancelled) return;
            const state = event.data;
            const YTState = window.YT?.PlayerState;
            if (!YTState) return;

            if (state === YTState.PLAYING) {
              event.target.unloadModule?.("captions");
              event.target.unloadModule?.("cc");
              setIsPlaying(true);
              setCountdown(null);
              const dur = event.target.getDuration?.() || 0;
              if (dur > 0) setDuration(dur);
              revealControls();
            } else if (state === YTState.PAUSED) {
              setIsPlaying(false);
              setControlsVisible(true);
              const cur = event.target.getCurrentTime?.() || 0;
              setCurrentTime(cur);
              if (Math.abs(cur - lastSavedRef.current) >= 2) {
                saveProgressRef.current(cur);
              }
            } else if (state === YTState.ENDED) {
              setIsPlaying(false);
              setControlsVisible(true);
              const dur = event.target.getDuration?.() || lesson.duration_seconds || 0;
              setCurrentTime(dur);
              saveProgressRef.current(dur, true);
              if (autoPlayNextRef.current && hasNextRef.current) {
                setCountdown(5);
              }
            }
          },
        },
      });
      playerRef.current = player;
    });

    // Smooth UI progress tick (every 250ms) + progress save heartbeat (every 5s)
    const uiTick = window.setInterval(() => {
      const p = playerRef.current;
      if (!p?.getCurrentTime) return;
      const cur = p.getCurrentTime() || 0;
      const dur = p.getDuration?.() || 0;
      setCurrentTime(cur);
      if (dur > 0) setDuration(dur);
      if (p.getVideoLoadedFraction) {
        setBufferedPct(Math.min(100, Math.round(p.getVideoLoadedFraction() * 100)));
      }
      if (isPlayingRef.current && Math.abs(cur - lastSavedRef.current) >= 5) {
        saveProgressRef.current(cur);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearInterval(uiTick);
      setIsPlaying(false);
      try {
        playerRef.current?.destroy?.();
      } catch {
        // ignore cleanup error
      }
      playerRef.current = null;
    };
  }, [lesson.id, lesson.youtube_video_id, lesson.duration_seconds, revealControls]);

  useEffect(() => {
    if (initialTimeSeconds === null || initialTimeSeconds === undefined) return;
    if (playerRef.current?.seekTo) {
      const sec = Math.max(0, Math.floor(initialTimeSeconds));
      playerRef.current.seekTo(sec, true);
      setCurrentTime(sec);
    }
  }, [initialTimeSeconds]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      onNextLesson();
      return;
    }
    const timer = window.setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(timer);
  }, [countdown, onNextLesson]);

  const togglePlay = useCallback(() => {
    const p = playerRef.current;
    if (!p) return;
    if (isPlayingRef.current) {
      p.pauseVideo?.();
    } else {
      p.playVideo?.();
    }
    revealControls();
  }, [revealControls]);

  const seekBy = useCallback(
    (delta: number) => {
      const p = playerRef.current;
      if (!p?.getCurrentTime || !p.seekTo) return;
      const dur = p.getDuration?.() || duration;
      const next = Math.max(0, Math.min(dur || 99999, p.getCurrentTime() + delta));
      p.seekTo(next, true);
      setCurrentTime(next);
      revealControls();
    },
    [duration, revealControls]
  );

  const seekToTime = useCallback(
    (sec: number) => {
      const p = playerRef.current;
      if (!p?.seekTo) return;
      const clamped = Math.max(0, Math.min(duration || sec, sec));
      p.seekTo(clamped, true);
      setCurrentTime(clamped);
      revealControls();
    },
    [duration, revealControls]
  );

  const applyVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    setVolume(clamped);
    localStorage.setItem("trilha_volume", String(clamped));
    if (clamped === 0) {
      setMuted(true);
      playerRef.current?.mute?.();
    } else {
      setMuted(false);
      playerRef.current?.unMute?.();
      playerRef.current?.setVolume?.(Math.round(clamped * 100));
    }
  }, []);

  const toggleMute = useCallback(() => {
    if (muted || volume === 0) {
      const target = volume === 0 ? 1 : volume;
      applyVolume(target);
    } else {
      setMuted(true);
      playerRef.current?.mute?.();
    }
  }, [muted, volume, applyVolume]);

  const applySpeed = useCallback((next: number) => {
    setSpeed(next);
    localStorage.setItem("trilha_speed", String(next));
    playerRef.current?.setPlaybackRate?.(next);
  }, []);

  const stepSpeed = useCallback(
    (delta: number) => {
      setSpeed((prev) => {
        const idx = SPEEDS.indexOf(prev);
        const nextIdx = Math.max(0, Math.min(SPEEDS.length - 1, idx + delta));
        const next = SPEEDS[nextIdx];
        localStorage.setItem("trilha_speed", String(next));
        playerRef.current?.setPlaybackRate?.(next);
        return next;
      });
    },
    []
  );

  const toggleFullscreen = useCallback(async () => {
    const iframe = mountRef.current?.querySelector("iframe") as HTMLElement | null;
    await toggleElementFullscreen(containerRef.current ?? iframe);
  }, []);

  const openQuickNote = useCallback((mode: "note" | "flashcard" = "note") => {
    const cur = Math.floor(playerRef.current?.getCurrentTime?.() || currentTime);
    wasPlayingBeforeNoteRef.current = isPlayingRef.current;
    playerRef.current?.pauseVideo?.();
    setInspectMarker(null);
    setQuickMode(mode);
    setQuickNoteTime(cur);
    setShowQuickNote(true);
  }, [currentTime]);

  const closeQuickNote = useCallback((resumeIfWasPlaying: boolean) => {
    setShowQuickNote(false);
    if (resumeIfWasPlaying && wasPlayingBeforeNoteRef.current) {
      playerRef.current?.playVideo?.();
    }
  }, []);

  async function handleSaveQuickNote() {
    setSavingQuickNote(true);
    try {
      if (quickMode === "note") {
        if (!quickNoteText.trim()) return;
        await apiFetch(`/api/lessons/${lesson.id}/notes`, {
          method: "POST",
          body: JSON.stringify({
            timestamp_seconds: quickNoteTime,
            content: quickNoteText.trim(),
          }),
        });
        setQuickNoteText("");
        onNoteCreated?.();
      } else {
        if (!courseId || !quickCardFront.trim() || !quickCardBack.trim()) return;
        await apiFetch("/api/flashcards", {
          method: "POST",
          body: JSON.stringify({
            course_id: courseId,
            lesson_id: lesson.id,
            timestamp_seconds: quickNoteTime,
            front: quickCardFront.trim(),
            back: quickCardBack.trim(),
          }),
        });
        setQuickCardFront("");
        setQuickCardBack("");
        window.dispatchEvent(new Event("trilha-flashcards-changed"));
        onFlashcardCreated?.();
      }
      closeQuickNote(true);
    } finally {
      setSavingQuickNote(false);
    }
  }

  // Keyboard shortcuts matching VideoPlayer
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.altKey && e.key.toLowerCase() === "x") {
        if (showQuickNote) {
          e.preventDefault();
          closeQuickNote(true);
        } else if (inspectMarker) {
          e.preventDefault();
          setInspectMarker(null);
        }
        return;
      }

      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        setShowSpeedMenu(false);
      } else if (e.key === "<") {
        e.preventDefault();
        stepSpeed(-1);
      } else if (e.key === ">") {
        e.preventDefault();
        stepSpeed(1);
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        toggleMute();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === "t" && onToggleTheater && !isFullscreen) {
        e.preventDefault();
        onToggleTheater();
      } else if (e.key.toLowerCase() === "n" && !e.shiftKey) {
        e.preventDefault();
        openQuickNote("note");
      } else if (e.key.toLowerCase() === "c" && !e.ctrlKey && !e.metaKey && courseId) {
        e.preventDefault();
        openQuickNote("flashcard");
      } else if (e.shiftKey && e.key.toLowerCase() === "n" && hasNext) {
        e.preventDefault();
        onNextLesson();
      } else if (e.shiftKey && e.key.toLowerCase() === "p" && hasPrev) {
        e.preventDefault();
        onPrevLesson();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    showQuickNote,
    inspectMarker,
    closeQuickNote,
    togglePlay,
    seekBy,
    stepSpeed,
    toggleMute,
    toggleFullscreen,
    onToggleTheater,
    isFullscreen,
    openQuickNote,
    courseId,
    hasNext,
    hasPrev,
    onNextLesson,
    onPrevLesson,
  ]);

  function toggleAutoPlay() {
    setAutoPlayNext((prev) => {
      const next = !prev;
      localStorage.setItem("trilha_autoplay", String(next));
      return next;
    });
  }

  async function toggleCompleted() {
    const cur = playerRef.current?.getCurrentTime?.() || currentTime;
    await saveProgress(cur, !isCompleted);
  }

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const volPercent = muted ? 0 : Math.round(volume * 100);

  return (
    <div className="space-y-3">
      <div
        ref={containerRef}
        onMouseMove={revealControls}
        onMouseLeave={() => {
          if (isPlaying) setControlsVisible(false);
        }}
        className={`group relative aspect-video w-full overflow-hidden rounded-[10px] border border-[var(--p-border)] bg-black select-none ${
          isFullscreen
            ? "!aspect-auto h-screen w-screen max-h-none rounded-none border-0"
            : "max-h-[80dvh]"
        }`}
      >
        {/* YouTube IFrame container — absolute inset-0 ensures 100% height inside aspect-video */}
        <div
          ref={mountRef}
          className="pointer-events-none absolute inset-0 h-full w-full [&_iframe]:block [&_iframe]:h-full [&_iframe]:w-full"
        />

        {/* Interactive click shield over YouTube iframe (play/pause + double-click fullscreen) */}
        <div
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
          className="absolute inset-0 z-10 cursor-pointer"
        />

        {/* Center play button when paused */}
        {!isPlaying && countdown === null && !showQuickNote && !inspectMarker && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="Reproduzir aula"
            className="absolute left-1/2 top-1/2 z-20 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white/20 bg-black/70 text-[var(--p-accent)] backdrop-blur-sm transition hover:scale-105 hover:bg-black/85 cursor-pointer"
          >
            <Play className="ml-0.5 h-6 w-6 fill-current" />
          </button>
        )}

        {/* Pomodoro HUD pill in fullscreen */}
        {isFullscreen && pomoHud && (pomoHud.running || pomoHud.phase === "break") && (
          <div className="font-mono-num pointer-events-none absolute left-4 top-4 z-20 inline-flex items-center gap-2 rounded-full border border-white/15 bg-black/75 px-3 py-1 text-xs text-white backdrop-blur-md">
            <span
              className={`h-2 w-2 rounded-full ${
                pomoHud.phase === "focus" ? "bg-[var(--p-accent)]" : "bg-sky-400"
              }`}
            />
            <span>{pomoHud.phase === "focus" ? "Foco" : "Pausa"}</span>
            <span className="text-[var(--p-accent)]">{formatDuration(pomoHud.secondsLeft)}</span>
          </div>
        )}

        {/* Custom Trilha controls bar */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-4 pb-3 pt-10 transition-opacity duration-200 ${
            controlsVisible || !isPlaying ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          {/* Timeline with note & flashcard markers */}
          <div className="relative mb-2.5 flex h-4 items-center">
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/20">
              <div
                className="absolute inset-y-0 left-0 bg-white/25"
                style={{ width: `${bufferedPct}%` }}
              />
              <div
                className="absolute inset-y-0 left-0 bg-[var(--p-accent)]"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {duration > 0 &&
              markers.map((m, idx) => {
                const leftPct = Math.max(0, Math.min(100, (m.time / duration) * 100));
                return (
                  <button
                    key={`${m.type}-${m.time}-${idx}`}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      seekToTime(m.time);
                      setInspectMarker(m);
                      setInspectRevealed(false);
                    }}
                    title={`${m.type === "flashcard" ? "Flashcard" : "Anotação"} (${formatDuration(m.time)}): ${m.label}`}
                    style={{ left: `${leftPct}%` }}
                    className={`absolute top-1/2 z-20 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-black transition hover:scale-125 cursor-pointer ${
                      m.type === "flashcard" ? "bg-sky-400" : "bg-[var(--p-accent)]"
                    }`}
                  />
                );
              })}

            <input
              type="range"
              aria-label="Linha do tempo"
              min={0}
              max={duration || 100}
              step={1}
              value={Math.min(currentTime, duration || 100)}
              onChange={(e) => seekToTime(Number(e.target.value))}
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            {/* Left controls (identical order to VideoPlayer) */}
            <div className="flex items-center gap-0.5 sm:gap-1">
              {hasPrev && (
                <button
                  type="button"
                  onClick={onPrevLesson}
                  aria-label="Aula anterior"
                  title="Aula anterior (Shift+P)"
                  className="hidden h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white sm:flex cursor-pointer"
                >
                  <SkipBack className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? "Pausar" : "Reproduzir"}
                title={isPlaying ? "Pausar (Espaço)" : "Reproduzir (Espaço)"}
                className="flex h-8 w-8 items-center justify-center rounded-[7px] text-white transition hover:bg-white/10 cursor-pointer"
              >
                {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4 fill-current" />}
              </button>

              {hasNext && (
                <button
                  type="button"
                  onClick={onNextLesson}
                  aria-label="Próxima aula"
                  title="Próxima aula (Shift+N)"
                  className="hidden h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white sm:flex cursor-pointer"
                >
                  <SkipForward className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={() => seekBy(-10)}
                aria-label="Voltar 10 segundos"
                title="Voltar 10s (J ou ←)"
                className="flex h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => seekBy(10)}
                aria-label="Avançar 10 segundos"
                title="Avançar 10s (L ou →)"
                className="flex h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>

              {/* Volume */}
              <div className="flex items-center gap-1.5 pl-0.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted || volume === 0 ? "Ativar som" : "Silenciar"}
                  title={muted || volume === 0 ? "Ativar som (M)" : "Silenciar (M)"}
                  className="flex h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4 w-4" />
                  ) : volume < 0.5 ? (
                    <Volume1 className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => applyVolume(Number(e.target.value))}
                  className="hidden h-1 w-16 shrink-0 accent-[var(--p-accent)] sm:block cursor-pointer"
                />
                <span className="font-mono-num hidden w-8 text-[10px] text-white/75 sm:inline">
                  {volPercent}%
                </span>
              </div>

              <span className="font-mono-num ml-1 text-[10px] text-white/85 sm:ml-1.5 sm:text-[11px]">
                {formatDuration(Math.floor(currentTime))}
                <span className="hidden text-white/45 sm:inline"> / {formatDuration(Math.floor(duration))}</span>
              </span>
            </div>

            {/* Right controls */}
            <div className="flex items-center gap-0.5 sm:gap-1">
              <button
                type="button"
                onClick={() => (showQuickNote ? closeQuickNote(true) : openQuickNote("note"))}
                aria-pressed={showQuickNote}
                aria-label="Anotação ou flashcard rápido"
                title="Anotação (N) ou Flashcard (C)"
                className={`flex h-8 w-8 items-center justify-center rounded-[7px] transition cursor-pointer ${
                  showQuickNote
                    ? "bg-[var(--p-accent)]/15 text-[var(--p-accent)]"
                    : "text-white/80 hover:bg-white/10 hover:text-white"
                }`}
              >
                <StickyNote className="h-4 w-4" />
              </button>

              <span className="mx-0.5 hidden h-4 w-px bg-white/15 sm:inline-block" aria-hidden="true" />

              <button
                type="button"
                onClick={toggleAutoPlay}
                aria-pressed={autoPlayNext}
                aria-label="Auto-play"
                title={autoPlayNext ? "Auto-play: ativado" : "Auto-play: desativado"}
                className={`hidden h-8 w-8 items-center justify-center rounded-[7px] transition sm:flex cursor-pointer ${
                  autoPlayNext
                    ? "bg-[var(--p-accent)]/15 text-[var(--p-accent)]"
                    : "text-white/70 hover:bg-white/10 hover:text-white"
                }`}
              >
                <PlayCircle className="h-4 w-4" />
              </button>

              {/* Speed menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowSpeedMenu((v) => !v);
                    setShowShortcuts(false);
                  }}
                  aria-label="Velocidade de reprodução"
                  aria-expanded={showSpeedMenu}
                  title="Velocidade (< / >)"
                  className={`font-mono-num flex h-8 items-center justify-center rounded-[7px] px-2 text-[11px] font-medium transition cursor-pointer ${
                    showSpeedMenu || speed !== 1
                      ? "bg-[var(--p-accent)]/15 text-[var(--p-accent)]"
                      : "text-white/85 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {speed}x
                </button>

                <div
                  role="menu"
                  aria-hidden={!showSpeedMenu}
                  data-origin="bottom-right"
                  className={`t-dropdown surface-card absolute bottom-full right-0 z-30 mb-2 w-24 overflow-hidden p-1 shadow-2xl ${
                    showSpeedMenu ? "is-open" : ""
                  }`}
                >
                  {SPEEDS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      tabIndex={showSpeedMenu ? 0 : -1}
                      onClick={() => {
                        applySpeed(s);
                        setShowSpeedMenu(false);
                      }}
                      className={`font-mono-num flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-xs transition cursor-pointer ${
                        speed === s
                          ? "bg-[var(--p-accent)] font-semibold text-[var(--p-accent-ink)]"
                          : "text-white/85 hover:bg-white/10"
                      }`}
                    >
                      <span>{s}x</span>
                      {speed === s && <Check className="h-3 w-3" />}
                    </button>
                  ))}
                </div>
              </div>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowShortcuts((v) => !v);
                    setShowSpeedMenu(false);
                  }}
                  aria-label="Atalhos de teclado"
                  aria-expanded={showShortcuts}
                  title="Atalhos de teclado (?)"
                  className={`hidden h-8 w-8 items-center justify-center rounded-[7px] transition sm:flex cursor-pointer ${
                    showShortcuts
                      ? "bg-[var(--p-accent)]/15 text-[var(--p-accent)]"
                      : "text-white/75 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Keyboard className="h-4 w-4" />
                </button>

                <div
                  role="dialog"
                  aria-label="Atalhos de teclado"
                  aria-hidden={!showShortcuts}
                  data-origin="bottom-right"
                  className={`t-dropdown surface-card absolute bottom-full right-0 z-30 mb-2 w-64 p-3.5 shadow-2xl ${
                    showShortcuts ? "is-open" : ""
                  }`}
                >
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="font-mono-num text-[11px] uppercase tracking-wider text-[var(--p-muted)]">
                      Atalhos
                    </span>
                    <button
                      type="button"
                      tabIndex={showShortcuts ? 0 : -1}
                      onClick={() => setShowShortcuts(false)}
                      aria-label="Fechar atalhos"
                      className="text-[var(--p-muted)] transition hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <dl className="space-y-1.5 text-xs">
                    {[
                      ["Espaço / K", "Play / Pause"],
                      ["J / L", "Voltar / Avançar 10s"],
                      ["N / C", "Anotação / Flashcard"],
                      ["Alt + X", "Fechar painel (sem sair de tela cheia)"],
                      ["Shift + P / N", "Aula anterior / próxima"],
                      ["< / >", "Velocidade"],
                      ["T", "Modo teatro"],
                      ["F / M", "Tela cheia / Mudo"],
                    ].map(([keys, desc]) => (
                      <div key={keys} className="flex items-center justify-between gap-2">
                        <dt className="text-[var(--p-muted)]">{desc}</dt>
                        <dd className="font-mono-num shrink-0 rounded-[4px] border border-[var(--p-border)] bg-[var(--p-bg)] px-1.5 py-0.5 text-[10px] text-white/90">
                          {keys}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>

              <span className="mx-0.5 hidden h-4 w-px bg-white/15 sm:inline-block" aria-hidden="true" />

              {onToggleTheater && !isFullscreen && (
                <button
                  type="button"
                  onClick={onToggleTheater}
                  aria-label={theaterMode ? "Sair do modo teatro" : "Modo teatro"}
                  aria-pressed={theaterMode}
                  title={theaterMode ? "Modo padrão (T)" : "Modo teatro (T)"}
                  className={`hidden h-8 w-8 items-center justify-center rounded-[7px] transition lg:flex cursor-pointer ${
                    theaterMode
                      ? "bg-[var(--p-accent)]/15 text-[var(--p-accent)]"
                      : "text-white/80 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <RectangleHorizontal className="h-4 w-4" />
                </button>
              )}

              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? "Sair da tela cheia" : "Tela cheia"}
                title={isFullscreen ? "Sair da tela cheia (F)" : "Tela cheia (F)"}
                className="flex h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white cursor-pointer"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>

        {/* Quick Note / Flashcard overlay (works in fullscreen!) */}
        {showQuickNote && (
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={quickMode === "note" ? "Anotação rápida" : "Flashcard rápido"}
            className={`surface-card space-y-3 overflow-y-auto border-[var(--p-border-strong)] bg-[#141414]/95 p-4 shadow-2xl backdrop-blur-md ${
              isFullscreen
                ? "absolute right-4 top-4 z-30 max-h-[80%] w-[calc(100%-2rem)] max-w-sm"
                : "fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] top-auto z-50 max-h-[70dvh] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:z-30 sm:max-h-[85%] sm:w-[calc(100%-2rem)] sm:max-w-sm"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {courseId ? (
                  <div className="inline-flex rounded-[7px] border border-[var(--p-border)] bg-[var(--p-bg)] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setQuickMode("note")}
                      className={`rounded-[5px] px-2 py-0.5 font-medium transition cursor-pointer ${
                        quickMode === "note"
                          ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
                          : "text-[var(--p-muted)] hover:text-white"
                      }`}
                    >
                      Anotação
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuickMode("flashcard")}
                      className={`rounded-[5px] px-2 py-0.5 font-medium transition cursor-pointer ${
                        quickMode === "flashcard"
                          ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
                          : "text-[var(--p-muted)] hover:text-white"
                      }`}
                    >
                      Flashcard
                    </button>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-white">Anotação rápida</span>
                )}
                <span className="font-mono-num inline-flex items-center gap-1 rounded-[5px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--p-accent)]">
                  <Clock className="h-2.5 w-2.5" />
                  {formatDuration(quickNoteTime)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => closeQuickNote(true)}
                aria-label="Fechar painel rápido"
                className="text-[var(--p-muted)] transition hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {quickMode === "note" ? (
              <>
                <textarea
                  rows={3}
                  autoFocus
                  value={quickNoteText}
                  onChange={(e) => setQuickNoteText(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && quickNoteText.trim()) {
                      e.preventDefault();
                      handleSaveQuickNote();
                    }
                  }}
                  placeholder="Escreva em Markdown (# título, **negrito**, - [ ] tarefa)..."
                  className="field-input !min-h-[78px] resize-y py-2 text-xs"
                />
                {quickNoteText.trim().length > 0 && (
                  <div className="max-h-28 overflow-y-auto rounded-[6px] border border-dashed border-[var(--p-border)] bg-black/35 px-3 py-2">
                    <MarkdownText content={quickNoteText} />
                  </div>
                )}
              </>
            ) : (
              <div className="space-y-2">
                <textarea
                  rows={2}
                  autoFocus
                  value={quickCardFront}
                  onChange={(e) => setQuickCardFront(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      (e.ctrlKey || e.metaKey) &&
                      e.key === "Enter" &&
                      quickCardFront.trim() &&
                      quickCardBack.trim()
                    ) {
                      e.preventDefault();
                      handleSaveQuickNote();
                    }
                  }}
                  placeholder="Frente (pergunta ou conceito)..."
                  className="field-input !min-h-[58px] resize-y py-2 text-xs"
                />
                <textarea
                  rows={2}
                  value={quickCardBack}
                  onChange={(e) => setQuickCardBack(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      (e.ctrlKey || e.metaKey) &&
                      e.key === "Enter" &&
                      quickCardFront.trim() &&
                      quickCardBack.trim()
                    ) {
                      e.preventDefault();
                      handleSaveQuickNote();
                    }
                  }}
                  placeholder="Verso (resposta em Markdown)..."
                  className="field-input !min-h-[58px] resize-y py-2 text-xs"
                />
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="font-mono-num text-[10px] text-[var(--p-muted)]">
                Ctrl+Enter salva · Alt+X fecha
              </span>
              <button
                type="button"
                onClick={handleSaveQuickNote}
                disabled={
                  savingQuickNote ||
                  (quickMode === "note"
                    ? !quickNoteText.trim()
                    : !quickCardFront.trim() || !quickCardBack.trim())
                }
                className="btn-primary !min-h-[32px] !px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                {savingQuickNote ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        )}

        {/* Marker inspection card */}
        {inspectMarker && !showQuickNote && (
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label={inspectMarker.type === "note" ? "Consultar anotação" : "Consultar flashcard"}
            className={`surface-card space-y-3 overflow-y-auto border-[var(--p-border-strong)] bg-[#141414]/95 p-4 shadow-2xl backdrop-blur-md ${
              isFullscreen
                ? "absolute right-4 top-4 z-30 max-h-[80%] w-[calc(100%-2rem)] max-w-sm"
                : "fixed inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] top-auto z-50 max-h-[70dvh] sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-4 sm:top-4 sm:z-30 sm:max-h-[85%] sm:w-[calc(100%-2rem)] sm:max-w-sm"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`font-mono-num rounded-[5px] border px-1.5 py-0.5 text-[10px] font-medium ${
                    inspectMarker.type === "flashcard"
                      ? "border-sky-400/35 bg-sky-500/12 text-sky-300"
                      : "border-[var(--p-accent)]/35 bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                  }`}
                >
                  {inspectMarker.type === "flashcard" ? "Flashcard" : "Anotação"}
                </span>
                <span className="font-mono-num inline-flex items-center gap-1 text-[11px] text-[var(--p-muted)]">
                  <Clock className="h-3 w-3" />
                  {formatDuration(inspectMarker.time)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setInspectMarker(null)}
                aria-label="Fechar"
                className="text-[var(--p-muted)] transition hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="max-h-48 space-y-2 overflow-y-auto text-xs text-white/90">
              <MarkdownText content={inspectMarker.content} />
              {inspectMarker.type === "flashcard" && inspectMarker.back && (
                <div className="border-t border-[var(--p-border)] pt-2">
                  {inspectRevealed ? (
                    <MarkdownText content={inspectMarker.back} />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setInspectRevealed(true)}
                      className="btn-secondary !min-h-[30px] w-full text-xs"
                    >
                      Mostrar resposta
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Auto-play countdown overlay (works in fullscreen!) */}
        {countdown !== null && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm"
          >
            <p className="font-mono-num text-sm text-[var(--p-muted)]">
              Próxima aula em {countdown}s
            </p>
            <div className="mt-4 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setCountdown(null);
                  onNextLesson();
                }}
                className="btn-primary"
              >
                <SkipForward className="h-4 w-4" />
                Avançar agora
              </button>
              <button
                type="button"
                onClick={() => setCountdown(null)}
                className="btn-secondary"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Slim lesson actions bar below the player (matches VideoPlayer) */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleCompleted}
            className={
              isCompleted
                ? "inline-flex h-[34px] items-center gap-1.5 rounded-[8px] border border-[var(--p-accent)]/40 bg-[var(--p-accent)]/15 px-3 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/25 cursor-pointer"
                : "btn-secondary !min-h-[34px] !px-3 text-xs"
            }
          >
            <Check className="h-3.5 w-3.5" />
            {isCompleted ? "Aula concluída" : "Marcar como concluída"}
          </button>

          {lesson.youtube_video_id && (
            <a
              href={`https://www.youtube.com/watch?v=${lesson.youtube_video_id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary !min-h-[34px] !px-2.5 text-xs"
              title="Abrir vídeo original no YouTube"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Abrir no YouTube
            </a>
          )}
        </div>

        <div className="flex items-center gap-2">
          {hasPrev && (
            <button
              type="button"
              onClick={onPrevLesson}
              title="Aula anterior (Shift+P)"
              className="btn-secondary !min-h-[34px] !px-3 text-xs"
            >
              <SkipBack className="h-3.5 w-3.5" />
              Anterior
            </button>
          )}

          {hasNext && (
            <button
              type="button"
              onClick={onNextLesson}
              title="Próxima aula (Shift+N)"
              className="btn-primary !min-h-[34px] !px-3 text-xs"
            >
              Próxima
              <SkipForward className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
