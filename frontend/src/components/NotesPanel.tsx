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
  List,
  Pencil,
  Plus,
  Quote,
  Trash2,
  X,
} from "lucide-react";
import { apiFetch, Note } from "@/lib/api";
import { MarkdownText, toggleMarkdownTaskLine } from "@/components/MarkdownText";
import { formatDuration } from "@/lib/format";

interface NotesPanelProps {
  lessonId: string;
  getCurrentTime: () => number;
  onSeek: (seconds: number) => void;
  refreshKey?: number;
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

export function NotesPanel({ lessonId, getCurrentTime, onSeek, refreshKey = 0 }: NotesPanelProps) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    setEditingId(null);
    apiFetch<Note[]>(`/api/lessons/${lessonId}/notes`)
      .then(setNotes)
      .catch(() => setNotes([]));
  }, [lessonId, refreshKey]);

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

  async function handleDelete(noteId: string) {
    await apiFetch(`/api/lessons/notes/${noteId}`, { method: "DELETE" });
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
    if (editingId === noteId) setEditingId(null);
  }

  return (
    <div className="space-y-5">
      <MarkdownComposer
        value={content}
        onChange={setContent}
        onSubmit={handleAddNote}
        saving={saving}
        submitLabel="Salvar anotação"
        placeholder="Escreva em Markdown (# título, **negrito**, `código`, - lista). O segundo atual do vídeo é capturado automaticamente."
      />

      {notes.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--p-muted)]">
          Nenhuma anotação registrada nesta aula.
        </p>
      ) : (
        <div className="divide-y divide-[var(--p-border)] rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]">
          {notes.map((note) => (
            <div key={note.id} className="group flex items-start gap-3.5 p-3.5">
              <button
                type="button"
                onClick={() => onSeek(note.timestamp_seconds)}
                className="font-mono-num mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/20 cursor-pointer"
                title="Ir para este momento do vídeo"
              >
                <Clock className="h-3 w-3" />
                {formatDuration(note.timestamp_seconds)}
              </button>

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
                  <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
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
    </div>
  );
}
