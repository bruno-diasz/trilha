"use client";

import { useEffect, useRef, useState } from "react";
import {
  Bold,
  Check,
  CheckSquare,
  Clock,
  Code,
  Heading2,
  Italic,
  Layers,
  List,
  Pencil,
  Plus,
  Quote,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch, Note } from "@/lib/api";
import { AnimatedModal } from "@/components/AnimatedModal";
import { MarkdownText, toggleMarkdownTaskLine } from "@/components/MarkdownText";
import { formatDuration } from "@/lib/format";

interface NotesPanelProps {
  courseId?: string;
  lessonId: string;
  getCurrentTime: () => number;
  onSeek: (seconds: number) => void;
  refreshKey?: number;
  onFlashcardCreated?: () => void;
}

interface MarkdownComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  saving: boolean;
  submitLabel: string;
  placeholder?: string;
  autoFocus?: boolean;
}

function MarkdownComposer({
  value,
  onChange,
  onSubmit,
  onCancel,
  saving,
  submitLabel,
  placeholder,
  autoFocus = false,
}: MarkdownComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  function applyFormat(prefix: string, suffix = "", lineStart = false) {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end);

    let nextValue: string;
    let nextCursorStart: number;
    let nextCursorEnd: number;

    if (lineStart) {
      const lineStartIdx = value.lastIndexOf("\n", start - 1) + 1;
      nextValue = value.slice(0, lineStartIdx) + prefix + value.slice(lineStartIdx);
      nextCursorStart = start + prefix.length;
      nextCursorEnd = end + prefix.length;
    } else {
      const inner = selected || "texto";
      nextValue = value.slice(0, start) + prefix + inner + suffix + value.slice(end);
      nextCursorStart = start + prefix.length;
      nextCursorEnd = nextCursorStart + inner.length;
    }

    onChange(nextValue);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursorStart, nextCursorEnd);
    });
  }

  return (
    <div className="overflow-hidden rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] focus-within:border-[var(--p-accent)]/60 transition-colors">
      {/* Compact Markdown toolbar */}
      <div className="flex flex-wrap items-center gap-0.5 border-b border-[var(--p-border)] bg-white/[0.02] px-2.5 py-1.5">
        {[
          { icon: Heading2, label: "Título (#)", action: () => applyFormat("## ", "", true) },
          { icon: Bold, label: "Negrito (**texto**)", action: () => applyFormat("**", "**") },
          { icon: Italic, label: "Itálico (*texto*)", action: () => applyFormat("*", "*") },
          { icon: Code, label: "Código (`código`)", action: () => applyFormat("`", "`") },
          { icon: List, label: "Lista (- item)", action: () => applyFormat("- ", "", true) },
          { icon: CheckSquare, label: "Checkbox (- [ ] tarefa)", action: () => applyFormat("- [ ] ", "", true) },
          { icon: Quote, label: "Citação (> texto)", action: () => applyFormat("> ", "", true) },
        ].map(({ icon: Icon, label, action }) => (
          <button
            key={label}
            type="button"
            onClick={action}
            title={label}
            aria-label={label}
            className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>

      {/* Editor input */}
      <textarea
        ref={textareaRef}
        rows={3}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && value.trim() && !saving) {
            e.preventDefault();
            onSubmit();
          }
        }}
        placeholder={placeholder}
        className="w-full resize-y bg-transparent px-3.5 py-2.5 text-sm leading-relaxed text-white placeholder-[#6b6b6b] outline-none"
      />

      {/* Live rendered Markdown preview */}
      {value.trim().length > 0 && (
        <div className="border-t border-dashed border-[var(--p-border)] bg-white/[0.02] px-3.5 py-2.5">
          <p className="font-mono-num mb-1.5 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
            Pré-visualização
          </p>
          <MarkdownText content={value} />
        </div>
      )}

      {/* Footer actions */}
      <div className="flex items-center justify-between gap-2 border-t border-[var(--p-border)] bg-white/[0.015] px-3 py-2">
        <span className="font-mono-num hidden text-[10px] text-[var(--p-muted)] sm:inline">
          Ctrl+Enter para salvar
        </span>
        <div className="ml-auto flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="btn-secondary !min-h-[32px] !px-2.5 text-xs"
            >
              <X className="h-3.5 w-3.5" />
              Cancelar
            </button>
          )}
          <button
            type="button"
            onClick={onSubmit}
            disabled={saving || !value.trim()}
            className="btn-primary !min-h-[32px] !px-3 text-xs"
          >
            {onCancel ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {submitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function NotesPanel({
  courseId,
  lessonId,
  getCurrentTime,
  onSeek,
  refreshKey = 0,
  onFlashcardCreated,
}: NotesPanelProps) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loadedLessonId, setLoadedLessonId] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [convertingNote, setConvertingNote] = useState<Note | null>(null);
  const [cardFront, setCardFront] = useState("");
  const [cardBack, setCardBack] = useState("");
  const [creatingCard, setCreatingCard] = useState(false);
  const [cardToast, setCardToast] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setEditingId(null);
    apiFetch<Note[]>(`/api/lessons/${lessonId}/notes`)
      .then((data) => {
        if (!cancelled) {
          setNotes(data);
          setLoadedLessonId(lessonId);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setNotes([]);
          setLoadedLessonId(lessonId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [lessonId, refreshKey]);

  const isLoadingNotes = loadedLessonId !== lessonId;

  async function handleAddNote() {
    if (!content.trim()) return;
    setSaving(true);
    try {
      const ts = getCurrentTime();
      const created = await apiFetch<Note>(`/api/lessons/${lessonId}/notes`, {
        method: "POST",
        body: JSON.stringify({
          timestamp_seconds: ts,
          content: content.trim(),
        }),
      });
      setNotes((prev) =>
        [...prev, created].sort((a, b) => a.timestamp_seconds - b.timestamp_seconds)
      );
      setContent("");
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveEdit(noteId: string) {
    if (!editContent.trim()) return;
    setSavingEdit(true);
    try {
      const updated = await apiFetch<Note>(`/api/lessons/notes/${noteId}`, {
        method: "PATCH",
        body: JSON.stringify({ content: editContent.trim() }),
      });
      setNotes((prev) => prev.map((n) => (n.id === noteId ? updated : n)));
      setEditingId(null);
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleToggleTask(note: Note, lineIndex: number) {
    const nextContent = toggleMarkdownTaskLine(note.content, lineIndex);
    if (nextContent === note.content) return;
    setNotes((prev) => prev.map((n) => (n.id === note.id ? { ...n, content: nextContent } : n)));
    await apiFetch<Note>(`/api/lessons/notes/${note.id}`, {
      method: "PATCH",
      body: JSON.stringify({ content: nextContent }),
    }).catch(() => {});
  }

  async function handleConvertToFlashcard(e: React.FormEvent) {
    e.preventDefault();
    if (!convertingNote || !courseId || !cardFront.trim() || !cardBack.trim()) return;
    setCreatingCard(true);
    try {
      await apiFetch("/api/flashcards", {
        method: "POST",
        body: JSON.stringify({
          course_id: courseId,
          lesson_id: lessonId,
          timestamp_seconds: convertingNote.timestamp_seconds,
          front: cardFront.trim(),
          back: cardBack.trim(),
        }),
      });
      setConvertingNote(null);
      setCardFront("");
      setCardBack("");
      onFlashcardCreated?.();
      window.dispatchEvent(new Event("trilha-flashcards-changed"));
      setCardToast("Flashcard criado a partir da anotação!");
      setTimeout(() => setCardToast(null), 2500);
    } finally {
      setCreatingCard(false);
    }
  }

  async function handleDelete(noteId: string) {
    await apiFetch(`/api/lessons/notes/${noteId}`, { method: "DELETE" });
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (editingId === noteId) setEditingId(null);
  }

  return (
    <div className="space-y-5">
      {cardToast && (
        <p className="rounded-[8px] border border-[var(--p-accent)]/35 bg-[var(--p-accent)]/10 px-3.5 py-2 text-xs text-[var(--p-accent)]">
          {cardToast}
        </p>
      )}
      <MarkdownComposer
        value={content}
        onChange={setContent}
        onSubmit={handleAddNote}
        saving={saving}
        submitLabel="Salvar anotação"
        placeholder="Escreva em Markdown (# título, **negrito**, `código`, - lista). O segundo atual do vídeo é capturado automaticamente."
      />

      {isLoadingNotes ? (
        <div className="py-6" aria-hidden="true" />
      ) : notes.length === 0 ? (
        <p className="content-reveal py-6 text-center text-xs text-[var(--p-muted)]">
          Nenhuma anotação registrada nesta aula.
        </p>
      ) : (
        <div className="content-reveal divide-y divide-[var(--p-border)] rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]">
          {notes.map((note) => (
            <div key={note.id} className="group flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-start sm:gap-3.5">
              <div className="flex items-center justify-between gap-2 sm:block">
                <button
                  type="button"
                  onClick={() => onSeek(note.timestamp_seconds)}
                  className="font-mono-num inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/20 sm:mt-0.5 cursor-pointer"
                  title="Ir para este momento do vídeo"
                >
                  <Clock className="h-3 w-3" />
                  {formatDuration(note.timestamp_seconds)}
                </button>

                {editingId !== note.id && (
                  <div className="flex shrink-0 items-center gap-1 sm:hidden">
                    {courseId && (
                      <button
                        type="button"
                        onClick={() => {
                          setConvertingNote(note);
                          setCardFront("");
                          setCardBack(note.content);
                        }}
                        aria-label="Transformar em flashcard"
                        title="Transformar em flashcard"
                        className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition active:bg-white/10 hover:text-[var(--p-accent)] cursor-pointer"
                      >
                        <Layers className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(note.id);
                        setEditContent(note.content);
                      }}
                      aria-label="Editar anotação"
                      title="Editar"
                      className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition active:bg-white/10 hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(note.id)}
                      aria-label="Excluir anotação"
                      title="Excluir"
                      className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition active:bg-white/10 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              {editingId === note.id ? (
                <div className="min-w-0 flex-1">
                  <MarkdownComposer
                    value={editContent}
                    onChange={setEditContent}
                    onSubmit={() => handleSaveEdit(note.id)}
                    onCancel={() => setEditingId(null)}
                    saving={savingEdit}
                    submitLabel="Salvar"
                    autoFocus
                  />
                </div>
              ) : (
                <>
                  <MarkdownText
                    content={note.content}
                    onToggleTask={(lineIdx) => handleToggleTask(note, lineIdx)}
                    className="min-w-0 flex-1"
                  />
                  <div className="hidden shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 sm:flex">
                    {courseId && (
                      <button
                        type="button"
                        onClick={() => {
                          setConvertingNote(note);
                          setCardFront("");
                          setCardBack(note.content);
                        }}
                        aria-label="Transformar em flashcard"
                        title="Transformar em flashcard"
                        className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-[var(--p-accent)] cursor-pointer"
                      >
                        <Layers className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(note.id);
                        setEditContent(note.content);
                      }}
                      aria-label="Editar anotação"
                      title="Editar"
                      className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(note.id)}
                      aria-label="Excluir anotação"
                      title="Excluir"
                      className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))}
        </div>
      )}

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
                <h3 className="text-base font-medium text-white">Criar flashcard</h3>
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
