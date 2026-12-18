"use client";

import { useEffect, useState } from "react";
import { Check, Clock, Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiFetch, FlashcardItem } from "@/lib/api";
import { MarkdownText } from "@/components/MarkdownText";
import { formatDuration } from "@/lib/format";

interface FlashcardsPanelProps {
  courseId: string;
  lessonId: string;
  getCurrentTime: () => number;
  onSeek: (seconds: number) => void;
  refreshKey?: number;
}

export function FlashcardsPanel({
  courseId,
  lessonId,
  getCurrentTime,
  onSeek,
  refreshKey = 0,
}: FlashcardsPanelProps) {
  const [cards, setCards] = useState<FlashcardItem[]>([]);
  const [loadedLessonId, setLoadedLessonId] = useState<string | null>(null);
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editFront, setEditFront] = useState("");
  const [editBack, setEditBack] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setEditingId(null);
    apiFetch<FlashcardItem[]>(`/api/flashcards?lesson_id=${lessonId}`)
      .then((data) => {
        if (!cancelled) {
          setCards(data);
          setLoadedLessonId(lessonId);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCards([]);
          setLoadedLessonId(lessonId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId, refreshKey]);

  const isLoadingCards = loadedLessonId !== lessonId;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!front.trim() || !back.trim() || saving) return;
    setSaving(true);
    try {
      const ts = getCurrentTime();
      const created = await apiFetch<FlashcardItem>("/api/flashcards", {
        method: "POST",
        body: JSON.stringify({
          course_id: courseId,
          lesson_id: lessonId,
          timestamp_seconds: ts,
          front: front.trim(),
          back: back.trim(),
        }),
      });
      setCards((prev) => [created, ...prev]);
      setFront("");
      setBack("");
      window.dispatchEvent(new Event("trilha-flashcards-changed"));
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(cardId: string) {
    if (!editFront.trim() || !editBack.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const updated = await apiFetch<FlashcardItem>(`/api/flashcards/${cardId}`, {
        method: "PATCH",
        body: JSON.stringify({
          front: editFront.trim(),
          back: editBack.trim(),
        }),
      });
      setCards((prev) => prev.map((c) => (c.id === cardId ? updated : c)));
      setEditingId(null);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(cardId: string) {
    await apiFetch(`/api/flashcards/${cardId}`, { method: "DELETE" });
    setCards((prev) => prev.filter((c) => c.id !== cardId));
    if (editingId === cardId) setEditingId(null);
    window.dispatchEvent(new Event("trilha-flashcards-changed"));
  }

  return (
    <div className="space-y-5">
      <form
        onSubmit={handleCreate}
        className="space-y-3 rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="fc-front"
              className="font-mono-num mb-1.5 block text-[10px] uppercase tracking-wider text-[var(--p-muted)]"
            >
              Frente (Pergunta / Conceito)
            </label>
            <textarea
              id="fc-front"
              rows={3}
              required
              value={front}
              onChange={(e) => setFront(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && front.trim() && back.trim()) {
                  e.preventDefault();
                  handleCreate(e as unknown as React.FormEvent);
                }
              }}
              placeholder="Ex: O que faz o `useMemo` no React?"
              className="field-input !min-h-[82px] resize-y py-2 text-xs"
            />
          </div>

          <div>
            <label
              htmlFor="fc-back"
              className="font-mono-num mb-1.5 block text-[10px] uppercase tracking-wider text-[var(--p-muted)]"
            >
              Verso (Resposta)
            </label>
            <textarea
              id="fc-back"
              rows={3}
              required
              value={back}
              onChange={(e) => setBack(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && front.trim() && back.trim()) {
                  e.preventDefault();
                  handleCreate(e as unknown as React.FormEvent);
                }
              }}
              placeholder="Memoriza o resultado de um cálculo caro entre renders..."
              className="field-input !min-h-[82px] resize-y py-2 text-xs"
            />
          </div>
        </div>

        {(front.trim() || back.trim()) && (
          <div className="grid grid-cols-1 gap-3 rounded-[8px] border border-dashed border-[var(--p-border)] bg-white/[0.02] p-3 sm:grid-cols-2">
            <div>
              <p className="font-mono-num mb-1 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                Preview · Frente
              </p>
              {front.trim() ? <MarkdownText content={front} /> : <span className="text-xs text-[var(--p-muted)]">—</span>}
            </div>
            <div className="border-t border-[var(--p-border)] pt-2 sm:border-l sm:border-t-0 sm:pl-3 sm:pt-0">
              <p className="font-mono-num mb-1 text-[10px] uppercase tracking-wider text-[var(--p-accent)]">
                Preview · Verso
              </p>
              {back.trim() ? <MarkdownText content={back} /> : <span className="text-xs text-[var(--p-muted)]">—</span>}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[var(--p-muted)]">
            Suporta Markdown · O segundo atual do vídeo é vinculado automaticamente.
          </span>
          <button
            type="submit"
            disabled={saving || !front.trim() || !back.trim()}
            className="btn-primary !min-h-[34px] text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            {saving ? "Salvando..." : "Criar flashcard"}
          </button>
        </div>
      </form>

      {isLoadingCards ? (
        <div className="py-8" aria-hidden="true" />
      ) : cards.length === 0 ? (
        <div className="content-reveal flex flex-col items-center justify-center py-8 text-center">
          <span className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)]">
            <Layers className="h-4 w-4" />
          </span>
          <p className="text-xs text-[var(--p-muted)]">
            Nenhum flashcard criado nesta aula ainda.
          </p>
        </div>
      ) : (
        <div className="content-reveal divide-y divide-[var(--p-border)] rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]">
          {cards.map((card) => (
            <div key={card.id} className="group p-3.5">
              {editingId === card.id ? (
                <div className="space-y-2.5">
                  <textarea
                    rows={2}
                    value={editFront}
                    onChange={(e) => setEditFront(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && editFront.trim() && editBack.trim()) {
                        e.preventDefault();
                        handleSaveEdit(card.id);
                      }
                    }}
                    className="field-input !min-h-[60px] py-2 text-xs"
                  />
                  <textarea
                    rows={2}
                    value={editBack}
                    onChange={(e) => setEditBack(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && editFront.trim() && editBack.trim()) {
                        e.preventDefault();
                        handleSaveEdit(card.id);
                      }
                    }}
                    className="field-input !min-h-[60px] py-2 text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="btn-secondary !min-h-[30px] !px-2.5 text-xs"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveEdit(card.id)}
                      disabled={savingEdit || !editFront.trim() || !editBack.trim()}
                      className="btn-primary !min-h-[30px] !px-2.5 text-xs"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Salvar
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:gap-3">
                  <div
                    className={`flex items-center justify-between gap-2 ${
                      card.timestamp_seconds !== null && card.timestamp_seconds !== undefined
                        ? "sm:block"
                        : "sm:hidden"
                    }`}
                  >
                    {card.timestamp_seconds !== null && card.timestamp_seconds !== undefined ? (
                      <button
                        type="button"
                        onClick={() => onSeek(card.timestamp_seconds!)}
                        className="font-mono-num inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/20 sm:mt-0.5 cursor-pointer"
                        title="Ir para este momento do vídeo"
                      >
                        <Clock className="h-3 w-3" />
                        {formatDuration(card.timestamp_seconds)}
                      </button>
                    ) : (
                      <span className="sm:hidden" />
                    )}

                    <div className="flex shrink-0 items-center gap-1 sm:hidden">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(card.id);
                          setEditFront(card.front);
                          setEditBack(card.back);
                        }}
                        aria-label="Editar flashcard"
                        className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition active:bg-white/10 hover:text-white cursor-pointer"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(card.id)}
                        aria-label="Excluir flashcard"
                        className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition active:bg-white/10 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="min-w-0 flex-1 space-y-2">
                    <div>
                      <span className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                        Frente
                      </span>
                      <MarkdownText content={card.front} className="mt-0.5" />
                    </div>
                    <div className="border-t border-[var(--p-border)] pt-2">
                      <span className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                        Verso
                      </span>
                      <MarkdownText content={card.back} className="mt-0.5 text-white/80" />
                    </div>
                  </div>

                  <div className="hidden shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 sm:flex">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(card.id);
                        setEditFront(card.front);
                        setEditBack(card.back);
                      }}
                      aria-label="Editar flashcard"
                      className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(card.id)}
                      aria-label="Excluir flashcard"
                      className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
