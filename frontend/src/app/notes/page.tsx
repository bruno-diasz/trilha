"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Clock, Download, FileText, Search, Trash2, X } from "lucide-react";
import { apiFetch, CourseSummary } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { MarkdownText, toggleMarkdownTaskLine } from "@/components/MarkdownText";
import { formatDuration } from "@/lib/format";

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

export default function NotesPage() {
  const { user, loading } = useAuth();
  const [notes, setNotes] = useState<GlobalNoteItem[]>([]);
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [courseFilter, setCourseFilter] = useState<string>("");
  const [query, setQuery] = useState("");
  const [fetching, setFetching] = useState(true);

  const loadNotes = useCallback(async (cId: string, q: string) => {
    setFetching(true);
    const params = new URLSearchParams();
    if (cId) params.set("course_id", cId);
    if (q.trim()) params.set("q", q.trim());
    try {
      const data = await apiFetch<GlobalNoteItem[]>(`/api/lessons/notes/all?${params.toString()}`);
      setNotes(data);
    } finally {
      setFetching(false);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch<CourseSummary[]>("/api/courses").then(setCourses).catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const timer = setTimeout(() => {
      loadNotes(courseFilter, query);
    }, 200);
    return () => clearTimeout(timer);
  }, [user, courseFilter, query, loadNotes]);

  async function handleToggleTask(note: GlobalNoteItem, lineIndex: number) {
    const nextContent = toggleMarkdownTaskLine(note.content, lineIndex);
    if (nextContent === note.content) return;
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, content: nextContent } : n)));
    await apiFetch(`/api/lessons/notes/${note.id}`, {
      method: "PATCH",
      body: JSON.stringify({ content: nextContent }),
    }).catch(() => {});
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

  return (
    <div className="mx-auto max-w-[1360px] space-y-8 px-5 py-10 sm:px-8">
      <section
        data-enter
        className="flex flex-col gap-5 border-b border-[var(--p-border)] pb-8 lg:flex-row lg:items-end lg:justify-between"
      >
        <div className="space-y-1.5">
          <p className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
            {notes.length} {notes.length === 1 ? "anotação" : "anotações"}
          </p>
          <h1 className="text-3xl tracking-[-0.04em] text-white sm:text-4xl">
            Minhas anotações
          </h1>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <select
            aria-label="Filtrar por curso"
            value={courseFilter}
            onChange={(e) => setCourseFilter(e.target.value)}
            className="field-input sm:w-64"
          >
            <option value="">Todos os cursos</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <div className="relative w-full sm:w-72">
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

          <button
            type="button"
            onClick={handleExportMarkdown}
            disabled={notes.length === 0}
            className="btn-secondary shrink-0"
          >
            <Download className="h-4 w-4" />
            Exportar .md
          </button>
        </div>
      </section>

      {fetching ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="surface-card h-28 animate-pulse" />
          ))}
        </div>
      ) : notes.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center px-6 py-20 text-center">
          <span className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)]">
            <FileText className="h-4 w-4" />
          </span>
          <h2 className="text-base font-medium text-white">Nenhuma anotação encontrada</h2>
          <p className="mt-1.5 max-w-md text-sm text-[var(--p-muted)]">
            Enquanto assiste às aulas, use a aba <strong>Minhas anotações</strong> para salvar pontos
            importantes com o minuto exato do vídeo.
          </p>
          <Link href="/" className="btn-primary mt-6">
            Voltar ao catálogo
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {notes.map((note) => {
            const jumpHref = `/courses/${note.course_id}?lesson=${note.lesson_id}&t=${note.timestamp_seconds}&play=1`;
            return (
              <article key={note.id} className="surface-card group p-5 transition hover:border-[var(--p-border-strong)]">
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
                      onClick={() => handleDelete(note.id)}
                      aria-label="Excluir anotação"
                      className="rounded-[6px] p-1.5 text-[var(--p-muted)] opacity-60 transition hover:text-red-400 hover:opacity-100"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <MarkdownText
                  content={note.content}
                  onToggleTask={(lineIdx) => handleToggleTask(note, lineIdx)}
                  className="mt-3.5"
                />
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
