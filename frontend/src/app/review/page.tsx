"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  Layers,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { apiFetch, CourseSummary, FlashcardItem, FlashcardStats } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { MarkdownText } from "@/components/MarkdownText";
import { formatDuration } from "@/lib/format";

function previewNextInterval(card: FlashcardItem, quality: 1 | 2 | 3 | 4): string {
  const ef = card.ease_factor || 2.5;
  const reps = card.repetitions || 0;
  const interval = card.interval_days || 0;

  if (quality === 1) return "10 min";
  if (quality === 2) {
    const d = interval === 0 ? 1 : Math.max(1, Math.round(interval * 1.2));
    return `${d}d`;
  }
  if (quality === 3) {
    const d = reps === 0 ? 1 : reps === 1 ? 3 : Math.max(1, Math.round(interval * ef));
    return `${d}d`;
  }
  const d = reps === 0 ? 4 : Math.max(2, Math.round(interval * ef * 1.3));
  return `${d}d`;
}

function escapeCsvCell(val: string): string {
  const clean = val.replace(/\r\n/g, "\n");
  if (/[",\n]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

export default function ReviewPage() {
  const { user, loading } = useAuth();
  const [mode, setMode] = useState<"study" | "all">("study");
  const [courseFilter, setCourseFilter] = useState("");
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [stats, setStats] = useState<FlashcardStats | null>(null);
  const [dueCards, setDueCards] = useState<FlashcardItem[]>([]);
  const [allCards, setAllCards] = useState<FlashcardItem[]>([]);
  const [fetching, setFetching] = useState(true);

  const [sessionStarted, setSessionStarted] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [lastReviewed, setLastReviewed] = useState<{
    card: FlashcardItem;
    quality: 1 | 2 | 3 | 4;
  } | null>(null);
  const [undoing, setUndoing] = useState(false);

  // Hidden-by-default answers in "Todos os cards"
  const [revealedCardIds, setRevealedCardIds] = useState<Record<string, boolean>>({});

  // Edit modal
  const [editingCard, setEditingCard] = useState<FlashcardItem | null>(null);
  const [editFront, setEditFront] = useState("");
  const [editBack, setEditBack] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Create modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newCourseId, setNewCourseId] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(
    async (cId: string) => {
      const qs = cId ? `&course_id=${cId}` : "";
      const [due, all, st] = await Promise.all([
        apiFetch<FlashcardItem[]>(`/api/flashcards?due_only=true${qs}`),
        apiFetch<FlashcardItem[]>(`/api/flashcards?due_only=false${qs}`),
        apiFetch<FlashcardStats>("/api/flashcards/stats"),
      ]);
      setDueCards(due);
      setAllCards(all);
      setStats(st);
      setFetching(false);
    },
    []
  );

  useEffect(() => {
    if (!user) return;
    apiFetch<CourseSummary[]>("/api/courses")
      .then((list) => {
        setCourses(list);
        if (list.length > 0 && !newCourseId) {
          setNewCourseId(list[0].id);
        }
      })
      .catch(() => {});
  }, [user, newCourseId]);

  useEffect(() => {
    if (!user) return;
    loadData(courseFilter);
  }, [user, courseFilter, loadData]);

  const currentCard = dueCards[0] || null;

  const handleReview = useCallback(
    async (quality: 1 | 2 | 3 | 4) => {
      if (!currentCard || submittingReview) return;
      setSubmittingReview(true);
      try {
        const previousSnapshot = currentCard;
        const updated = await apiFetch<FlashcardItem>(
          `/api/flashcards/${currentCard.id}/review`,
          {
            method: "POST",
            body: JSON.stringify({ quality }),
          }
        );
        setLastReviewed({ card: previousSnapshot, quality });
        setRevealed(false);
        window.dispatchEvent(new Event("trilha-flashcards-changed"));
        setDueCards((prev) => {
          const rest = prev.slice(1);
          // If user missed it (quality=1), re-queue at the end of this session
          return quality === 1 ? [...rest, updated] : rest;
        });
        setAllCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setStats((prev) =>
          prev
            ? {
                ...prev,
                due_count: quality === 1 ? prev.due_count : Math.max(0, prev.due_count - 1),
                reviewed_today: prev.reviewed_today + 1,
              }
            : prev
        );
      } finally {
        setSubmittingReview(false);
      }
    },
    [currentCard, submittingReview]
  );

  const handleUndoReview = useCallback(async () => {
    if (!lastReviewed || undoing) return;
    setUndoing(true);
    try {
      const prev = lastReviewed.card;
      const restored = await apiFetch<FlashcardItem>(`/api/flashcards/${prev.id}/undo`, {
        method: "POST",
        body: JSON.stringify({
          ease_factor: prev.ease_factor,
          interval_days: prev.interval_days,
          repetitions: prev.repetitions,
          due_at: prev.due_at,
          last_reviewed_at: prev.last_reviewed_at ?? null,
        }),
      });
      setDueCards((list) => [restored, ...list.filter((c) => c.id !== restored.id)]);
      setAllCards((list) => list.map((c) => (c.id === restored.id ? restored : c)));
      setStats((st) =>
        st
          ? {
              ...st,
              due_count: lastReviewed.quality === 1 ? st.due_count : st.due_count + 1,
              reviewed_today: Math.max(0, st.reviewed_today - 1),
            }
          : st
      );
      setLastReviewed(null);
      setRevealed(true);
      setSessionStarted(true);
      window.dispatchEvent(new Event("trilha-flashcards-changed"));
    } finally {
      setUndoing(false);
    }
  }, [lastReviewed, undoing]);

  function openEditModal(card: FlashcardItem) {
    setEditingCard(card);
    setEditFront(card.front);
    setEditBack(card.back);
  }

  async function handleSaveEdit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!editingCard || !editFront.trim() || !editBack.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const updated = await apiFetch<FlashcardItem>(`/api/flashcards/${editingCard.id}`, {
        method: "PATCH",
        body: JSON.stringify({ front: editFront.trim(), back: editBack.trim() }),
      });
      setDueCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setAllCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setEditingCard(null);
    } finally {
      setSavingEdit(false);
    }
  }

  // Keyboard shortcuts in study mode: Enter/Space = start or reveal, 1/2/3/4 = rate, Ctrl+Z = undo
  useEffect(() => {
    if (mode !== "study" || showCreateModal || editingCard) return;
    function onKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!sessionStarted) {
        if (currentCard && (e.code === "Space" || e.key === "Enter")) {
          e.preventDefault();
          setRevealed(false);
          setSessionStarted(true);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && lastReviewed) {
        e.preventDefault();
        handleUndoReview();
      } else if (currentCard && e.code === "Space" && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (currentCard && revealed && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        handleReview(Number(e.key) as 1 | 2 | 3 | 4);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    mode,
    sessionStarted,
    currentCard,
    revealed,
    showCreateModal,
    editingCard,
    lastReviewed,
    handleReview,
    handleUndoReview,
  ]);

  async function handleCreateCard(e: React.FormEvent) {
    e.preventDefault();
    if (!newCourseId || !newFront.trim() || !newBack.trim()) return;
    setCreating(true);
    try {
      await apiFetch("/api/flashcards", {
        method: "POST",
        body: JSON.stringify({
          course_id: newCourseId,
          front: newFront.trim(),
          back: newBack.trim(),
        }),
      });
      setNewFront("");
      setNewBack("");
      setShowCreateModal(false);
      await loadData(courseFilter);
      window.dispatchEvent(new Event("trilha-flashcards-changed"));
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteCard(cardId: string) {
    await apiFetch(`/api/flashcards/${cardId}`, { method: "DELETE" });
    setDueCards((prev) => prev.filter((c) => c.id !== cardId));
    setAllCards((prev) => prev.filter((c) => c.id !== cardId));
    setStats((prev) =>
      prev ? { ...prev, total_count: Math.max(0, prev.total_count - 1) } : prev
    );
    window.dispatchEvent(new Event("trilha-flashcards-changed"));
  }

  function handleExportAnkiCsv() {
    if (allCards.length === 0) return;
    const rows = allCards.map((c) => {
      const tag = c.course_title.replace(/\s+/g, "_");
      return `${escapeCsvCell(c.front)},${escapeCsvCell(c.back)},${escapeCsvCell(tag)}`;
    });
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trilha-flashcards-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading || !user) return null;

  return (
    <div className="mx-auto max-w-[1360px] space-y-8 px-5 py-10 sm:px-8">
      {/* Header */}
      <section
        data-enter
        className="flex flex-col gap-5 border-b border-[var(--p-border)] pb-8 lg:flex-row lg:items-end lg:justify-between"
      >
        <div className="shrink-0 space-y-1.5">
          <p className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
            {stats
              ? `${stats.due_count} pendentes · ${stats.reviewed_today} hoje · ${stats.total_count} total`
              : "Repetição espaçada"}
          </p>
          <h1 className="text-3xl tracking-[-0.04em] text-white sm:text-4xl">
            Revisão ativa
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 lg:flex-nowrap">
          <select
            aria-label="Filtrar flashcards por curso"
            value={courseFilter}
            onChange={(e) => {
              setCourseFilter(e.target.value);
              setRevealed(false);
              setSessionStarted(false);
            }}
            className="field-input !w-full sm:!w-56"
          >
            <option value="">Todos os cursos</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportAnkiCsv}
            disabled={allCards.length === 0}
            title="Exportar CSV compatível com o Anki"
            className="btn-secondary shrink-0"
          >
            <Download className="h-4 w-4" />
            Exportar Anki
          </button>

          {courses.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="btn-primary shrink-0"
            >
              <Plus className="h-4 w-4" />
              Novo card
            </button>
          )}
        </div>
      </section>

      {/* Mode tabs */}
      <div className="flex items-center gap-1.5" role="tablist">
        <button
          role="tab"
          aria-selected={mode === "study"}
          onClick={() => setMode("study")}
          className={`min-h-[36px] rounded-[8px] px-3.5 text-xs font-medium transition cursor-pointer ${
            mode === "study"
              ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
              : "border border-[var(--p-border)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:text-white"
          }`}
        >
          Revisar agora ({dueCards.length})
        </button>
        <button
          role="tab"
          aria-selected={mode === "all"}
          onClick={() => setMode("all")}
          className={`min-h-[36px] rounded-[8px] px-3.5 text-xs font-medium transition cursor-pointer ${
            mode === "all"
              ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
              : "border border-[var(--p-border)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:text-white"
          }`}
        >
          Todos os cards ({allCards.length})
        </button>
      </div>

      {fetching ? (
        <div className="surface-card h-72 animate-pulse" />
      ) : mode === "study" ? (
        currentCard ? (
          !sessionStarted ? (
            <div className="surface-card mx-auto flex max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
              <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-[12px] border border-[var(--p-accent)]/35 bg-[var(--p-accent)]/12 text-[var(--p-accent)]">
                <Layers className="h-5 w-5" />
              </span>
              <h2 className="text-xl font-medium text-white">
                {dueCards.length} {dueCards.length === 1 ? "card pronto" : "cards prontos"} para revisão
              </h2>
              <p className="mt-2 max-w-md text-sm text-[var(--p-muted)]">
                Use <span className="font-mono-num text-white/85">Espaço</span> para virar o card e{" "}
                <span className="font-mono-num text-white/85">1–4</span> para avaliar sua memória.
              </p>
              <button
                type="button"
                onClick={() => {
                  setRevealed(false);
                  setSessionStarted(true);
                }}
                className="btn-primary mt-6 px-6"
              >
                <Play className="h-4 w-4 fill-current" />
                Iniciar revisão
              </button>
            </div>
          ) : (
          <div className="mx-auto max-w-2xl space-y-5">
            <div className="surface-card overflow-hidden">
              {/* Card metadata header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--p-border)] bg-white/[0.015] px-5 py-3 text-xs">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate font-medium text-[var(--p-accent)]">
                    {currentCard.course_title}
                  </span>
                  {currentCard.lesson_title && (
                    <>
                      <span className="text-[var(--p-muted)]">/</span>
                      <span className="truncate text-white/75">{currentCard.lesson_title}</span>
                    </>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {currentCard.lesson_id && (
                    <Link
                      href={`/courses/${currentCard.course_id}?lesson=${currentCard.lesson_id}${
                        currentCard.timestamp_seconds ? `&t=${currentCard.timestamp_seconds}` : ""
                      }&play=1`}
                      className="font-mono-num inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2 py-0.5 text-[11px] text-white/80 transition hover:border-[var(--p-accent)]/50 hover:text-[var(--p-accent)]"
                    >
                      <Clock className="h-3 w-3" />
                      {currentCard.timestamp_seconds
                        ? `Ver na aula (${formatDuration(currentCard.timestamp_seconds)})`
                        : "Ver na aula"}
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => openEditModal(currentCard)}
                    aria-label="Editar este flashcard"
                    title="Editar card"
                    className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Front */}
              <div className="min-h-[160px] p-6 sm:p-8">
                <p className="font-mono-num mb-3 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                  Frente
                </p>
                <div className="text-base">
                  <MarkdownText content={currentCard.front} />
                </div>
              </div>

              {/* Back (when revealed) */}
              {revealed && (
                <div className="border-t border-dashed border-[var(--p-border)] bg-white/[0.02] p-6 sm:p-8">
                  <p className="font-mono-num mb-3 text-[10px] uppercase tracking-wider text-[var(--p-accent)]">
                    Resposta
                  </p>
                  <MarkdownText content={currentCard.back} />
                </div>
              )}

              {/* Action Footer */}
              <div className="border-t border-[var(--p-border)] bg-[var(--p-bg)] p-4">
                {!revealed ? (
                  <button
                    type="button"
                    onClick={() => setRevealed(true)}
                    className="btn-primary w-full"
                  >
                    Mostrar resposta
                    <span className="font-mono-num ml-1 rounded bg-black/15 px-1.5 py-0.5 text-[10px]">
                      Espaço
                    </span>
                  </button>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(
                      [
                        { q: 1 as const, label: "Errei", key: "1", cls: "border-red-400/35 bg-red-500/10 text-red-300 hover:bg-red-500/20" },
                        { q: 2 as const, label: "Difícil", key: "2", cls: "border-amber-400/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20" },
                        { q: 3 as const, label: "Bom", key: "3", cls: "border-[var(--p-accent)]/40 bg-[var(--p-accent)]/12 text-[var(--p-accent)] hover:bg-[var(--p-accent)]/22" },
                        { q: 4 as const, label: "Fácil", key: "4", cls: "border-sky-400/35 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20" },
                      ]
                    ).map((opt) => (
                      <button
                        key={opt.q}
                        type="button"
                        disabled={submittingReview}
                        onClick={() => handleReview(opt.q)}
                        className={`flex flex-col items-center justify-center rounded-[8px] border py-2.5 transition cursor-pointer disabled:opacity-50 ${opt.cls}`}
                      >
                        <span className="text-xs font-semibold">
                          {opt.label}{" "}
                          <span className="font-mono-num opacity-60">({opt.key})</span>
                        </span>
                        <span className="font-mono-num mt-0.5 text-[10px] opacity-75">
                          {previewNextInterval(currentCard, opt.q)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
                Restam {dueCards.length} {dueCards.length === 1 ? "card" : "cards"} nesta fila
              </p>
              {lastReviewed && (
                <button
                  type="button"
                  onClick={handleUndoReview}
                  disabled={undoing}
                  title="Desfazer última resposta (Ctrl+Z)"
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-surface)] px-2.5 py-1 text-[11px] text-[var(--p-muted)] transition hover:text-white cursor-pointer disabled:opacity-50"
                >
                  <Undo2 className="h-3 w-3" />
                  Desfazer (Ctrl+Z)
                </button>
              )}
            </div>
          </div>
          )
        ) : (
          <div className="surface-card flex flex-col items-center justify-center px-6 py-20 text-center">
            <span className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 text-[var(--p-accent)]">
              {allCards.length > 0 ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <Layers className="h-5 w-5" />
              )}
            </span>
            <h2 className="text-base font-medium text-white">
              {allCards.length > 0
                ? "Tudo revisado por hoje!"
                : "Nenhum flashcard criado ainda"}
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-[var(--p-muted)]">
              {allCards.length > 0
                ? "Seus cards voltarão automaticamente na data ideal pela repetição espaçada."
                : "Crie flashcards enquanto assiste às aulas (na aba Flashcards) ou clique em Novo card acima."}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              {lastReviewed && (
                <button
                  type="button"
                  onClick={handleUndoReview}
                  disabled={undoing}
                  className="btn-secondary text-xs"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Desfazer último card
                </button>
              )}
              {allCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMode("all")}
                  className="btn-secondary text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Ver todos os cards ({allCards.length})
                </button>
              )}
            </div>
          </div>
        )
      ) : allCards.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center px-6 py-20 text-center">
          <span className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)]">
            <Layers className="h-4 w-4" />
          </span>
          <h2 className="text-base font-medium text-white">Nenhum flashcard encontrado</h2>
        </div>
      ) : (
        <div className="space-y-3">
          {allCards.map((card) => {
            const isDue = new Date(card.due_at).getTime() <= Date.now();
            const isAnswerOpen = Boolean(revealedCardIds[card.id]);
            return (
              <article key={card.id} className="surface-card group p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--p-border)] pb-3 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium text-[var(--p-accent)]">{card.course_title}</span>
                    {card.lesson_title && (
                      <>
                        <span className="text-[var(--p-muted)]">/</span>
                        <span className="truncate text-white/75">{card.lesson_title}</span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-mono-num rounded-[5px] border px-2 py-0.5 text-[10px] ${
                        isDue
                          ? "border-[var(--p-accent)]/35 bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                          : "border-[var(--p-border)] text-[var(--p-muted)]"
                      }`}
                    >
                      {isDue
                        ? "Vencido"
                        : `Próxima: ${new Date(card.due_at).toLocaleDateString("pt-BR")}`}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedCardIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                      }
                      aria-label={isAnswerOpen ? "Ocultar resposta" : "Ver resposta"}
                      title={isAnswerOpen ? "Ocultar resposta" : "Ver resposta"}
                      className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2 py-1 text-[11px] text-[var(--p-muted)] transition hover:text-white cursor-pointer"
                    >
                      {isAnswerOpen ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span className="hidden sm:inline">
                        {isAnswerOpen ? "Ocultar" : "Ver resposta"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(card)}
                      aria-label="Editar flashcard"
                      title="Editar"
                      className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCard(card.id)}
                      aria-label="Excluir flashcard"
                      title="Excluir"
                      className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="mt-3.5 space-y-3">
                  <div>
                    <p className="font-mono-num mb-1 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                      Frente
                    </p>
                    <MarkdownText content={card.front} />
                  </div>
                  {isAnswerOpen && (
                    <div className="border-t border-dashed border-[var(--p-border)] pt-3">
                      <p className="font-mono-num mb-1 text-[10px] uppercase tracking-wider text-[var(--p-accent)]">
                        Resposta
                      </p>
                      <MarkdownText content={card.back} />
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Edit Flashcard Modal */}
      {editingCard && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Editar flashcard"
          onClick={() => !savingEdit && setEditingCard(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-medium text-white">Editar flashcard</h2>
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="text-[var(--p-muted)] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Frente</label>
                <textarea
                  rows={3}
                  required
                  autoFocus
                  value={editFront}
                  onChange={(e) => setEditFront(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && editFront.trim() && editBack.trim()) {
                      e.preventDefault();
                      handleSaveEdit();
                    }
                  }}
                  className="field-input !min-h-[80px] py-2"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Verso</label>
                <textarea
                  rows={3}
                  required
                  value={editBack}
                  onChange={(e) => setEditBack(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && editFront.trim() && editBack.trim()) {
                      e.preventDefault();
                      handleSaveEdit();
                    }
                  }}
                  className="field-input !min-h-[80px] py-2"
                />
              </div>

              {(editFront.trim() || editBack.trim()) && (
                <div className="max-h-32 space-y-2 overflow-y-auto rounded-[8px] border border-dashed border-[var(--p-border)] bg-white/[0.02] px-3 py-2 text-xs">
                  <p className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                    Pré-visualização
                  </p>
                  {editFront.trim() && <MarkdownText content={editFront} />}
                  {editBack.trim() && (
                    <div className="border-t border-[var(--p-border)] pt-2">
                      <MarkdownText content={editBack} />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--p-border)] pt-4">
              <span className="font-mono-num text-[10px] text-[var(--p-muted)]">
                Ctrl+Enter para salvar
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCard(null)}
                  className="btn-secondary !min-h-[36px] text-xs"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={savingEdit} className="btn-primary !min-h-[36px] text-xs">
                  <Check className="h-3.5 w-3.5" />
                  {savingEdit ? "Salvando..." : "Salvar"}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Create Flashcard Modal */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Criar flashcard"
          onClick={() => !creating && setShowCreateModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleCreateCard}
            onClick={(e) => e.stopPropagation()}
            className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-medium text-white">Novo flashcard</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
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
                  value={newCourseId}
                  onChange={(e) => setNewCourseId(e.target.value)}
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
                <label className="mb-1.5 block text-xs font-medium text-white/80">Frente</label>
                <textarea
                  rows={3}
                  required
                  value={newFront}
                  onChange={(e) => setNewFront(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && newFront.trim() && newBack.trim()) {
                      e.preventDefault();
                      handleCreateCard(e as unknown as React.FormEvent);
                    }
                  }}
                  placeholder="Pergunta ou conceito (suporta Markdown)..."
                  className="field-input !min-h-[80px] py-2"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Verso</label>
                <textarea
                  rows={3}
                  required
                  value={newBack}
                  onChange={(e) => setNewBack(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && newFront.trim() && newBack.trim()) {
                      e.preventDefault();
                      handleCreateCard(e as unknown as React.FormEvent);
                    }
                  }}
                  placeholder="Resposta..."
                  className="field-input !min-h-[80px] py-2"
                />
              </div>

              {(newFront.trim() || newBack.trim()) && (
                <div className="max-h-32 space-y-2 overflow-y-auto rounded-[8px] border border-dashed border-[var(--p-border)] bg-white/[0.02] px-3 py-2 text-xs">
                  <p className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                    Pré-visualização
                  </p>
                  {newFront.trim() && <MarkdownText content={newFront} />}
                  {newBack.trim() && (
                    <div className="border-t border-[var(--p-border)] pt-2">
                      <MarkdownText content={newBack} />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--p-border)] pt-4">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="btn-secondary !min-h-[36px] text-xs"
              >
                Cancelar
              </button>
              <button type="submit" disabled={creating} className="btn-primary !min-h-[36px] text-xs">
                <Check className="h-3.5 w-3.5" />
                {creating ? "Salvando..." : "Criar card"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
