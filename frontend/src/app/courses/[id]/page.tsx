"use client";

import {
  memo,
  type Ref,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  ExternalLink,
  FileText,
  HardDrive,
  LayoutGrid,
  Link2,
  List,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  apiFetch,
  attachmentDownloadUrl,
  CourseDetail,
  FlashcardItem,
  Lesson,
  mediaUrl,
  Note,
} from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { TimelineMarker, VideoPlayer } from "@/components/VideoPlayer";
import { YouTubePlayer } from "@/components/YouTubePlayer";
import { NotesPanel } from "@/components/NotesPanel";
import { FlashcardsPanel } from "@/components/FlashcardsPanel";
import { ConfirmModal } from "@/components/ConfirmModal";
import { RichDescription } from "@/components/RichDescription";
import { SlidingTabs } from "@/components/SlidingTabs";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { formatBytes, formatDuration, formatHumanDuration } from "@/lib/format";

const LARGE_COURSE_THRESHOLD = 100;
const OVERVIEW_PAGE_SIZE = 48;
const SIDEBAR_WINDOW_SIZE = 60;
const MATERIALS_PAGE_SIZE = 60;

interface CourseMaterialFile {
  id: string;
  title: string;
  file_name?: string | null;
  file_size_bytes: number;
  lesson_id: string;
  lesson_code?: string | null;
  lesson_title: string;
  module_title: string;
}

interface CourseMaterialLink {
  id: string;
  title: string;
  external_url: string;
  lesson_id: string;
  lesson_code?: string | null;
  lesson_title: string;
  module_title: string;
}

function LoadMoreSentinel({ onVisible }: { onVisible: () => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cbRef = useRef(onVisible);
  cbRef.current = onVisible;

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          cbRef.current();
        }
      },
      { rootMargin: "420px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return <div ref={ref} className="h-1 w-full" aria-hidden="true" />;
}

const OverviewLessonRow = memo(function OverviewLessonRow({
  lesson,
  isActive,
  onSelect,
}: {
  lesson: Lesson;
  isActive: boolean;
  onSelect: (lessonId: string) => void;
}) {
  const pct = lesson.progress.is_completed
    ? 100
    : lesson.duration_seconds > 0
      ? Math.min(100, Math.round((lesson.progress.position_seconds / lesson.duration_seconds) * 100))
      : 0;

  return (
    <button
      type="button"
      onClick={() => onSelect(lesson.id)}
      className={`group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition cursor-pointer ${
        isActive ? "bg-[var(--p-accent)]/10 text-white" : "text-white/85 hover:bg-white/[0.03]"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
            lesson.progress.is_completed
              ? "border-[var(--p-accent)] bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
              : isActive
                ? "border-[var(--p-accent)] text-[var(--p-accent)]"
                : "border-white/25 text-transparent group-hover:border-white/50"
          }`}
        >
          {lesson.progress.is_completed ? (
            <Check className="h-3 w-3 stroke-[3]" />
          ) : (
            <Play className="ml-0.5 h-2.5 w-2.5 fill-current" />
          )}
        </span>

        {lesson.lesson_code && (
          <span className="font-mono-num shrink-0 rounded-[5px] border border-[var(--p-border)] bg-[var(--p-bg)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--p-accent)]">
            {lesson.lesson_code}
          </span>
        )}

        <span className="min-w-0 flex-1 truncate text-sm font-medium group-hover:text-[var(--p-accent)]">
          {lesson.title}
        </span>
      </div>

      <div className="font-mono-num flex shrink-0 items-center gap-3 text-xs text-[var(--p-muted)]">
        {lesson.is_cached_offline && (
          <span className="hidden items-center gap-1 text-[11px] text-[var(--p-accent)] sm:inline-flex">
            <HardDrive className="h-3 w-3" />
            Offline
          </span>
        )}
        {pct > 0 && pct < 100 && (
          <div className="hidden h-1 w-14 overflow-hidden rounded-full bg-white/10 sm:block">
            <div className="h-full bg-[var(--p-accent)]" style={{ width: `${pct}%` }} />
          </div>
        )}
        {lesson.duration_seconds > 0 && <span>{formatDuration(lesson.duration_seconds)}</span>}
      </div>
    </button>
  );
});

const OverviewLessonCard = memo(function OverviewLessonCard({
  lesson,
  fallbackCover,
  isActive,
  onSelect,
}: {
  lesson: Lesson;
  fallbackCover: string | null;
  isActive: boolean;
  onSelect: (lessonId: string) => void;
}) {
  const lessonThumb = mediaUrl(lesson.thumbnail_url);
  const thumb = lessonThumb || fallbackCover;
  const isFallbackCover = !lessonThumb && Boolean(fallbackCover);
  const pct = lesson.progress.is_completed
    ? 100
    : lesson.duration_seconds > 0
      ? Math.min(100, Math.round((lesson.progress.position_seconds / lesson.duration_seconds) * 100))
      : 0;

  return (
    <button
      type="button"
      onClick={() => onSelect(lesson.id)}
      className={`card-interactive group flex flex-col overflow-hidden text-left ${
        isActive ? "!border-[var(--p-accent)]" : ""
      }`}
    >
      <div className="relative aspect-video w-full overflow-hidden bg-[#141414]">
        {thumb ? (
          <>
            <img
              src={thumb}
              alt={lesson.title}
              loading="lazy"
              decoding="async"
              className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03] ${
                isFallbackCover ? "opacity-55" : ""
              }`}
            />
            {isFallbackCover && (
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/20" />
            )}
          </>
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(rgba(218,250,156,0.06)_1px,transparent_1px)] [background-size:14px_14px]">
            <span className="font-mono-num text-lg font-medium text-white/25">
              {lesson.lesson_code || "AULA"}
            </span>
          </div>
        )}

        <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover:bg-black/40">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--p-accent)] text-[var(--p-accent-ink)] opacity-0 transition group-hover:opacity-100">
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </span>
        </div>

        {lesson.lesson_code && (
          <span className="font-mono-num absolute left-2.5 top-2.5 rounded-[5px] bg-black/80 px-1.5 py-0.5 text-[11px] font-medium text-[var(--p-accent)]">
            {lesson.lesson_code}
          </span>
        )}

        {lesson.progress.is_completed && (
          <span className="absolute right-2.5 top-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--p-accent)] text-[var(--p-accent-ink)]">
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
        )}

        {lesson.duration_seconds > 0 && (
          <span className="font-mono-num absolute bottom-2 right-2 rounded-[5px] bg-black/80 px-1.5 py-0.5 text-[10px] text-white">
            {formatDuration(lesson.duration_seconds)}
          </span>
        )}

        {pct > 0 && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
            <div className="h-full bg-[var(--p-accent)]" style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col p-3.5">
        <p className="line-clamp-2 text-xs font-medium leading-snug text-white group-hover:text-[var(--p-accent)]">
          {lesson.title}
        </p>
        {lesson.is_cached_offline && (
          <span className="font-mono-num mt-2 inline-flex items-center gap-1 text-[10px] text-[var(--p-accent)]">
            <HardDrive className="h-2.5 w-2.5" />
            Offline pronto
          </span>
        )}
      </div>
    </button>
  );
});

const SidebarLessonRow = memo(function SidebarLessonRow({
  lesson,
  isActive,
  itemRef,
  onSelect,
}: {
  lesson: Lesson;
  isActive: boolean;
  itemRef: Ref<HTMLButtonElement> | null;
  onSelect: (lessonId: string) => void;
}) {
  return (
    <button
      ref={itemRef}
      type="button"
      onClick={() => onSelect(lesson.id)}
      className={`flex w-full items-start gap-3 px-4 py-3 text-left transition cursor-pointer ${
        isActive ? "bg-[var(--p-accent)]/12 text-white" : "text-white/80 hover:bg-white/[0.03]"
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
          {lesson.duration_seconds > 0 && <span>{formatDuration(lesson.duration_seconds)}</span>}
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
});

const CourseMaterialsView = memo(function CourseMaterialsView({
  files,
  links,
  onOpenLesson,
}: {
  files: CourseMaterialFile[];
  links: CourseMaterialLink[];
  onOpenLesson: (lessonId: string) => void;
}) {
  const [filesLimit, setFilesLimit] = useState(MATERIALS_PAGE_SIZE);
  const [linksLimit, setLinksLimit] = useState(MATERIALS_PAGE_SIZE);
  const totalCount = files.length + links.length;

  return (
    <div className="space-y-8">
      {totalCount === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center px-6 py-16 text-center">
          <FileText className="h-7 w-7 text-[var(--p-muted)]" />
          <h3 className="mt-3 text-sm font-medium text-white">
            Nenhum material complementar encontrado
          </h3>
          <p className="mt-1 max-w-md text-xs text-[var(--p-muted)]">
            Este curso não possui PDFs, ZIPs ou links anexados nas mensagens importadas.
          </p>
        </div>
      ) : (
        <>
          {files.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-[var(--p-border)] pb-2">
                <h3 className="text-sm font-medium text-white">Arquivos para download</h3>
                <span className="font-mono-num text-xs text-[var(--p-muted)]">
                  {files.length} {files.length === 1 ? "arquivo" : "arquivos"}
                </span>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {files.slice(0, filesLimit).map((file) => (
                  <div key={file.id} className="surface-card flex flex-col justify-between gap-3 p-4">
                    <div className="min-w-0 space-y-1">
                      <p className="line-clamp-2 text-sm font-medium text-white">{file.title}</p>
                      <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
                        {formatBytes(file.file_size_bytes)}
                      </p>
                      <button
                        type="button"
                        onClick={() => onOpenLesson(file.lesson_id)}
                        className="block truncate text-left text-[11px] text-[var(--p-muted)] transition hover:text-[var(--p-accent)] cursor-pointer"
                      >
                        {file.lesson_code ? `${file.lesson_code} · ` : ""}
                        {file.lesson_title}
                      </button>
                    </div>
                    <a
                      href={attachmentDownloadUrl(file.id)}
                      className="btn-secondary !min-h-[36px] w-full text-xs"
                    >
                      <Download className="h-3.5 w-3.5 text-[var(--p-accent)]" />
                      Baixar arquivo
                    </a>
                  </div>
                ))}
              </div>
              {files.length > filesLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setFilesLimit((n) => n + MATERIALS_PAGE_SIZE)}
                    className="btn-secondary !min-h-[34px] text-xs"
                  >
                    Mostrar mais arquivos ({files.length - filesLimit} restantes)
                  </button>
                </div>
              )}
            </section>
          )}

          {links.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-baseline justify-between border-b border-[var(--p-border)] pb-2">
                <h3 className="text-sm font-medium text-white">Links do curso</h3>
                <span className="font-mono-num text-xs text-[var(--p-muted)]">
                  {links.length} {links.length === 1 ? "link" : "links"}
                </span>
              </div>
              <div className="surface-card divide-y divide-[var(--p-border)] overflow-hidden">
                {links.slice(0, linksLimit).map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--p-accent)]" />
                        <a
                          href={item.external_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate font-medium text-white hover:text-[var(--p-accent)]"
                        >
                          {item.title}
                        </a>
                      </div>
                      <p className="truncate pl-5 text-[11px] text-[var(--p-muted)]">
                        {item.external_url}
                      </p>
                    </div>
                    <a
                      href={item.external_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary !min-h-[34px] shrink-0 text-xs"
                    >
                      Abrir link
                      <ExternalLink className="h-3.5 w-3.5 text-[var(--p-accent)]" />
                    </a>
                  </div>
                ))}
              </div>
              {links.length > linksLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setLinksLimit((n) => n + MATERIALS_PAGE_SIZE)}
                    className="btn-secondary !min-h-[34px] text-xs"
                  >
                    Mostrar mais links ({links.length - linksLimit} restantes)
                  </button>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
});

export default function CoursePlayerPage() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { user } = useAuth();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const showCourseSpinner = useDelayedLoading(!course, 160);
  const [activeLessonId, setActiveLessonId] = useState<string | null>(null);
  const [collapsedModules, setCollapsedModules] = useState<Record<string, boolean>>({});
  const [overviewLimits, setOverviewLimits] = useState<Record<string, number>>({});
  const [sidebarWindows, setSidebarWindows] = useState<Record<string, { start: number; end: number }>>({});
  const [sidebarFilterLimits, setSidebarFilterLimits] = useState<Record<string, number>>({});
  const [courseMaterials, setCourseMaterials] = useState<{
    files: CourseMaterialFile[];
    links: CourseMaterialLink[];
  }>({ files: [], links: [] });
  const initializedCourseIdRef = useRef<string | null>(null);

  const shouldOpenPlayer = Boolean(searchParams.get("lesson") || searchParams.get("play"));
  const [isPlayerMode, setIsPlayerMode] = useState<boolean>(shouldOpenPlayer);
  const [theaterMode, setTheaterMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("trilha_theater_mode") === "1";
  });

  function toggleTheaterMode() {
    setTheaterMode((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("trilha_theater_mode", next ? "1" : "0");
      }
      return next;
    });
  }
  const [lessonFilter, setLessonFilter] = useState<string>("");
  const deferredLessonFilter = useDeferredValue(lessonFilter);

  useEffect(() => {
    setSidebarFilterLimits({});
  }, [deferredLessonFilter]);
  const [notesVersion, setNotesVersion] = useState(0);
  const [flashcardsVersion, setFlashcardsVersion] = useState(0);
  const [lessonMarkers, setLessonMarkers] = useState<TimelineMarker[]>([]);
  const [downloadsEnabled, setDownloadsEnabled] = useState(true);
  const [resettingProgress, setResettingProgress] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const activeLessonItemRef = useRef<HTMLButtonElement | null>(null);
  const [overviewTab, setOverviewTab] = useState<"lessons" | "materials">("lessons");
  const [overviewLayout, setOverviewLayout] = useState<"grid" | "list">(() => {
    if (typeof window === "undefined") return "grid";
    return localStorage.getItem("trilha_overview_layout") === "list" ? "list" : "grid";
  });

  function changeOverviewLayout(next: "grid" | "list") {
    setOverviewLayout(next);
    if (typeof window !== "undefined") {
      localStorage.setItem("trilha_overview_layout", next);
    }
  }
  const [playerTab, setPlayerTab] = useState<"description" | "materials" | "notes" | "flashcards">("description");
  const [autoStartVideo, setAutoStartVideo] = useState<boolean>(Boolean(searchParams.get("play")));

  const initialTimeParam = searchParams.get("t");
  const [initialTimeSeconds, setInitialTimeSeconds] = useState<number | null>(
    initialTimeParam !== null && !Number.isNaN(Number(initialTimeParam)) ? Number(initialTimeParam) : null
  );

  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const getTimeRef = useRef<() => number>(() => 0);
  const seekToRef = useRef<(sec: number) => void>(() => {});

  const loadCourse = useCallback(async () => {
    if (!params.id) return;
    const data = await apiFetch<CourseDetail>(`/api/courses/${params.id}`);
    const files: CourseMaterialFile[] = [];
    const links: CourseMaterialLink[] = [];
    for (const mod of data.modules) {
      for (const lesson of mod.lessons) {
        for (const att of lesson.attachments) {
          if (att.external_url) {
            links.push({
              id: att.id,
              title: att.title,
              external_url: att.external_url,
              lesson_id: lesson.id,
              lesson_code: lesson.lesson_code,
              lesson_title: lesson.title,
              module_title: mod.title,
            });
          } else {
            files.push({
              id: att.id,
              title: att.title,
              file_name: att.file_name,
              file_size_bytes: att.file_size_bytes,
              lesson_id: lesson.id,
              lesson_code: lesson.lesson_code,
              lesson_title: lesson.title,
              module_title: mod.title,
            });
          }
        }
      }
    }
    setCourseMaterials({ files, links });
    setCourse(data);
    return data;
  }, [params.id]);

  useEffect(() => {
    if (!user) return;
    loadCourse().then((data) => {
      if (!data) return;
      const requested = searchParams.get("lesson");
      const allLessons = data.modules.flatMap((m) => m.lessons);
      let initialLessonId: string | null = null;
      if (requested && allLessons.some((l) => l.id === requested)) {
        initialLessonId = requested;
      } else if (data.last_lesson_id && allLessons.some((l) => l.id === data.last_lesson_id)) {
        initialLessonId = data.last_lesson_id;
      } else if (allLessons.length > 0) {
        initialLessonId = allLessons[0].id;
      }
      if (initialLessonId) {
        setActiveLessonId(initialLessonId);
      }

      // For large courses (>100 lessons with multiple modules), start with only the active module open
      if (initializedCourseIdRef.current !== data.id) {
        initializedCourseIdRef.current = data.id;
        setOverviewLimits({});
        setSidebarWindows({});
        if (data.total_lessons > LARGE_COURSE_THRESHOLD && data.modules.length > 1) {
          const ownerMod =
            (initialLessonId &&
              data.modules.find((m) => m.lessons.some((l) => l.id === initialLessonId))) ||
            data.modules[0];
          const initialCollapsed: Record<string, boolean> = {};
          for (const mod of data.modules) {
            initialCollapsed[mod.id] = ownerMod ? mod.id !== ownerMod.id : true;
          }
          setCollapsedModules(initialCollapsed);
        } else {
          setCollapsedModules({});
        }
      }
    });
  }, [user, loadCourse, searchParams]);

  const flatLessons = useMemo<Lesson[]>(
    () => (course ? course.modules.flatMap((m) => m.lessons) : []),
    [course]
  );

  useEffect(() => {
    if (!user) return;
    apiFetch<{ downloads_enabled: boolean }>("/api/settings")
      .then((res) => setDownloadsEnabled(res.downloads_enabled))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user || !activeLessonId) {
      setLessonMarkers([]);
      return;
    }
    let cancelled = false;
    Promise.all([
      apiFetch<Note[]>(`/api/lessons/${activeLessonId}/notes`).catch(() => []),
      apiFetch<FlashcardItem[]>(`/api/flashcards?lesson_id=${activeLessonId}`).catch(() => []),
    ]).then(([notes, cards]) => {
      if (cancelled) return;
      const next: TimelineMarker[] = [
        ...notes.map((n) => ({
          time: n.timestamp_seconds,
          type: "note" as const,
          label: n.content.replace(/\s+/g, " ").slice(0, 60),
          content: n.content,
        })),
        ...cards
          .filter((c) => c.timestamp_seconds !== null && c.timestamp_seconds !== undefined)
          .map((c) => ({
            time: c.timestamp_seconds as number,
            type: "flashcard" as const,
            label: c.front.replace(/\s+/g, " ").slice(0, 60),
            content: c.front,
            back: c.back,
          })),
      ];
      setLessonMarkers(next);
    });
    return () => {
      cancelled = true;
    };
  }, [user, activeLessonId, notesVersion, flashcardsVersion]);

  const filteredModules = useMemo(() => {
    if (!course) return [];
    const term = deferredLessonFilter.trim().toLowerCase();
    if (!term) return course.modules;
    return course.modules
      .map((mod) => {
        const modMatches = mod.title.toLowerCase().includes(term);
        const lessons = modMatches
          ? mod.lessons
          : mod.lessons.filter((l) =>
              `${l.lesson_code || ""} ${l.title}`.toLowerCase().includes(term)
            );
        return { ...mod, lessons };
      })
      .filter((mod) => mod.lessons.length > 0);
  }, [course, deferredLessonFilter]);

  const totalMaterialsCount = courseMaterials.files.length + courseMaterials.links.length;
  const activeIndex = flatLessons.findIndex((l) => l.id === activeLessonId);
  const activeLesson = activeIndex >= 0 ? flatLessons[activeIndex] : null;
  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex >= 0 && activeIndex < flatLessons.length - 1;
  const fallbackCoverUrl = useMemo(() => mediaUrl(course?.cover_url), [course?.cover_url]);

  const handleProgressUpdated = useCallback(
    (lessonId: string, position: number, isCompleted: boolean) => {
      setCourse((prev) => {
        if (!prev) return prev;
        let modIdx = -1;
        let lesIdx = -1;
        for (let i = 0; i < prev.modules.length; i++) {
          const idx = prev.modules[i].lessons.findIndex((l) => l.id === lessonId);
          if (idx >= 0) {
            modIdx = i;
            lesIdx = idx;
            break;
          }
        }
        if (modIdx < 0) return prev;

        const targetMod = prev.modules[modIdx];
        const targetLesson = targetMod.lessons[lesIdx];
        if (
          targetLesson.progress.position_seconds === position &&
          targetLesson.progress.is_completed === isCompleted
        ) {
          return prev;
        }

        const wasCompleted = targetLesson.progress.is_completed;
        const completedDelta = (isCompleted ? 1 : 0) - (wasCompleted ? 1 : 0);
        const oldRem = wasCompleted
          ? 0
          : Math.max(0, targetLesson.duration_seconds - targetLesson.progress.position_seconds);
        const newRem = isCompleted ? 0 : Math.max(0, targetLesson.duration_seconds - position);

        const nextLessons = targetMod.lessons.slice();
        nextLessons[lesIdx] = {
          ...targetLesson,
          progress: {
            ...targetLesson.progress,
            position_seconds: position,
            is_completed: isCompleted,
          },
        };

        const nextModules = prev.modules.slice();
        nextModules[modIdx] = {
          ...targetMod,
          completed_lessons: Math.max(0, targetMod.completed_lessons + completedDelta),
          lessons: nextLessons,
        };

        const nextCompletedTotal = Math.max(0, prev.completed_lessons + completedDelta);
        return {
          ...prev,
          completed_lessons: nextCompletedTotal,
          remaining_duration_seconds: Math.max(0, prev.remaining_duration_seconds + (newRem - oldRem)),
          progress_percent:
            prev.total_lessons > 0
              ? Math.round((nextCompletedTotal / prev.total_lessons) * 1000) / 10
              : 0,
          modules: nextModules,
        };
      });
    },
    []
  );

  const handleThumbnailCaptured = useCallback((lessonId: string, thumbnailUrl: string) => {
    setCourse((prev) => {
      if (!prev) return prev;
      const modIdx = prev.modules.findIndex((m) => m.lessons.some((l) => l.id === lessonId));
      if (modIdx < 0) return prev;
      const targetMod = prev.modules[modIdx];
      const nextModules = prev.modules.slice();
      nextModules[modIdx] = {
        ...targetMod,
        lessons: targetMod.lessons.map((l) =>
          l.id === lessonId ? { ...l, thumbnail_url: thumbnailUrl } : l
        ),
      };
      return { ...prev, modules: nextModules };
    });
  }, []);

  async function handleSync() {
    if (!course) return;
    setSyncing(true);
    setSyncMessage(null);
    const isYoutube = course.source_type === "youtube";
    const endpoint = isYoutube
      ? `/api/courses/${course.id}/sync-youtube`
      : `/api/telegram/sync/${course.id}`;
    try {
      const res = await apiFetch<{ lessons_added: number }>(endpoint, {
        method: "POST",
      });
      await loadCourse();
      setSyncMessage(
        res.lessons_added > 0
          ? `${res.lessons_added} nova(s) aula(s) importada(s).`
          : "Curso já está atualizado."
      );
    } catch {
      setSyncMessage(
        isYoutube ? "Erro ao sincronizar playlist do YouTube." : "Erro ao sincronizar com o Telegram."
      );
    } finally {
      setSyncing(false);
    }
  }

  // Auto-expand active module, ensure sidebar window covers active lesson, and smoothly scroll to it
  useEffect(() => {
    if (!isPlayerMode || !activeLessonId || !course) return;
    const ownerMod = course.modules.find((m) => m.lessons.some((l) => l.id === activeLessonId));
    if (ownerMod) {
      if (collapsedModules[ownerMod.id]) {
        setCollapsedModules((prev) => ({ ...prev, [ownerMod.id]: false }));
      }
      const idx = ownerMod.lessons.findIndex((l) => l.id === activeLessonId);
      if (idx >= 0) {
        setSidebarWindows((prev) => {
          const cur = prev[ownerMod.id];
          if (cur && idx >= cur.start && idx < cur.end) return prev;
          const start =
            idx < SIDEBAR_WINDOW_SIZE
              ? 0
              : Math.max(0, idx - Math.floor(SIDEBAR_WINDOW_SIZE / 3));
          const end = Math.min(ownerMod.lessons.length, start + SIDEBAR_WINDOW_SIZE);
          return { ...prev, [ownerMod.id]: { start, end } };
        });
      }
    }
    const timer = setTimeout(() => {
      activeLessonItemRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }, 60);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLessonId, isPlayerMode]);

  async function handleConfirmResetProgress() {
    if (!course) return;
    setResettingProgress(true);
    try {
      await apiFetch(`/api/courses/${course.id}/progress`, { method: "DELETE" });
      setConfirmResetOpen(false);
      await loadCourse();
    } finally {
      setResettingProgress(false);
    }
  }

  const openLessonInPlayer = useCallback((lessonId: string, autoPlay = true) => {
    setInitialTimeSeconds(null);
    setActiveLessonId(lessonId);
    setAutoStartVideo(autoPlay);
    setIsPlayerMode(true);
    if (typeof document === "undefined" || !document.fullscreenElement) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const handleSelectOverviewLesson = useCallback(
    (lessonId: string) => openLessonInPlayer(lessonId, true),
    [openLessonInPlayer]
  );

  const handleOpenMaterialLesson = useCallback(
    (lessonId: string) => openLessonInPlayer(lessonId, false),
    [openLessonInPlayer]
  );

  const handleSelectSidebarLesson = useCallback((lessonId: string) => {
    setInitialTimeSeconds(null);
    setAutoStartVideo(true);
    setActiveLessonId(lessonId);
  }, []);

  const loadMoreOverviewLessons = useCallback((modId: string, step: number) => {
    setOverviewLimits((prev) => ({
      ...prev,
      [modId]: (prev[modId] ?? OVERVIEW_PAGE_SIZE) + step,
    }));
  }, []);

  if (!course) {
    return (
      <div className="flex min-h-[60vh] w-full items-center justify-center">
        {showCourseSpinner && (
          <div className="content-reveal h-5 w-5 animate-spin rounded-full border-2 border-[var(--p-accent)] border-t-transparent" />
        )}
      </div>
    );
  }

  const isLargeCourse = course.total_lessons > LARGE_COURSE_THRESHOLD;
  const hasActiveFilter = deferredLessonFilter.trim().length > 0;
  const openOverviewModulesCount = filteredModules.reduce(
    (acc, mod) => acc + (!collapsedModules[mod.id] || hasActiveFilter ? 1 : 0),
    0
  );
  const defaultOverviewLimit = openOverviewModulesCount > 6 ? 24 : OVERVIEW_PAGE_SIZE;

  return (
    <div className="content-reveal mx-auto w-full max-w-[1360px] px-4 py-5 sm:px-8 sm:py-7">
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--p-border)] pb-5">
        <div className="min-w-0 space-y-1.5">
          {isPlayerMode && (
            <button
              type="button"
              onClick={() => setIsPlayerMode(false)}
              className="inline-flex items-center gap-1.5 text-xs text-[var(--p-muted)] transition hover:text-white cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Voltar para a grade
            </button>
          )}

          <h1 className="text-xl font-medium text-white sm:text-2xl">{course.title}</h1>
          <p className="font-mono-num text-xs text-[var(--p-muted)]">
            {course.completed_lessons}/{course.total_lessons} aulas concluídas · {Math.round(course.progress_percent)}%
            {course.remaining_duration_seconds > 0 && ` · Restam ${formatHumanDuration(course.remaining_duration_seconds)}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isPlayerMode && activeLesson && (
            <button
              type="button"
              onClick={() => openLessonInPlayer(activeLesson.id, true)}
              className="btn-primary !min-h-[36px] text-xs"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              {course.last_lesson_id ? "Continuar assistindo" : "Assistir curso"}
            </button>
          )}

          {(course.completed_lessons > 0 || course.progress_percent > 0) && (
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              disabled={resettingProgress}
              title="Zerar seu progresso neste curso"
              className="btn-secondary !min-h-[36px] text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {resettingProgress ? "Zerando..." : "Zerar progresso"}
            </button>
          )}

          {user?.role === "ADMIN" && (
            <>
              {syncMessage && <span className="text-xs text-[var(--p-accent)]">{syncMessage}</span>}
              <button onClick={handleSync} disabled={syncing} className="btn-secondary !min-h-[36px] text-xs">
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                Buscar novas aulas
              </button>
              <Link href={`/courses/${course.id}/edit`} className="btn-secondary !min-h-[36px] text-xs">
                <Pencil className="h-3.5 w-3.5" />
                Editar curso
              </Link>
            </>
          )}
        </div>
      </div>

      {/* OVERVIEW MODE (Course Grid + Course Materials tabs) */}
      {!isPlayerMode ? (
        <div className="space-y-8">
          {course.description && (
            <p className="max-w-3xl text-sm leading-relaxed text-[var(--p-muted)]">
              {course.description}
            </p>
          )}

          <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[var(--p-accent)] transition-all duration-300"
              style={{ width: `${Math.min(100, course.progress_percent)}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--p-border)]">
            <SlidingTabs
              variant="underline"
              ariaLabel="Seções do curso"
              value={overviewTab}
              onChange={(v) => setOverviewTab(v as "lessons" | "materials")}
              items={[
                {
                  key: "lessons",
                  label: (
                    <>
                      Aulas
                      <span className="font-mono-num text-xs text-[var(--p-muted)]">
                        ({course.total_lessons})
                      </span>
                    </>
                  ),
                },
                {
                  key: "materials",
                  label: (
                    <>
                      Materiais
                      <span className="font-mono-num text-xs text-[var(--p-muted)]">
                        ({totalMaterialsCount})
                      </span>
                    </>
                  ),
                },
              ]}
            />

            {overviewTab === "lessons" && (
              <div className="mb-2 flex w-full flex-wrap items-center gap-2 sm:w-auto">
                {filteredModules.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      const allCollapsed = filteredModules.every((m) => !!collapsedModules[m.id]);
                      const next: Record<string, boolean> = { ...collapsedModules };
                      for (const m of filteredModules) {
                        next[m.id] = !allCollapsed;
                      }
                      setCollapsedModules(next);
                    }}
                    className="btn-secondary !min-h-[34px] !px-2.5 text-xs"
                  >
                    {filteredModules.every((m) => !!collapsedModules[m.id])
                      ? "Expandir todos"
                      : "Recolher todos"}
                  </button>
                )}

                <SlidingTabs
                  size="compact"
                  ariaLabel="Layout das aulas"
                  value={overviewLayout}
                  onChange={(v) => changeOverviewLayout(v as "grid" | "list")}
                  items={[
                    {
                      key: "grid",
                      ariaLabel: "Visualização em grade",
                      title: "Grade",
                      label: (
                        <>
                          <LayoutGrid className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Grade</span>
                        </>
                      ),
                    },
                    {
                      key: "list",
                      ariaLabel: "Visualização em lista",
                      title: "Lista",
                      label: (
                        <>
                          <List className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Lista</span>
                        </>
                      ),
                    },
                  ]}
                />

                <div className="relative min-w-[180px] flex-1 sm:w-60 sm:flex-none">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--p-muted)]" />
                  <input
                    type="search"
                    aria-label="Filtrar aulas deste curso"
                    value={lessonFilter}
                    onChange={(e) => setLessonFilter(e.target.value)}
                    placeholder="Filtrar aulas ou #F001..."
                    className="field-input !min-h-[34px] !pl-8 !pr-8 text-xs"
                  />
                  {lessonFilter && (
                    <button
                      type="button"
                      onClick={() => setLessonFilter("")}
                      aria-label="Limpar filtro"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--p-muted)] hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {overviewTab === "materials" ? (
            <CourseMaterialsView
              files={courseMaterials.files}
              links={courseMaterials.links}
              onOpenLesson={handleOpenMaterialLesson}
            />
          ) : filteredModules.length === 0 ? (
            <div className="surface-card py-14 text-center text-xs text-[var(--p-muted)]">
              Nenhuma aula encontrada para &ldquo;{lessonFilter}&rdquo;.
            </div>
          ) : (
            <div className="space-y-6">
              {filteredModules.map((mod) => {
                const isCollapsed = !!collapsedModules[mod.id] && !hasActiveFilter;
                const isOpen = !isCollapsed;
                const useSmoothCssAcc = !isLargeCourse;
                const shouldBuildBody = useSmoothCssAcc || isOpen;
                const limit = overviewLimits[mod.id] ?? defaultOverviewLimit;
                const visibleLessons = shouldBuildBody
                  ? mod.lessons.length > limit
                    ? mod.lessons.slice(0, limit)
                    : mod.lessons
                  : [];
                const remaining = mod.lessons.length - visibleLessons.length;

                const lessonsBody = shouldBuildBody ? (
                  <>
                    {overviewLayout === "list" ? (
                      <div className="surface-card divide-y divide-[var(--p-border)] overflow-hidden">
                        {visibleLessons.map((lesson) => (
                          <OverviewLessonRow
                            key={lesson.id}
                            lesson={lesson}
                            isActive={lesson.id === activeLessonId}
                            onSelect={handleSelectOverviewLesson}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {visibleLessons.map((lesson) => (
                          <OverviewLessonCard
                            key={lesson.id}
                            lesson={lesson}
                            fallbackCover={fallbackCoverUrl}
                            isActive={lesson.id === activeLessonId}
                            onSelect={handleSelectOverviewLesson}
                          />
                        ))}
                      </div>
                    )}

                    {remaining > 0 && (
                      <div className="mt-4 flex flex-col items-center gap-2.5">
                        {openOverviewModulesCount <= 2 && (
                          <LoadMoreSentinel
                            onVisible={() => loadMoreOverviewLessons(mod.id, OVERVIEW_PAGE_SIZE)}
                          />
                        )}
                        <div className="flex flex-wrap items-center justify-center gap-2">
                          <span className="font-mono-num text-xs text-[var(--p-muted)]">
                            Mostrando {visibleLessons.length} de {mod.lessons.length} aulas
                          </span>
                          <button
                            type="button"
                            onClick={() => loadMoreOverviewLessons(mod.id, OVERVIEW_PAGE_SIZE)}
                            className="btn-secondary !min-h-[34px] text-xs"
                          >
                            Carregar mais {Math.min(OVERVIEW_PAGE_SIZE, remaining)}
                          </button>
                          {remaining > OVERVIEW_PAGE_SIZE && (
                            <button
                              type="button"
                              onClick={() => loadMoreOverviewLessons(mod.id, 240)}
                              className="btn-secondary !min-h-[34px] text-xs"
                            >
                              +{Math.min(240, remaining)} aulas
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                ) : null;

                return (
                <section key={mod.id} className={useSmoothCssAcc ? "t-acc" : ""} data-open={isOpen ? "true" : "false"}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setCollapsedModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }))
                    }
                    className="group flex w-full items-center justify-between gap-3 border-b border-[var(--p-border)] pb-2.5 text-left transition hover:border-[var(--p-border-strong)] cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[var(--p-muted)] transition-transform duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:text-white ${
                          isOpen ? "rotate-0" : "-rotate-90"
                        }`}
                      />
                      <h2 className="truncate text-base font-medium text-white group-hover:text-[var(--p-accent)]">
                        {mod.title}
                      </h2>
                    </div>
                    <span className="font-mono-num shrink-0 text-xs text-[var(--p-muted)]">
                      {mod.completed_lessons}/{mod.total_lessons} aulas
                    </span>
                  </button>

                  {useSmoothCssAcc ? (
                    <div className="t-acc-panel">
                      <div className="t-acc-panel-inner pt-4">{lessonsBody}</div>
                    </div>
                  ) : (
                    isOpen && <div className="content-reveal pt-4">{lessonsBody}</div>
                  )}
                </section>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* PLAYER MODE: Standard (video + right sidebar) OR Theater (full-width video on top, tabs + playlist below) */
        <div className="space-y-6">
          {theaterMode && activeLesson && (
            activeLesson.youtube_video_id ? (
              <YouTubePlayer
                courseId={course.id}
                courseTitle={course.title}
                lesson={activeLesson}
                autoStart={autoStartVideo}
                initialTimeSeconds={initialTimeSeconds}
                theaterMode={theaterMode}
                onToggleTheater={toggleTheaterMode}
                hasPrev={hasPrev}
                hasNext={hasNext}
                onProgressUpdated={handleProgressUpdated}
                onPrevLesson={() => {
                  if (hasPrev) openLessonInPlayer(flatLessons[activeIndex - 1].id, true);
                }}
                onNextLesson={() => {
                  if (hasNext) openLessonInPlayer(flatLessons[activeIndex + 1].id, true);
                }}
                onTimeRefReady={(getTime, seekTo) => {
                  getTimeRef.current = getTime;
                  seekToRef.current = seekTo;
                }}
                onNoteCreated={() => setNotesVersion((v) => v + 1)}
                onFlashcardCreated={() => setFlashcardsVersion((v) => v + 1)}
                markers={lessonMarkers}
              />
            ) : (
              <VideoPlayer
                courseId={course.id}
                courseTitle={course.title}
                lesson={activeLesson}
                autoStart={autoStartVideo}
                initialTimeSeconds={initialTimeSeconds}
                theaterMode={theaterMode}
                onToggleTheater={toggleTheaterMode}
                hasPrev={hasPrev}
                hasNext={hasNext}
                onProgressUpdated={handleProgressUpdated}
                onPrevLesson={() => {
                  if (hasPrev) openLessonInPlayer(flatLessons[activeIndex - 1].id, true);
                }}
                onNextLesson={() => {
                  if (hasNext) openLessonInPlayer(flatLessons[activeIndex + 1].id, true);
                }}
                onTimeRefReady={(getTime, seekTo) => {
                  getTimeRef.current = getTime;
                  seekToRef.current = seekTo;
                }}
                onThumbnailCaptured={handleThumbnailCaptured}
                onNoteCreated={() => setNotesVersion((v) => v + 1)}
                onFlashcardCreated={() => setFlashcardsVersion((v) => v + 1)}
                downloadsEnabled={downloadsEnabled}
                markers={lessonMarkers}
              />
            )
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
            <div className="min-w-0 space-y-6">
              {activeLesson ? (
                <>
                  {!theaterMode && (
                    activeLesson.youtube_video_id ? (
                      <YouTubePlayer
                        courseId={course.id}
                        courseTitle={course.title}
                        lesson={activeLesson}
                        autoStart={autoStartVideo}
                        initialTimeSeconds={initialTimeSeconds}
                        theaterMode={theaterMode}
                        onToggleTheater={toggleTheaterMode}
                        hasPrev={hasPrev}
                        hasNext={hasNext}
                        onProgressUpdated={handleProgressUpdated}
                        onPrevLesson={() => {
                          if (hasPrev) openLessonInPlayer(flatLessons[activeIndex - 1].id, true);
                        }}
                        onNextLesson={() => {
                          if (hasNext) openLessonInPlayer(flatLessons[activeIndex + 1].id, true);
                        }}
                        onTimeRefReady={(getTime, seekTo) => {
                          getTimeRef.current = getTime;
                          seekToRef.current = seekTo;
                        }}
                        onNoteCreated={() => setNotesVersion((v) => v + 1)}
                        onFlashcardCreated={() => setFlashcardsVersion((v) => v + 1)}
                        markers={lessonMarkers}
                      />
                    ) : (
                      <VideoPlayer
                        courseId={course.id}
                        courseTitle={course.title}
                        lesson={activeLesson}
                        autoStart={autoStartVideo}
                        initialTimeSeconds={initialTimeSeconds}
                        theaterMode={theaterMode}
                        onToggleTheater={toggleTheaterMode}
                        hasPrev={hasPrev}
                        hasNext={hasNext}
                        onProgressUpdated={handleProgressUpdated}
                        onPrevLesson={() => {
                          if (hasPrev) openLessonInPlayer(flatLessons[activeIndex - 1].id, true);
                        }}
                        onNextLesson={() => {
                          if (hasNext) openLessonInPlayer(flatLessons[activeIndex + 1].id, true);
                        }}
                        onTimeRefReady={(getTime, seekTo) => {
                          getTimeRef.current = getTime;
                          seekToRef.current = seekTo;
                        }}
                        onThumbnailCaptured={handleThumbnailCaptured}
                        onNoteCreated={() => setNotesVersion((v) => v + 1)}
                        onFlashcardCreated={() => setFlashcardsVersion((v) => v + 1)}
                        downloadsEnabled={downloadsEnabled}
                        markers={lessonMarkers}
                      />
                    )
                  )}

                <div className="flex flex-wrap items-center gap-2.5">
                  {activeLesson.lesson_code && (
                    <span className="font-mono-num rounded-[6px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--p-accent)]">
                      {activeLesson.lesson_code}
                    </span>
                  )}
                  <h2 className="text-xl font-medium text-white">{activeLesson.title}</h2>
                </div>

                {/* 3 Clean Content Tabs Below Video */}
                <div className="surface-card overflow-hidden">
                  <SlidingTabs
                    variant="underline"
                    ariaLabel="Conteúdo da aula"
                    value={playerTab}
                    onChange={(v) =>
                      setPlayerTab(v as "description" | "materials" | "notes" | "flashcards")
                    }
                    className="border-b border-[var(--p-border)]"
                    items={[
                      { key: "description", label: "Descrição" },
                      { key: "materials", label: `Materiais (${totalMaterialsCount})` },
                      { key: "notes", label: "Anotações" },
                      { key: "flashcards", label: "Flashcards" },
                    ]}
                  />

                  <div className="p-4 sm:p-5">
                    {playerTab === "description" ? (
                      activeLesson.description_caption ? (
                        <RichDescription
                          text={activeLesson.description_caption}
                          onSeek={(sec) => {
                            seekToRef.current(sec);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        />
                      ) : (
                        <p className="text-xs text-[var(--p-muted)]">
                          Sem descrição adicional nesta aula.
                        </p>
                      )
                    ) : playerTab === "materials" ? (
                      <CourseMaterialsView
                        files={courseMaterials.files}
                        links={courseMaterials.links}
                        onOpenLesson={handleOpenMaterialLesson}
                      />
                    ) : playerTab === "notes" ? (
                      <NotesPanel
                        courseId={course.id}
                        lessonId={activeLesson.id}
                        getCurrentTime={() => getTimeRef.current()}
                        onSeek={(sec) => seekToRef.current(sec)}
                        refreshKey={notesVersion}
                        onFlashcardCreated={() => setFlashcardsVersion((v) => v + 1)}
                      />
                    ) : (
                      <FlashcardsPanel
                        courseId={course.id}
                        lessonId={activeLesson.id}
                        getCurrentTime={() => getTimeRef.current()}
                        onSeek={(sec) => seekToRef.current(sec)}
                        refreshKey={flashcardsVersion}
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

          {/* Playlist Sidebar (beside video in standard mode, below video beside tabs in theater mode) */}
          <aside className="surface-card flex max-h-[60dvh] flex-col overflow-hidden lg:sticky lg:top-20 lg:max-h-[calc(100dvh-110px)]">
            <div className="space-y-3 border-b border-[var(--p-border)] p-4">
              <div>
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

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--p-muted)]" />
                <input
                  type="search"
                  aria-label="Filtrar aulas na lista"
                  value={lessonFilter}
                  onChange={(e) => setLessonFilter(e.target.value)}
                  placeholder="Filtrar aula ou #F001..."
                  className="field-input !min-h-[32px] !pl-8 !pr-7 text-xs"
                />
                {lessonFilter && (
                  <button
                    type="button"
                    onClick={() => setLessonFilter("")}
                    aria-label="Limpar filtro"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--p-muted)] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 divide-y divide-[var(--p-border)] overflow-y-auto">
              {filteredModules.map((mod) => {
                const collapsed = !!collapsedModules[mod.id] && !hasActiveFilter;
                const isOpen = !collapsed;
                const useSmoothCssAcc = !isLargeCourse;
                const shouldBuildSidebar = useSmoothCssAcc || isOpen;

                const win = hasActiveFilter
                  ? {
                      start: 0,
                      end: Math.min(
                        mod.lessons.length,
                        sidebarFilterLimits[mod.id] ?? SIDEBAR_WINDOW_SIZE
                      ),
                    }
                  : sidebarWindows[mod.id] ?? {
                      start: 0,
                      end: Math.min(mod.lessons.length, SIDEBAR_WINDOW_SIZE),
                    };
                const safeStart = Math.max(0, Math.min(win.start, mod.lessons.length));
                const safeEnd = Math.max(safeStart, Math.min(win.end, mod.lessons.length));
                const visibleSidebarLessons = shouldBuildSidebar
                  ? mod.lessons.slice(safeStart, safeEnd)
                  : [];
                const hiddenBefore = safeStart;
                const hiddenAfter = mod.lessons.length - safeEnd;

                const sidebarBody = shouldBuildSidebar ? (
                  <div className="divide-y divide-white/[0.05]">
                    {hiddenBefore > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSidebarWindows((prev) => ({
                            ...prev,
                            [mod.id]: {
                              start: Math.max(0, safeStart - SIDEBAR_WINDOW_SIZE),
                              end: safeEnd,
                            },
                          }))
                        }
                        className="font-mono-num w-full bg-white/[0.02] px-4 py-2.5 text-center text-[11px] text-[var(--p-accent)] transition hover:bg-white/[0.05] cursor-pointer"
                      >
                        Mostrar {Math.min(SIDEBAR_WINDOW_SIZE, hiddenBefore)} aulas anteriores ({hiddenBefore} acima)
                      </button>
                    )}

                    {visibleSidebarLessons.map((lesson) => {
                      const isActive = lesson.id === activeLessonId;
                      return (
                        <SidebarLessonRow
                          key={lesson.id}
                          lesson={lesson}
                          isActive={isActive}
                          itemRef={isActive ? activeLessonItemRef : null}
                          onSelect={handleSelectSidebarLesson}
                        />
                      );
                    })}

                    {hiddenAfter > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (hasActiveFilter) {
                            setSidebarFilterLimits((prev) => ({
                              ...prev,
                              [mod.id]: (prev[mod.id] ?? SIDEBAR_WINDOW_SIZE) + SIDEBAR_WINDOW_SIZE,
                            }));
                          } else {
                            setSidebarWindows((prev) => ({
                              ...prev,
                              [mod.id]: {
                                start: safeStart,
                                end: Math.min(mod.lessons.length, safeEnd + SIDEBAR_WINDOW_SIZE),
                              },
                            }));
                          }
                        }}
                        className="font-mono-num w-full bg-white/[0.02] px-4 py-2.5 text-center text-[11px] text-[var(--p-accent)] transition hover:bg-white/[0.05] cursor-pointer"
                      >
                        Carregar mais {Math.min(SIDEBAR_WINDOW_SIZE, hiddenAfter)} aulas ({hiddenAfter} restantes)
                      </button>
                    )}
                  </div>
                ) : null;

                return (
                  <div key={mod.id} className={useSmoothCssAcc ? "t-acc" : ""} data-open={isOpen ? "true" : "false"}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setCollapsedModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }))
                      }
                      className="t-acc-head flex w-full items-center justify-between bg-white/[0.02] px-4 py-3.5 text-left transition hover:bg-white/[0.05] cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="truncate text-xs font-semibold text-white">{mod.title}</p>
                        <p className="font-mono-num mt-0.5 text-[11px] text-[var(--p-muted)]">
                          {mod.completed_lessons}/{mod.total_lessons} aulas
                        </p>
                      </div>
                      <span
                        className={`shrink-0 text-[var(--p-muted)] transition-transform duration-200 ${
                          isOpen ? "rotate-0" : "-rotate-90"
                        }`}
                        aria-hidden="true"
                      >
                        <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 6.5L8 10.5L12 6.5" />
                        </svg>
                      </span>
                    </button>

                    {useSmoothCssAcc ? (
                      <div className="t-acc-panel">
                        <div className="t-acc-panel-inner">{sidebarBody}</div>
                      </div>
                    ) : (
                      isOpen && sidebarBody
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmResetOpen}
        tone="warning"
        busy={resettingProgress}
        title="Zerar progresso neste curso?"
        description="Todas as aulas voltarão para não concluídas e o tempo assistido será reiniciado. Suas anotações e flashcards serão mantidos."
        confirmLabel={resettingProgress ? "Zerando..." : "Zerar progresso"}
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={handleConfirmResetProgress}
      />
    </div>
  );
}
