"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  Clock,
  Download,
  Keyboard,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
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
import { API_BASE, apiFetch, getToken, Lesson, lessonStreamUrl } from "@/lib/api";
import {
  getFullscreenElement,
  toggleElementFullscreen,
  unlockOrientation,
} from "@/lib/fullscreen";
import { MarkdownText } from "@/components/MarkdownText";
import { formatDuration } from "@/lib/format";
import { setWatchingActivity } from "@/lib/presence";

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export interface TimelineMarker {
  time: number;
  type: "note" | "flashcard";
  label: string;
  content: string;
  back?: string;
}

interface VideoPlayerProps {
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
  onThumbnailCaptured?: (lessonId: string, thumbnailUrl: string) => void;
  onNoteCreated?: () => void;
  onFlashcardCreated?: () => void;
  downloadsEnabled?: boolean;
  markers?: TimelineMarker[];
}

export function VideoPlayer({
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
  onThumbnailCaptured,
  onNoteCreated,
  onFlashcardCreated,
  downloadsEnabled = true,
  markers = [],
}: VideoPlayerProps) {
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const seekBarRef = useRef<HTMLDivElement | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef<number>(0);
  const thumbCapturedRef = useRef<boolean>(false);
  const onNextLessonRef = useRef(onNextLesson);
  onNextLessonRef.current = onNextLesson;

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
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
  const [bufferedPercent, setBufferedPercent] = useState(0);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [pomodoroHud, setPomodoroHud] = useState<{ active: boolean; phase: string; label: string } | null>(null);

  const [volume, setVolume] = useState<number>(() => {
    if (typeof window === "undefined") return 1;
    const saved = Number(localStorage.getItem("trilha_volume"));
    return !Number.isNaN(saved) && saved >= 0 && saved <= 1 ? saved : 1;
  });
  const [isMuted, setIsMuted] = useState(false);
  const lastNonZeroVolumeRef = useRef<number>(volume > 0 ? volume : 1);

  const toggleMute = useCallback(() => {
    if (isMuted || volume === 0) {
      setIsMuted(false);
      if (volume === 0) {
        setVolume(lastNonZeroVolumeRef.current > 0 ? lastNonZeroVolumeRef.current : 1);
      }
    } else {
      lastNonZeroVolumeRef.current = volume;
      setIsMuted(true);
    }
  }, [isMuted, volume]);

  const [speed, setSpeed] = useState<number>(() => {
    if (typeof window === "undefined") return 1;
    const saved = Number(localStorage.getItem("trilha_speed"));
    return SPEEDS.includes(saved) ? saved : 1;
  });
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [autoPlayNext, setAutoPlayNext] = useState(true);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [playbackError, setPlaybackError] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showQuickNote, setShowQuickNote] = useState(false);
  const [quickMode, setQuickMode] = useState<"note" | "flashcard">("note");
  const [quickNoteText, setQuickNoteText] = useState("");
  const [quickCardFront, setQuickCardFront] = useState("");
  const [quickCardBack, setQuickCardBack] = useState("");
  const [quickNoteTime, setQuickNoteTime] = useState(0);
  const [savingQuickNote, setSavingQuickNote] = useState(false);
  const [quickNoteToast, setQuickNoteToast] = useState<string | null>(null);
  const [inspectMarker, setInspectMarker] = useState<TimelineMarker | null>(null);
  const [inspectMarkerReveal, setInspectMarkerReveal] = useState(false);
  const wasPlayingBeforeNoteRef = useRef(false);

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

  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    setControlsVisible(true);
    hideTimerRef.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setControlsVisible(false);
      }
    }, 2500);
  }, []);

  useEffect(() => {
    function onPomodoro(e: Event) {
      const detail = (e as CustomEvent<{ active: boolean; phase: string; label: string }>).detail;
      setPomodoroHud(detail || null);
    }
    window.addEventListener("trilha-pomodoro", onPomodoro);
    return () => window.removeEventListener("trilha-pomodoro", onPomodoro);
  }, []);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    };
  }, []);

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

  // Reset per-lesson player state only when switching lessons
  useEffect(() => {
    setCountdown(null);
    setPlaybackError(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(lesson.duration_seconds || 0);
    setBufferedPercent(0);
    setShowSpeedMenu(false);
    setInspectMarker(null);
    thumbCapturedRef.current = Boolean(lesson.thumbnail_url);
    lastSavedRef.current = lesson.progress.position_seconds || 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id]);

  useEffect(() => {
    function onFsChange() {
      const active = Boolean(getFullscreenElement());
      setIsFullscreen(active);
      if (!active) unlockOrientation();
      scheduleHideControls();
    }
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
      unlockOrientation();
    };
  }, [scheduleHideControls]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
    if (typeof window !== "undefined") {
      localStorage.setItem("trilha_speed", String(speed));
    }
  }, [speed, lesson.id]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = isMuted;
    }
    if (typeof window !== "undefined") {
      localStorage.setItem("trilha_volume", String(volume));
    }
  }, [volume, isMuted]);

  const openQuickNote = useCallback((mode: "note" | "flashcard" = "note") => {
    const vid = videoRef.current;
    const ts = Math.floor(vid?.currentTime || 0);
    setQuickNoteTime(ts);
    setQuickMode(mode === "flashcard" && courseId ? "flashcard" : "note");
    wasPlayingBeforeNoteRef.current = Boolean(vid && !vid.paused);
    if (vid && !vid.paused) {
      vid.pause();
    }
    setShowSpeedMenu(false);
    setShowShortcuts(false);
    setInspectMarker(null);
    setShowQuickNote(true);
    setControlsVisible(true);
  }, [courseId]);

  const closeQuickNote = useCallback((resume = true) => {
    setShowQuickNote(false);
    if (resume && wasPlayingBeforeNoteRef.current) {
      videoRef.current?.play().catch(() => {});
    }
    wasPlayingBeforeNoteRef.current = false;
  }, []);

  async function handleSaveQuickNote() {
    if (savingQuickNote) return;
    if (quickMode === "note") {
      if (!quickNoteText.trim()) return;
      setSavingQuickNote(true);
      try {
        await apiFetch(`/api/lessons/${lesson.id}/notes`, {
          method: "POST",
          body: JSON.stringify({
            timestamp_seconds: quickNoteTime,
            content: quickNoteText.trim(),
          }),
        });
        setQuickNoteText("");
        closeQuickNote(true);
        onNoteCreated?.();
        setQuickNoteToast(`Anotação salva em ${formatDuration(quickNoteTime)}`);
        setTimeout(() => setQuickNoteToast(null), 2600);
      } finally {
        setSavingQuickNote(false);
      }
    } else {
      if (!courseId || !quickCardFront.trim() || !quickCardBack.trim()) return;
      setSavingQuickNote(true);
      try {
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
        closeQuickNote(true);
        onFlashcardCreated?.();
        window.dispatchEvent(new Event("trilha-flashcards-changed"));
        setQuickNoteToast(`Flashcard salvo em ${formatDuration(quickNoteTime)}`);
        setTimeout(() => setQuickNoteToast(null), 2600);
      } finally {
        setSavingQuickNote(false);
      }
    }
  }

  const togglePlay = useCallback(() => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
    } else {
      vid.pause();
    }
    scheduleHideControls();
  }, [scheduleHideControls]);

  const toggleFullscreen = useCallback(() => {
    void toggleElementFullscreen(playerContainerRef.current, videoRef.current);
  }, []);

  const togglePiP = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await vid.requestPictureInPicture();
      }
    } catch {
      // ignore PiP rejection
    }
  }, []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (e.altKey && e.key.toLowerCase() === "x") {
        if (showQuickNote || inspectMarker || showShortcuts || showSpeedMenu) {
          e.preventDefault();
          setShowShortcuts(false);
          setShowSpeedMenu(false);
          setInspectMarker(null);
          if (showQuickNote) closeQuickNote(true);
        }
        return;
      }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const vid = videoRef.current;
      if (!vid) return;

      if (e.code === "Space" || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        vid.currentTime = Math.min(vid.duration || 0, vid.currentTime + 10);
        scheduleHideControls();
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        vid.currentTime = Math.max(0, vid.currentTime - 10);
        scheduleHideControls();
      } else if (e.key.toLowerCase() === "m") {
        toggleMute();
        scheduleHideControls();
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === "t" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (onToggleTheater && !document.fullscreenElement) {
          e.preventDefault();
          onToggleTheater();
        }
      } else if (e.shiftKey && e.key.toLowerCase() === "n") {
        if (hasNext) {
          e.preventDefault();
          onNextLesson();
        }
      } else if (
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.toLowerCase() === "n"
      ) {
        e.preventDefault();
        openQuickNote("note");
      } else if (
        !e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        e.key.toLowerCase() === "c" &&
        courseId
      ) {
        e.preventDefault();
        openQuickNote("flashcard");
      } else if (e.shiftKey && e.key.toLowerCase() === "p") {
        if (hasPrev) {
          e.preventDefault();
          onPrevLesson();
        }
      } else if (e.key === ">") {
        const idx = SPEEDS.indexOf(speed);
        if (idx < SPEEDS.length - 1) setSpeed(SPEEDS[idx + 1]);
        scheduleHideControls();
      } else if (e.key === "<") {
        const idx = SPEEDS.indexOf(speed);
        if (idx > 0) setSpeed(SPEEDS[idx - 1]);
        scheduleHideControls();
      } else if (e.key === "?") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        setShowSpeedMenu(false);
        setControlsVisible(true);
      } else if (e.key === "Escape") {
        setShowShortcuts(false);
        setShowSpeedMenu(false);
        setInspectMarker(null);
        if (showQuickNote) closeQuickNote(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    speed,
    hasNext,
    hasPrev,
    onNextLesson,
    onPrevLesson,
    onToggleTheater,
    togglePlay,
    toggleFullscreen,
    scheduleHideControls,
    openQuickNote,
    closeQuickNote,
    showQuickNote,
    inspectMarker,
    showShortcuts,
    showSpeedMenu,
    toggleMute,
  ]);

  useEffect(() => {
    if (countdown === null) return;
    if (countdown <= 0) {
      setCountdown(null);
      onNextLessonRef.current();
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(timer);
  }, [countdown]);

  function handleLoadedMetadata() {
    const vid = videoRef.current;
    if (!vid) return;
    vid.playbackRate = speed;
    vid.volume = volume;
    vid.muted = isMuted;
    const dur = Number.isFinite(vid.duration) ? vid.duration : lesson.duration_seconds || 0;
    setDuration(dur);

    if (initialTimeSeconds !== null && initialTimeSeconds >= 0) {
      vid.currentTime = Math.min(initialTimeSeconds, dur || initialTimeSeconds);
    } else {
      const savedPos = lesson.progress.position_seconds || 0;
      if (savedPos > 3 && savedPos < (dur || Infinity) - 5) {
        vid.currentTime = savedPos;
      }
    }
    setCurrentTime(vid.currentTime);
    if (autoStart) {
      vid.play().catch(() => {});
    }
  }

  function captureThumbnailIfMissing(vid: HTMLVideoElement) {
    if (lesson.thumbnail_url || thumbCapturedRef.current) return;
    if (!vid.videoWidth || !vid.videoHeight || vid.currentTime < 1.5) return;

    thumbCapturedRef.current = true;
    try {
      const targetWidth = Math.min(480, vid.videoWidth);
      const targetHeight = Math.round((vid.videoHeight / vid.videoWidth) * targetWidth);
      const canvas = document.createElement("canvas");
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(vid, 0, 0, targetWidth, targetHeight);
      canvas.toBlob(
        async (blob) => {
          if (!blob) return;
          const form = new FormData();
          form.append("file", blob, "thumb.jpg");
          const token = getToken();
          const res = await fetch(`${API_BASE}/api/lessons/${lesson.id}/thumbnail`, {
            method: "POST",
            credentials: "include",
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            body: form,
          });
          if (res.ok) {
            const data = (await res.json()) as { thumbnail_url: string };
            onThumbnailCaptured?.(lesson.id, data.thumbnail_url);
          }
        },
        "image/jpeg",
        0.82
      );
    } catch {
      // Ignore CORS/tainted canvas failures silently
    }
  }

  function updateBuffered(vid: HTMLVideoElement) {
    if (!vid.duration || vid.buffered.length === 0) return;
    const end = vid.buffered.end(vid.buffered.length - 1);
    setBufferedPercent(Math.min(100, (end / vid.duration) * 100));
  }

  function handleTimeUpdate() {
    const vid = videoRef.current;
    if (!vid) return;
    if (!isScrubbing) {
      setCurrentTime(vid.currentTime);
    }
    updateBuffered(vid);
    captureThumbnailIfMissing(vid);
    const current = Math.floor(vid.currentTime);
    if (Math.abs(current - lastSavedRef.current) >= 5) {
      saveProgress(current);
    }
  }

  function handlePause() {
    setIsPlaying(false);
    setControlsVisible(true);
    if (videoRef.current) {
      saveProgress(videoRef.current.currentTime);
    }
  }

  function handleEnded() {
    setIsPlaying(false);
    setControlsVisible(true);
    if (videoRef.current) {
      saveProgress(videoRef.current.duration || lesson.duration_seconds, true);
    }
    if (autoPlayNext && hasNext) {
      setCountdown(5);
    }
  }

  function seekFromClientX(clientX: number) {
    const bar = seekBarRef.current;
    const vid = videoRef.current;
    if (!bar || !vid || !duration) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextTime = ratio * duration;
    vid.currentTime = nextTime;
    setCurrentTime(nextTime);
  }

  function updateHoverFromClientX(clientX: number) {
    const bar = seekBarRef.current;
    if (!bar || !duration) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setHoverPercent(ratio * 100);
    setHoverTime(ratio * duration);
  }

  const streamUrl = lessonStreamUrl(lesson.id);
  const downloadUrl = lessonStreamUrl(lesson.id, true);
  const playedPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const showHud =
    controlsVisible ||
    !isPlaying ||
    showSpeedMenu ||
    showShortcuts ||
    showQuickNote ||
    Boolean(inspectMarker) ||
    isScrubbing ||
    countdown !== null;

  const VolumeIcon = isMuted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div className="space-y-3">
      {/* Custom Player Container (also the Fullscreen root) */}
      <div
        ref={playerContainerRef}
        onMouseMove={scheduleHideControls}
        onMouseLeave={() => {
          if (isPlaying && !showSpeedMenu && !showShortcuts && !isScrubbing) {
            setControlsVisible(false);
          }
        }}
        className={`group/player relative aspect-video w-full overflow-hidden rounded-[10px] border border-[var(--p-border)] bg-black select-none ${
          isFullscreen
            ? "!aspect-auto h-screen w-screen max-h-none rounded-none border-0"
            : "max-h-[80dvh]"
        } ${!showHud && isPlaying ? "cursor-none" : ""}`}
      >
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
            {downloadsEnabled && (
              <a href={downloadUrl} download className="btn-primary mt-2">
                <Download className="h-4 w-4" />
                Baixar vídeo
              </a>
            )}
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              src={streamUrl}
              crossOrigin="use-credentials"
              playsInline
              onClick={() => {
                setShowSpeedMenu(false);
                setShowShortcuts(false);
                togglePlay();
              }}
              onDoubleClick={(e) => {
                e.preventDefault();
                toggleFullscreen();
              }}
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={handleTimeUpdate}
              onProgress={() => videoRef.current && updateBuffered(videoRef.current)}
              onPlay={() => {
                setIsPlaying(true);
                setIsBuffering(false);
                scheduleHideControls();
              }}
              onPlaying={() => setIsBuffering(false)}
              onWaiting={() => setIsBuffering(true)}
              onCanPlay={() => setIsBuffering(false)}
              onPause={handlePause}
              onEnded={handleEnded}
              onError={() => setPlaybackError(true)}
              className="h-full w-full bg-black object-contain"
            />

            {/* Buffering spinner */}
            {isBuffering && countdown === null && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
                <Loader2 className="h-10 w-10 animate-spin text-[var(--p-accent)]" />
              </div>
            )}

            {/* Center Play button when paused */}
            {!isPlaying && !isBuffering && countdown === null && (
              <button
                type="button"
                onClick={togglePlay}
                aria-label="Reproduzir vídeo"
                className="absolute left-1/2 top-1/2 flex h-14 w-14 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[var(--p-accent)] text-[var(--p-accent-ink)] shadow-xl transition hover:scale-105 cursor-pointer"
              >
                <Play className="ml-0.5 h-6 w-6 fill-current" />
              </button>
            )}

            {/* Fullscreen top bar: lesson title + active Pomodoro pill */}
            {isFullscreen && (
              <div
                className={`pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-4 bg-gradient-to-b from-black/75 to-transparent px-5 pb-8 pt-4 transition-opacity duration-200 ${
                  showHud || pomodoroHud?.active ? "opacity-100" : "opacity-0"
                }`}
              >
                <p
                  className={`truncate text-sm font-medium text-white/95 transition-opacity duration-200 ${
                    showHud ? "opacity-100" : "opacity-0"
                  }`}
                >
                  {lesson.lesson_code ? `${lesson.lesson_code} · ` : ""}
                  {lesson.title}
                </p>
                {pomodoroHud?.active && (
                  <span
                    className={`font-mono-num shrink-0 rounded-[7px] border px-2.5 py-1 text-xs backdrop-blur-sm ${
                      pomodoroHud.phase === "break"
                        ? "border-sky-400/40 bg-black/70 text-sky-300"
                        : "border-[var(--p-accent)]/40 bg-black/70 text-[var(--p-accent)]"
                    }`}
                  >
                    {pomodoroHud.phase === "break" ? "Pausa" : "Foco"} · {pomodoroHud.label}
                  </span>
                )}
              </div>
            )}

            {/* Custom Controls Overlay (inside video — works in normal, theater & fullscreen) */}
            {countdown === null && (
              <div
                onClick={(e) => e.stopPropagation()}
                className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3.5 pb-3 pt-10 transition-opacity duration-200 sm:px-4 ${
                  showHud ? "opacity-100" : "pointer-events-none opacity-0"
                }`}
              >
                {/* Seek Bar */}
                <div
                  ref={seekBarRef}
                  role="slider"
                  aria-label="Linha do tempo do vídeo"
                  aria-valuemin={0}
                  aria-valuemax={Math.floor(duration)}
                  aria-valuenow={Math.floor(currentTime)}
                  tabIndex={0}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    setIsScrubbing(true);
                    seekFromClientX(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    updateHoverFromClientX(e.clientX);
                    if (isScrubbing) seekFromClientX(e.clientX);
                  }}
                  onPointerUp={() => setIsScrubbing(false)}
                  onPointerLeave={() => {
                    setHoverTime(null);
                    setIsScrubbing(false);
                  }}
                  className="group/seek relative mb-2.5 flex h-4 cursor-pointer items-center"
                >
                  {hoverTime !== null && (
                    <span
                      style={{ left: `${Math.max(4, Math.min(96, hoverPercent))}%` }}
                      className="font-mono-num pointer-events-none absolute bottom-5 -translate-x-1/2 rounded-[5px] bg-black/90 px-1.5 py-0.5 text-[10px] text-white shadow"
                    >
                      {formatDuration(Math.floor(hoverTime))}
                    </span>
                  )}

                  <div className="relative h-1 w-full overflow-hidden rounded-full bg-white/20 transition-all group-hover/seek:h-1.5">
                    <div
                      className="absolute inset-y-0 left-0 bg-white/30"
                      style={{ width: `${bufferedPercent}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 bg-[var(--p-accent)]"
                      style={{ width: `${playedPercent}%` }}
                    />
                  </div>

                  {/* Note & Flashcard timeline markers */}
                  {duration > 0 &&
                    markers.map((m, idx) => {
                      const leftPct = Math.max(0.5, Math.min(99.5, (m.time / duration) * 100));
                      return (
                        <button
                          key={`${m.type}-${m.time}-${idx}`}
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (videoRef.current) {
                              videoRef.current.currentTime = m.time;
                              setCurrentTime(m.time);
                            }
                            setShowQuickNote(false);
                            setInspectMarker(m);
                            setInspectMarkerReveal(false);
                          }}
                          title={`${formatDuration(m.time)} · ${
                            m.type === "note" ? "Anotação" : "Flashcard"
                          }: ${m.label}`}
                          aria-label={`Ir para ${m.type === "note" ? "anotação" : "flashcard"} em ${formatDuration(m.time)}`}
                          style={{ left: `${leftPct}%` }}
                          className={`absolute top-1/2 z-10 h-2.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-transform hover:scale-150 cursor-pointer ${
                            m.type === "flashcard"
                              ? "bg-sky-400 shadow-[0_0_4px_rgba(56,189,248,0.8)]"
                              : "bg-white shadow-[0_0_4px_rgba(255,255,255,0.8)]"
                          }`}
                        />
                      );
                    })}

                  <span
                    style={{ left: `${playedPercent}%` }}
                    className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 rounded-full bg-[var(--p-accent)] opacity-0 shadow transition-opacity group-hover/seek:opacity-100"
                  />
                </div>

                {/* Controls Row */}
                <div className="flex items-center justify-between gap-2 text-xs text-white">
                  {/* Left: Play, ±10s, Volume, Time */}
                  <div className="flex items-center gap-0.5 sm:gap-1.5">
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
                      {isPlaying ? (
                        <Pause className="h-4 w-4 fill-current" />
                      ) : (
                        <Play className="ml-0.5 h-4 w-4 fill-current" />
                      )}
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
                      onClick={() => {
                        if (videoRef.current) {
                          videoRef.current.currentTime = Math.max(0, videoRef.current.currentTime - 10);
                        }
                      }}
                      aria-label="Voltar 10 segundos"
                      title="Voltar 10s (J ou ←)"
                      className="flex h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (videoRef.current) {
                          videoRef.current.currentTime = Math.min(
                            duration || Infinity,
                            videoRef.current.currentTime + 10
                          );
                        }
                      }}
                      aria-label="Avançar 10 segundos"
                      title="Avançar 10s (L ou →)"
                      className="flex h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                    </button>

                    {/* Volume (always visible with percentage) */}
                    <div className="flex items-center gap-1.5 pl-0.5">
                      <button
                        type="button"
                        onClick={toggleMute}
                        aria-label={isMuted || volume === 0 ? "Ativar som" : "Silenciar"}
                        title={isMuted || volume === 0 ? "Ativar som (M)" : "Silenciar (M)"}
                        className="flex h-8 w-8 items-center justify-center rounded-[7px] text-white/85 transition hover:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <VolumeIcon className="h-4 w-4" />
                      </button>
                      <input
                        type="range"
                        aria-label="Volume"
                        min={0}
                        max={1}
                        step={0.05}
                        value={isMuted ? 0 : volume}
                        onChange={(e) => {
                          const next = Number(e.target.value);
                          setVolume(next);
                          if (next > 0) {
                            lastNonZeroVolumeRef.current = next;
                            if (isMuted) setIsMuted(false);
                          }
                        }}
                        className="hidden h-1 w-16 shrink-0 cursor-pointer accent-[var(--p-accent)] sm:block"
                      />
                      <span className="font-mono-num hidden w-8 text-[10px] text-white/75 sm:inline">
                        {Math.round((isMuted ? 0 : volume) * 100)}%
                      </span>
                    </div>

                    <span className="font-mono-num ml-1 text-[10px] text-white/85 sm:ml-1.5 sm:text-[11px]">
                      {formatDuration(Math.floor(currentTime))}
                      <span className="hidden text-white/45 sm:inline"> / {formatDuration(Math.floor(duration))}</span>
                    </span>
                  </div>

                  {/* Right: [Quick Note] | [Auto-play, Speed, Shortcuts] | [PiP, Theater, Fullscreen] */}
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
                      onClick={() => setAutoPlayNext((v) => !v)}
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
                              setSpeed(s);
                              setShowSpeedMenu(false);
                            }}
                            className={`font-mono-num flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-xs transition cursor-pointer ${
                              speed === s
                                ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)] font-semibold"
                                : "text-white/85 hover:bg-white/10"
                            }`}
                          >
                            <span>{s}x</span>
                            {speed === s && <Check className="h-3 w-3" />}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Shortcuts popover */}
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

                    <button
                      type="button"
                      onClick={togglePiP}
                      aria-label="Picture-in-Picture"
                      title="Picture-in-Picture"
                      className="hidden h-8 w-8 items-center justify-center rounded-[7px] text-white/80 transition hover:bg-white/10 hover:text-white sm:flex cursor-pointer"
                    >
                      <PictureInPicture2 className="h-4 w-4" />
                    </button>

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
                      {isFullscreen ? (
                        <Minimize className="h-4 w-4" />
                      ) : (
                        <Maximize className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* Quick Note / Quick Flashcard overlay inside player (works in fullscreen!) */}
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
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      closeQuickNote(true);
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
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      closeQuickNote(true);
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
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      closeQuickNote(true);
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

        {/* Marker inspection card inside player (view note or flashcard during video/fullscreen) */}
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
                aria-label="Fechar consulta"
                className="text-[var(--p-muted)] transition hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="max-h-52 overflow-y-auto pr-1">
              <MarkdownText content={inspectMarker.content} />
              {inspectMarker.type === "flashcard" && inspectMarker.back && (
                <div className="mt-3 border-t border-dashed border-[var(--p-border)] pt-2.5">
                  {inspectMarkerReveal ? (
                    <MarkdownText content={inspectMarker.back} />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setInspectMarkerReveal(true)}
                      className="btn-secondary !min-h-[30px] w-full text-xs"
                    >
                      Ver resposta
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Saved note confirmation toast inside player */}
        {quickNoteToast && (
          <div className="font-mono-num pointer-events-none absolute right-4 top-4 z-30 inline-flex items-center gap-1.5 rounded-[8px] border border-[var(--p-accent)]/40 bg-black/85 px-3 py-1.5 text-xs text-[var(--p-accent)] shadow-lg backdrop-blur-sm">
            <Check className="h-3.5 w-3.5" />
            {quickNoteToast}
          </div>
        )}

        {/* Next lesson countdown overlay (also visible inside fullscreen!) */}
        {countdown !== null && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/85 backdrop-blur-sm">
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

      {/* Slim lesson actions bar below the player */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              saveProgress(
                videoRef.current?.currentTime || lesson.progress.position_seconds,
                !lesson.progress.is_completed
              )
            }
            className={
              lesson.progress.is_completed
                ? "inline-flex h-[34px] items-center gap-1.5 rounded-[8px] border border-[var(--p-accent)]/40 bg-[var(--p-accent)]/15 px-3 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/25 cursor-pointer"
                : "btn-secondary !min-h-[34px] !px-3 text-xs"
            }
          >
            <Check className="h-3.5 w-3.5" />
            {lesson.progress.is_completed ? "Aula concluída" : "Marcar como concluída"}
          </button>

          {downloadsEnabled && (
            <a
              href={downloadUrl}
              download
              className="btn-secondary !min-h-[34px] !px-2.5 text-xs"
              title="Baixar arquivo de vídeo para o seu dispositivo"
            >
              <Download className="h-3.5 w-3.5" />
              Baixar vídeo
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
