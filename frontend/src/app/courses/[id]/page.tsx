"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  ExternalLink,
  HardDrive,
  Pencil,
  RefreshCw,
} from "lucide-react";
import {
  apiFetch,
  attachmentDownloadUrl,
  CourseDetail,
  Lesson,
} from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { VideoPlayer } from "@/components/VideoPlayer";
import { NotesPanel } from "@/components/NotesPanel";
import { formatBytes, formatDuration } from "@/lib/format";

export default function CoursePlayerPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { user } = useAuth();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});
  const [activeTab, setActiveTab] = useState<"materials" | "notes">("materials");
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const getTimeRef = useRef<() => number>(() => 0);
  const seekToRef = useRef<(sec: number) => void>(() => {});

  const loadCourse = useCallback(async () => {
    if (!params.id) return;
    const data = await apiFetch<CourseDetail>(`/api/courses/${params.id}`);
    setCourse(data);
    return data;
  }, [params.id]);

  useEffect(() => {
    if (!user) return;
    loadCourse().then((data) => {
      if (!data) return;
      const requested = searchParams.get("lesson");
      const allLessons = data.modules.flatMap((m) => m.lessons);
      if (requested && allLessons.some((l) => l.id === requested)) {
        setActiveLessonId(requested);
      } else if (data.last_lesson_id && allLessons.some((l) => l.id === data.last_lesson_id)) {
        setActiveLessonId(data.last_lesson_id);
      } else if (allLessons.length > 0) {
        setActiveLessonId(allLessons[0].id);
      }
    });
  }, [user, loadCourse, searchParams]);

  const flatLessons = useMemo<Lesson[]>(
    () => (course ? course.modules.flatMap((m) => m.lessons) : []),
    [course]
  );

  const activeIndex = flatLessons.findIndex((l) => l.id === activeLessonId);
  const activeLesson = activeIndex >= 0 ? flatLessons[activeIndex] : null;
  const hasNext = activeIndex >= 0 && activeIndex < flatLessons.length - 1;

  const handleProgressUpdated = useCallback(
    (lessonId: string, position: number, isCompleted: boolean) => {
      setCourse((prev) => {
        if (!prev) return prev;
        let completedTotal = 0;
        let lessonTotal = 0;
        const modules = prev.modules.map((mod) => {
          let modCompleted = 0;
          const lessons = mod.lessons.map((l) => {
            lessonTotal++;
            const updated =
              l.id === lessonId
                ? {
                    ...l,
                    progress: {
                      ...l.progress,
                      position_seconds: position,
                      is_completed: isCompleted,
                    },
                  }
                : l;
            if (updated.progress.is_completed) {
              modCompleted++;
              completedTotal++;
            }
            return updated;
          });
          return { ...mod, completed_lessons: modCompleted, lessons };
        });
        return {
          ...prev,
          completed_lessons: completedTotal,
          progress_percent: lessonTotal > 0 ? Math.round((completedTotal / lessonTotal) * 1000) / 10 : 0,
          modules,
        };
      });
    },
    []
  );

  async function handleSync() {
    if (!course) return;
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await apiFetch<{ lessons_added: number }>(`/api/telegram/sync/${course.id}`, {
        method: "POST",
      });
      await loadCourse();
      setSyncMessage(
        res.lessons_added > 0
          ? `${res.lessons_added} nova(s) aula(s) importada(s).`
          : "Curso já está atualizado."
      );
    } catch {
      setSyncMessage("Erro ao sincronizar com o Telegram.");
    } finally {
      setSyncing(false);
    }
  }

  if (!course) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--p-accent)] border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1360px] px-5 py-6 sm:px-8">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--p-border)] pb-5">
        <div className="flex items-center gap-3.5">
          <Link href="/" className="btn-secondary !min-h-[36px] !px-3 text-xs">
            <ArrowLeft className="h-3.5 w-3.5" />
            Catálogo
          </Link>
          <div>
            <h1 className="text-lg font-medium text-white sm:text-xl">{course.title}</h1>
            <p className="font-mono-num text-xs text-[var(--p-muted)]">
              {course.completed_lessons}/{course.total_lessons} aulas concluídas · {Math.round(course.progress_percent)}%
            </p>
          </div>
        </div>

        {user?.role === "ADMIN" && (
          <div className="flex flex-wrap items-center gap-2">
            {syncMessage && <span className="text-xs text-[var(--p-accent)]">{syncMessage}</span>}
            <button onClick={handleSync} disabled={syncing} className="btn-secondary !min-h-[36px] text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
              Buscar novas aulas
            </button>
            <Link href={`/courses/${course.id}/edit`} className="btn-secondary !min-h-[36px] text-xs">
              <Pencil className="h-3.5 w-3.5" />
              Editar curso
            </Link>
          </div>
        )}
      </div>

      {/* Main Layout */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        <div className="min-w-0 space-y-6">
          {activeLesson ? (
            <>
              <VideoPlayer
                lesson={activeLesson}
                hasNext={hasNext}
                onProgressUpdated={handleProgressUpdated}
                onNextLesson={() => {
                  if (hasNext) setActiveLessonId(flatLessons[activeIndex + 1].id);
                }}
                onTimeRefReady={(getTime, seekTo) => {
                  getTimeRef.current = getTime;
                  seekToRef.current = seekTo;
                }}
                onOfflineStatusChange={() => loadCourse()}
              />

              <div className="flex flex-wrap items-center gap-2.5">
                {activeLesson.lesson_code && (
                  <span className="font-mono-num rounded-[6px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--p-accent)]">
                    {activeLesson.lesson_code}
                  </span>
                )}
                <h2 className="text-xl font-medium text-white">{activeLesson.title}</h2>
              </div>

              {/* Tabs */}
              <div className="surface-card overflow-hidden">
                <div className="flex border-b border-[var(--p-border)]" role="tablist">
                  <button
                    role="tab"
                    aria-selected={activeTab === "materials"}
                    onClick={() => setActiveTab("materials")}
                    className={`min-h-[44px] border-b-2 px-5 text-sm font-medium transition ${
                      activeTab === "materials"
                        ? "border-[var(--p-accent)] text-white"
                        : "border-transparent text-[var(--p-muted)] hover:text-white"
                    }`}
                  >
                    Descrição e materiais ({activeLesson.attachments.length})
                  </button>
                  <button
                    role="tab"
                    aria-selected={activeTab === "notes"}
                    onClick={() => setActiveTab("notes")}
                    className={`min-h-[44px] border-b-2 px-5 text-sm font-medium transition ${
                      activeTab === "notes"
                        ? "border-[var(--p-accent)] text-white"
                        : "border-transparent text-[var(--p-muted)] hover:text-white"
                    }`}
                  >
                    Minhas anotações
                  </button>
                </div>

                <div className="p-5">
                  {activeTab === "materials" ? (
                    <div className="space-y-5">
                      {activeLesson.description_caption ? (
                        <p className="whitespace-pre-wrap text-sm leading-relaxed text-white/85">
                          {activeLesson.description_caption}
                        </p>
                      ) : (
                        <p className="text-xs text-[var(--p-muted)]">
                          Sem descrição adicional nesta aula.
                        </p>
                      )}

                      {activeLesson.attachments.length > 0 && (
                        <div className="space-y-3 border-t border-[var(--p-border)] pt-4">
                          <h3 className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
                            Materiais complementares
                          </h3>
                          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            {activeLesson.attachments.map((att) =>
                              att.external_url ? (
                                <a
                                  key={att.id}
                                  href={att.external_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center justify-between rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] px-4 py-3 text-xs text-white transition hover:border-[var(--p-border-strong)]"
                                >
                                  <span className="truncate font-medium">{att.title}</span>
                                  <ExternalLink className="ml-2 h-3.5 w-3.5 shrink-0 text-[var(--p-accent)]" />
                                </a>
                              ) : (
                                <a
                                  key={att.id}
                                  href={attachmentDownloadUrl(att.id)}
                                  className="flex items-center justify-between rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] px-4 py-3 text-xs text-white transition hover:border-[var(--p-border-strong)]"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate font-medium">{att.title}</p>
                                    <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
                                      {formatBytes(att.file_size_bytes)}
                                    </p>
                                  </div>
                                  <Download className="ml-2 h-3.5 w-3.5 shrink-0 text-[var(--p-accent)]" />
                                </a>
                              )
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <NotesPanel
                      lessonId={activeLesson.id}
                      getCurrentTime={() => getTimeRef.current()}
                      onSeek={(sec) => seekToRef.current(sec)}
                    />
                  )}
                </div>
              </div>
            </>
          ) : (
            <div className="surface-card flex aspect-video items-center justify-center text-sm text-[var(--p-muted)]">
              Este curso ainda não possui aulas visíveis.
            </div>
          )}
        </div>

        {/* Playlist Sidebar */}
        <aside className="surface-card flex max-h-[calc(100vh-110px)] flex-col overflow-hidden lg:sticky lg:top-20">
          <div className="border-b border-[var(--p-border)] p-4">
            <div className="font-mono-num mb-2 flex items-center justify-between text-xs">
              <span className="font-medium text-white">Conteúdo do curso</span>
              <span className="text-[var(--p-accent)]">{Math.round(course.progress_percent)}%</span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-[var(--p-accent)] transition-all duration-300"
                style={{ width: `${course.progress_percent}%` }}
              />
            </div>
          </div>

          <div className="flex-1 divide-y divide-[var(--p-border)] overflow-y-auto">
            {course.modules.map((mod) => {
              const collapsed = !!collapsedModules[mod.id];
              return (
                <div key={mod.id}>
                  <button
                    onClick={() =>
                      setCollapsedModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }))
                    }
                    className="flex w-full items-center justify-between bg-white/[0.02] px-4 py-3.5 text-left transition hover:bg-white/[0.05]"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate text-xs font-semibold text-white">{mod.title}</p>
                      <p className="font-mono-num mt-0.5 text-[11px] text-[var(--p-muted)]">
                        {mod.completed_lessons}/{mod.total_lessons} aulas
                      </p>
                    </div>
                    {collapsed ? (
                      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--p-muted)]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-[var(--p-muted)]" />
                    )}
                  </button>

                  {!collapsed && (
                    <div className="divide-y divide-white/[0.05]">
                      {mod.lessons.map((lesson) => {
                        const isActive = lesson.id === activeLessonId;
                        return (
                          <button
                            key={lesson.id}
                            onClick={() => setActiveLessonId(lesson.id)}
                            className={`flex w-full items-start gap-3 px-4 py-3 text-left transition ${
                              isActive
                                ? "bg-[var(--p-accent)]/12 text-white"
                                : "text-white/80 hover:bg-white/[0.03]"
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                                lesson.progress.is_completed
                                  ? "border-[var(--p-accent)] bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
                                  : isActive
                                  ? "border-[var(--p-accent)]"
                                  : "border-white/25"
                              }`}
                            >
                              {lesson.progress.is_completed && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="line-clamp-2 text-xs font-medium leading-snug">
                                {lesson.lesson_code && (
                                  <span className="font-mono-num mr-1.5 text-[var(--p-accent)]">
                                    {lesson.lesson_code}
                                  </span>
                                )}
                                {lesson.title}
                              </p>
                              <div className="font-mono-num mt-1 flex items-center gap-2 text-[10px] text-[var(--p-muted)]">
                                {lesson.duration_seconds > 0 && (
                                  <span>{formatDuration(lesson.duration_seconds)}</span>
                                )}
                                {lesson.is_cached_offline && (
                                  <span className="inline-flex items-center gap-0.5 text-[var(--p-accent)]">
                                    <HardDrive className="h-2.5 w-2.5" />
                                    Offline
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
}
