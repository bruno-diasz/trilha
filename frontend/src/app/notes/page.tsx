"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Clock,
  Download,
  FileText,
  Layers,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch, CourseDetail, CourseSummary } from "@/lib/api";
import { AnimatedModal } from "@/components/AnimatedModal";
import { useAuth } from "@/components/AuthProvider";
import { MarkdownText, toggleMarkdownTaskLine } from "@/components/MarkdownText";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { formatDuration } from "@/lib/format";
import { getViewCache, setViewCache } from "@/lib/viewCache";

interface GlobalNoteItem {
  id: string;
  course_id: string;
  course_title: string;
  lesson_id: string;
  lesson_code?: string | null;
  lesson_title: string;
  timestamp_seconds: number;
  content: string;
  created_at: string;
}

interface NotesCache {
  notes: GlobalNoteItem[];
  courses: CourseSummary[];
}

export default function NotesPage() {
  const { user, loading } = useAuth();
  const cached = getViewCache<NotesCache>(user?.id, "notes");
  const [hadInitialCache] = useState<boolean>(() => Boolean(cached));

  const [notes, setNotes] = useState<GlobalNoteItem[]>(() => cached?.notes ?? []);
  const [courses, setCourses] = useState<CourseSummary[]>(() => cached?.courses ?? []);
  const [courseFilter, setCourseFilter] = useState<string>("");
  const [query, setQuery] = useState("");
  const [fetching, setFetching] = useState(!cached);
  const [filtering, setFiltering] = useState(false);
  const hasLoadedOnceRef = useRef(Boolean(cached));
  const requestSeqRef = useRef(0);
  const prevQueryRef = useRef("");
  const showSkeleton = useDelayedLoading(fetching, 160);
  const [convertingNote, setConvertingNote] = useState<GlobalNoteItem | null>(null);
  const [cardFront, setCardFront] = useState("");
  const [cardBack, setCardBack] = useState("");
  const [creatingCard, setCreatingCard] = useState(false);
  const [cardToast, setCardToast] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editNoteContent, setEditNoteContent] = useState("");
  const [savingNoteEdit, setSavingNoteEdit] = useState(false);

  // Create note modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newNoteCourseId, setNewNoteCourseId] = useState("");
  const [newNoteLessonId, setNewNoteLessonId] = useState("");
  const [newNoteContent, setNewNoteContent] = useState("");
  const [creatingNote, setCreatingNote] = useState(false);
  const [selectedCourseDetail, setSelectedCourseDetail] = useState<CourseDetail | null>(null);
  const [loadingCourseLessons, setLoadingCourseLessons] = useState(false);
  const [createNoteError, setCreateNoteError] = useState<string | null>(null);
  const courseDetailCacheRef = useRef<Record<string, CourseDetail>>({});
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setCardToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setCardToast(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const openCreateNoteModal = useCallback(() => {
    if (courses.length === 0) return;
    const preferredCourseId =
      courseFilter && courses.some((c) => c.id === courseFilter)
        ? courseFilter
        : newNoteCourseId && courses.some((c) => c.id === newNoteCourseId)
          ? newNoteCourseId
          : courses[0].id;
    setNewNoteCourseId(preferredCourseId);
    setNewNoteContent("");
    setCreateNoteError(null);
    setShowCreateModal(true);
  }, [courses, courseFilter, newNoteCourseId]);

  const loadNotes = useCallback(async (cId: string, q: string, silent = false) => {
    const seq = ++requestSeqRef.current;
    if (hasLoadedOnceRef.current && !silent) {
      setFiltering(true);
    }
    const params = new URLSearchParams();
    if (cId) params.set("course_id", cId);
    if (q.trim()) params.set("q", q.trim());
    try {
      const data = await apiFetch<GlobalNoteItem[]>(`/api/lessons/notes/all?${params.toString()}`);
      if (seq !== requestSeqRef.current) return;
      setNotes(data);
      if (!cId && !q.trim() && user?.id) {
        const prev = getViewCache<NotesCache>(user.id, "notes");
        setViewCache<NotesCache>(user.id, "notes", {
          notes: data,
          courses: prev?.courses ?? [],
        });
      }
    } finally {
      if (seq === requestSeqRef.current) {
        hasLoadedOnceRef.current = true;
        setFetching(false);
        setFiltering(false);
      }
    }
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    apiFetch<CourseSummary[]>("/api/courses")
      .then((list) => {
        setCourses(list);
        const prev = getViewCache<NotesCache>(user.id, "notes");
        setViewCache<NotesCache>(user.id, "notes", {
          notes: prev?.notes ?? [],
          courses: list,
        });
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const queryChanged = query !== prevQueryRef.current;
    prevQueryRef.current = query;

    // Only debounce while actively typing a search query; initial load & course filter run immediately
    if (queryChanged && query.trim().length > 0) {
      const timer = setTimeout(() => {
        loadNotes(courseFilter, query);
      }, 200);
      return () => clearTimeout(timer);
    }

    const isDefaultSilentRefresh = !courseFilter && !query.trim() && hasLoadedOnceRef.current;
    loadNotes(courseFilter, query, isDefaultSilentRefresh);
  }, [user, courseFilter, query, loadNotes]);

  useEffect(() => {
    if (!showCreateModal || !newNoteCourseId) return;

    const applyDetail = (detail: CourseDetail) => {
      setSelectedCourseDetail(detail);
      const visibleLessons = detail.modules.flatMap((m) => m.lessons);
      if (visibleLessons.length === 0) {
        setNewNoteLessonId("");
        return;
      }
      const lastExists = detail.last_lesson_id
        ? visibleLessons.some((l) => l.id === detail.last_lesson_id)
        : false;
      setNewNoteLessonId(
        lastExists && detail.last_lesson_id ? detail.last_lesson_id : visibleLessons[0].id
      );
    };

    const cachedDetail = courseDetailCacheRef.current[newNoteCourseId];
    if (cachedDetail) {
      setLoadingCourseLessons(false);
      setCreateNoteError(null);
      applyDetail(cachedDetail);
      return;
    }

    let cancelled = false;
    setLoadingCourseLessons(true);
    setSelectedCourseDetail(null);
    setNewNoteLessonId("");
    setCreateNoteError(null);

    apiFetch<CourseDetail>(`/api/courses/${newNoteCourseId}`)
      .then((detail) => {
        if (cancelled) return;
        courseDetailCacheRef.current[newNoteCourseId] = detail;
        applyDetail(detail);
      })
      .catch(() => {
        if (cancelled) return;
        setCreateNoteError("Não foi possível carregar as aulas deste curso.");
      })
      .finally(() => {
        if (!cancelled) setLoadingCourseLessons(false);
      });

    return () => {
      cancelled = true;
    };
  }, [showCreateModal, newNoteCourseId]);

  // Keyboard shortcut: N = open "Nova anotação"
  useEffect(() => {
    if (showCreateModal || convertingNote || editingNoteId !== null) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && e.key.toLowerCase() === "n") {
        if (courses.length > 0) {
          e.preventDefault();
          openCreateNoteModal();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCreateModal, convertingNote, editingNoteId, courses.length, openCreateNoteModal]);

  async function handleCreateNote(e?: React.FormEvent) {
    e?.preventDefault();
    if (!newNoteLessonId || !newNoteContent.trim() || creatingNote) return;
    setCreatingNote(true);
    setCreateNoteError(null);
    try {
      await apiFetch(`/api/lessons/${newNoteLessonId}/notes`, {
        method: "POST",
        body: JSON.stringify({
          timestamp_seconds: 0,
          content: newNoteContent.trim(),
        }),
      });
      setShowCreateModal(false);
      await loadNotes(courseFilter, query, true);
      showToast(
        courseFilter && courseFilter !== newNoteCourseId
          ? "Anotação criada! Limpe o filtro de curso para visualizá-la."
          : "Anotação criada!"
      );
    } catch (err) {
      setCreateNoteError(err instanceof Error ? err.message : "Erro ao criar anotação.");
    } finally {
      setCreatingNote(false);
    }
  }

  async function handleToggleTask(note: GlobalNoteItem, lineIndex: number) {
    const nextContent = toggleMarkdownTaskLine(note.content, lineIndex);
    if (nextContent === note.content) return;
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, content: nextContent } : n)));
    await apiFetch(`/api/lessons/notes/${note.id}`, {
      method: "PATCH",
      body: JSON.stringify({ content: nextContent }),
    }).catch(() => {});
  }

  async function handleConvertToFlashcard(e: React.FormEvent) {
    e.preventDefault();
    if (!convertingNote || !cardFront.trim() || !cardBack.trim()) return;
    setCreatingCard(true);
    try {
      await apiFetch("/api/flashcards", {
        method: "POST",
        body: JSON.stringify({
          course_id: convertingNote.course_id,
          lesson_id: convertingNote.lesson_id,
          timestamp_seconds: convertingNote.timestamp_seconds,
          front: cardFront.trim(),
          back: cardBack.trim(),
        }),
      });
      setConvertingNote(null);
      setCardFront("");
      setCardBack("");
      window.dispatchEvent(new Event("trilha-flashcards-changed"));
      showToast("Flashcard criado! Já aparece na aba Revisão.");
    } finally {
      setCreatingCard(false);
    }
  }

  async function handleSaveNoteEdit(noteId: string) {
    if (!editNoteContent.trim() || savingNoteEdit) return;
    setSavingNoteEdit(true);
    try {
      await apiFetch(`/api/lessons/notes/${noteId}`, {
        method: "PATCH",
        body: JSON.stringify({ content: editNoteContent.trim() }),
      });
      setNotes((prev) =>
        prev.map((n) => (n.id === noteId ? { ...n, content: editNoteContent.trim() } : n))
      );
      setEditingNoteId(null);
    } finally {
      setSavingNoteEdit(false);
    }
  }

  async function handleDelete(noteId: string) {
    await apiFetch(`/api/lessons/notes/${noteId}`, { method: "DELETE" });
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
  }

  function handleExportMarkdown() {
    if (notes.length === 0) return;
    const byCourse = new Map<string, Map<string, GlobalNoteItem[]>>();
    for (const note of notes) {
      if (!byCourse.has(note.course_title)) byCourse.set(note.course_title, new Map());
      const lessonKey = `${note.lesson_code ? `${note.lesson_code} · ` : ""}${note.lesson_title}`;
      const lessonsMap = byCourse.get(note.course_title)!;
      if (!lessonsMap.has(lessonKey)) lessonsMap.set(lessonKey, []);
      lessonsMap.get(lessonKey)!.push(note);
    }

    const lines: string[] = ["# Anotações — Trilha", ""];
    for (const [courseTitle, lessonsMap] of byCourse.entries()) {
      lines.push(`## ${courseTitle}`, "");
      for (const [lessonTitle, items] of lessonsMap.entries()) {
        lines.push(`### ${lessonTitle}`, "");
        const sorted = [...items].sort((a, b) => a.timestamp_seconds - b.timestamp_seconds);
        for (const item of sorted) {
          lines.push(`- **[${formatDuration(item.timestamp_seconds)}]** ${item.content}`);
        }
        lines.push("");
      }
    }

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = courseFilter ? "anotacoes-curso.md" : "trilha-anotacoes.md";
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading || !user) return null;

  const nonEmptyModules = (selectedCourseDetail?.modules ?? []).filter(
    (m) => m.lessons.length > 0
  );
  const hasMultipleModules = nonEmptyModules.length > 1;

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-6 px-4 py-6 sm:space-y-8 sm:px-8 sm:py-10">
      <section className="flex flex-col gap-5 border-b border-[var(--p-border)] pb-6 sm:pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="shrink-0 space-y-1.5">
          <p className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
            {fetching ? "\u00A0" : `${notes.length} ${notes.length === 1 ? "anotação" : "anotações"}`}
          </p>
          <h1 className="text-3xl tracking-[-0.04em] text-white sm:text-4xl">
            Minhas anotações
          </h1>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center lg:flex-nowrap">
          <select
            aria-label="Filtrar por curso"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="field-input w-full shrink-0 sm:w-52"
          >
            <option value="">Todos os cursos</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-60 lg:w-64">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--p-muted)]" />
            <input
              type="search"
              aria-label="Buscar nas anotações"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar nas anotações..."
              className="field-input !pl-10 !pr-9"
            />
            {query && (
              <button
                onClick={() => setQuery("")}
                aria-label="Limpar busca"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--p-muted)] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5 sm:contents">
            <button
              type="button"
              onClick={handleExportMarkdown}
              disabled={notes.length === 0}
              className="btn-secondary flex-1 shrink-0 sm:flex-none"
            >
              <Download className="h-4 w-4" />
              Exportar .md
            </button>

            <button
              type="button"
              onClick={openCreateNoteModal}
              disabled={courses.length === 0}
              title="Criar nova anotação (N)"
              className="btn-primary flex-1 shrink-0 sm:flex-none"
            >
              <Plus className="h-4 w-4" />
              Nova anotação
              <kbd className="font-mono-num hidden rounded border border-black/20 bg-black/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-black/75 sm:inline-block">
                N
              </kbd>
            </button>
          </div>
        </div>
      </section>

      {cardToast && (
        <p className="rounded-[8px] border border-[var(--p-accent)]/35 bg-[var(--p-accent)]/10 px-4 py-2.5 text-xs text-[var(--p-accent)]">
          {cardToast}
        </p>
      )}

      {fetching ? (
        showSkeleton ? (
          <div className="content-reveal space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="surface-card h-28 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="min-h-[240px]" aria-hidden="true" />
        )
      ) : notes.length === 0 ? (
        <div
          className={`${hadInitialCache ? "" : "content-reveal "}surface-card flex flex-col items-center justify-center px-6 py-20 text-center`}
        >
          <span className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)]">
            <FileText className="h-4 w-4" />
          </span>
          <h2 className="text-base font-medium text-white">Nenhuma anotação encontrada</h2>
          <p className="mt-1.5 max-w-md text-sm text-[var(--p-muted)]">
            Crie uma anotação rápida por aqui (atalho{" "}
            <span className="font-mono-num text-white/85">N</span>) ou enquanto assiste às aulas
            para salvar pontos importantes com o minuto exato do vídeo.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            {courses.length > 0 && (
              <button
                type="button"
                onClick={openCreateNoteModal}
                className="btn-primary"
              >
                <Plus className="h-4 w-4" />
                Nova anotação
              </button>
            )}
            <Link href="/" className={courses.length > 0 ? "btn-secondary" : "btn-primary"}>
              Voltar ao catálogo
            </Link>
          </div>
        </div>
      ) : (
        <div
          className={`${hadInitialCache ? "" : "content-reveal "}space-y-3 transition-opacity duration-150 ${
            filtering ? "opacity-60" : "opacity-100"
          }`}
        >
          {notes.map((note) => {
            const jumpHref = `/courses/${note.course_id}?lesson=${note.lesson_id}&t=${note.timestamp_seconds}&play=1`;
            return (
              <article key={note.id} className="surface-card group p-4 transition hover:border-[var(--p-border-strong)] sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--p-border)] pb-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                    <Link
                      href={`/courses/${note.course_id}`}
                      className="font-medium text-[var(--p-accent)] hover:underline"
                    >
                      {note.course_title}
                    </Link>
                    <span className="text-[var(--p-muted)]">/</span>
                    <Link
                      href={jumpHref}
                      className="truncate text-white/85 hover:text-white"
                    >
                      {note.lesson_code ? `${note.lesson_code} · ` : ""}
                      {note.lesson_title}
                    </Link>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link
                      href={jumpHref}
                      title="Abrir vídeo exatamente neste momento"
                      className="font-mono-num inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-2.5 py-1 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/20"
                    >
                      <Clock className="h-3 w-3" />
                      {formatDuration(note.timestamp_seconds)}
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(note.id);
                        setEditNoteContent(note.content);
                      }}
                      aria-label="Editar anotação"
                      title="Editar anotação"
                      className="flex h-9 w-9 items-center justify-center rounded-[6px] text-[var(--p-muted)] opacity-80 transition hover:text-white hover:opacity-100 sm:h-auto sm:w-auto sm:p-1.5 sm:opacity-60 cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setConvertingNote(note);
                        setCardFront("");
                        setCardBack(note.content);
                      }}
                      aria-label="Transformar em flashcard"
                      title="Transformar em flashcard"
                      className="flex h-9 w-9 items-center justify-center rounded-[6px] text-[var(--p-muted)] opacity-80 transition hover:text-[var(--p-accent)] hover:opacity-100 sm:h-auto sm:w-auto sm:p-1.5 sm:opacity-60 cursor-pointer"
                    >
                      <Layers className="h-4 w-4" />
                    </button>

                    <button
                      onClick={() => handleDelete(note.id)}
                      aria-label="Excluir anotação"
                      className="flex h-9 w-9 items-center justify-center rounded-[6px] text-[var(--p-muted)] opacity-80 transition hover:text-red-400 hover:opacity-100 sm:h-auto sm:w-auto sm:p-1.5 sm:opacity-60 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {editingNoteId === note.id ? (
                  <div className="mt-3.5 space-y-2.5">
                    <textarea
                      rows={4}
                      autoFocus
                      value={editNoteContent}
                      onChange={(e) => setEditNoteContent(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && editNoteContent.trim()) {
                          e.preventDefault();
                          handleSaveNoteEdit(note.id);
                        } else if (e.key === "Escape") {
                          setEditingNoteId(null);
                        }
                      }}
                      className="field-input !min-h-[96px] py-2.5 text-sm"
                    />
                    {editNoteContent.trim().length > 0 && (
                      <div className="rounded-[8px] border border-dashed border-[var(--p-border)] bg-white/[0.02] px-3.5 py-2.5">
                        <p className="font-mono-num mb-1 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                          Pré-visualização
                        </p>
                        <MarkdownText content={editNoteContent} />
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-num text-[10px] text-[var(--p-muted)]">
                        Ctrl+Enter salva · Esc cancela
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingNoteId(null)}
                          className="btn-secondary !min-h-[32px] !px-2.5 text-xs"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveNoteEdit(note.id)}
                          disabled={savingNoteEdit || !editNoteContent.trim()}
                          className="btn-primary !min-h-[32px] !px-3 text-xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {savingNoteEdit ? "Salvando..." : "Salvar"}
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <MarkdownText
                    content={note.content}
                    onToggleTask={(lineIdx) => handleToggleTask(note, lineIdx)}
                    className="mt-3.5"
                  />
                )}
              </article>
            );
          })}
        </div>
      )}

      <AnimatedModal
        open={showCreateModal}
        canClose={!creatingNote}
        onClose={() => setShowCreateModal(false)}
        ariaLabel="Nova anotação"
      >
        <form
          onSubmit={handleCreateNote}
          className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--p-accent)]" />
              <h2 className="text-base font-medium text-white">Nova anotação</h2>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateModal(false)}
              disabled={creatingNote}
              aria-label="Fechar"
              className="text-[var(--p-muted)] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-white/80">Curso</label>
              <select
                required
                value={newNoteCourseId}
                onChange={(e) => setNewNoteCourseId(e.target.value)}
                className="field-input"
              >
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 flex items-center justify-between text-xs font-medium text-white/80">
                <span>Aula</span>
                {loadingCourseLessons && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-normal text-[var(--p-muted)]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Carregando...
                  </span>
                )}
              </label>
              <select
                required
                value={newNoteLessonId}
                onChange={(e) => setNewNoteLessonId(e.target.value)}
                disabled={loadingCourseLessons || nonEmptyModules.length === 0}
                className="field-input disabled:opacity-60"
              >
                {loadingCourseLessons ? (
                  <option value="">Carregando aulas...</option>
                ) : nonEmptyModules.length === 0 ? (
                  <option value="">Nenhuma aula disponível neste curso</option>
                ) : hasMultipleModules ? (
                  nonEmptyModules.map((mod) => (
                    <optgroup key={mod.id} label={mod.title}>
                      {mod.lessons.map((lesson) => (
                        <option key={lesson.id} value={lesson.id}>
                          {lesson.lesson_code ? `${lesson.lesson_code} · ` : ""}
                          {lesson.title}
                        </option>
                      ))}
                    </optgroup>
                  ))
                ) : (
                  nonEmptyModules[0].lessons.map((lesson) => (
                    <option key={lesson.id} value={lesson.id}>
                      {lesson.lesson_code ? `${lesson.lesson_code} · ` : ""}
                      {lesson.title}
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-white/80">Anotação</label>
              <textarea
                rows={4}
                required
                autoFocus
                maxLength={5000}
                value={newNoteContent}
                onChange={(e) => setNewNoteContent(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    (e.ctrlKey || e.metaKey) &&
                    e.key === "Enter" &&
                    newNoteLessonId &&
                    newNoteContent.trim()
                  ) {
                    e.preventDefault();
                    handleCreateNote();
                  }
                }}
                placeholder="Escreva sua anotação (suporta Markdown, listas e - [ ] tarefas)..."
                className="field-input !min-h-[96px] py-2 text-sm"
              />
            </div>

            {newNoteContent.trim().length > 0 && (
              <div className="max-h-32 overflow-y-auto rounded-[8px] border border-dashed border-[var(--p-border)] bg-white/[0.02] px-3 py-2 text-xs">
                <p className="font-mono-num mb-1 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                  Pré-visualização
                </p>
                <MarkdownText content={newNoteContent} />
              </div>
            )}

            {createNoteError && (
              <p className="rounded-[8px] border border-red-400/30 bg-red-400/10 px-3 py-2 text-xs text-red-300">
                {createNoteError}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-[var(--p-border)] pt-4">
            <span className="font-mono-num text-[10px] text-[var(--p-muted)]">
              Ctrl+Enter para salvar
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                disabled={creatingNote}
                className="btn-secondary !min-h-[36px] text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creatingNote || loadingCourseLessons || !newNoteLessonId || !newNoteContent.trim()}
                className="btn-primary !min-h-[36px] text-xs"
              >
                <Check className="h-3.5 w-3.5" />
                {creatingNote ? "Salvando..." : "Criar anotação"}
              </button>
            </div>
          </div>
        </form>
      </AnimatedModal>

      <AnimatedModal
        open={Boolean(convertingNote)}
        canClose={!creatingCard}
        onClose={() => setConvertingNote(null)}
        ariaLabel="Transformar anotação em flashcard"
      >
        <form
          onSubmit={handleConvertToFlashcard}
          className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
        >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[var(--p-accent)]" />
                <h2 className="text-base font-medium text-white">Criar flashcard</h2>
              </div>
              <button
                type="button"
                onClick={() => setConvertingNote(null)}
                className="text-[var(--p-muted)] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">
                  Frente (pergunta)
                </label>
                <textarea
                  rows={2}
                  required
                  autoFocus
                  value={cardFront}
                  onChange={(e) => setCardFront(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && cardFront.trim() && cardBack.trim()) {
                      e.preventDefault();
                      handleConvertToFlashcard(e as unknown as React.FormEvent);
                    }
                  }}
                  placeholder="Qual pergunta esse trecho responde?"
                  className="field-input !min-h-[64px] py-2 text-xs"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">
                  Verso (resposta)
                </label>
                <textarea
                  rows={3}
                  required
                  value={cardBack}
                  onChange={(e) => setCardBack(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && cardFront.trim() && cardBack.trim()) {
                      e.preventDefault();
                      handleConvertToFlashcard(e as unknown as React.FormEvent);
                    }
                  }}
                  className="field-input !min-h-[80px] py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--p-border)] pt-4">
              <button
                type="button"
                onClick={() => setConvertingNote(null)}
                className="btn-secondary !min-h-[34px] text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creatingCard || !cardFront.trim() || !cardBack.trim()}
                className="btn-primary !min-h-[34px] text-xs"
              >
                <Check className="h-3.5 w-3.5" />
                {creatingCard ? "Criando..." : "Criar flashcard"}
              </button>
            </div>
          </form>
      </AnimatedModal>
    </div>
  );
}
