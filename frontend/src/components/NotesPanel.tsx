"use client";

import { useEffect, useState } from "react";
import { Clock, Plus, Trash2 } from "lucide-react";
import { apiFetch, Note } from "@/lib/api";
import { formatDuration } from "@/lib/format";

interface NotesPanelProps {
  lessonId: string;
  getCurrentTime: () => number;
  onSeek: (seconds: number) => void;
}

export function NotesPanel({ lessonId, getCurrentTime, onSeek }: NotesPanelProps) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<Note[]>(`/api/lessons/${lessonId}/notes`)
      .then(setNotes)
      .catch(() => setNotes([]));
  }, [lessonId]);

  async function handleAddNote(e: React.FormEvent) {
    e.preventDefault();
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

  async function handleDelete(noteId: string) {
    await apiFetch(`/api/lessons/notes/${noteId}`, { method: "DELETE" });
    setNotes((prev) => prev.filter((n) => n.id !== noteId));
  }

  return (
    <div className="space-y-5">
      <form onSubmit={handleAddNote} className="space-y-3">
        <label htmlFor="lesson-note-input" className="sr-only">
          Nova anotação
        </label>
        <textarea
          id="lesson-note-input"
          rows={3}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Escreva sua anotação. O segundo atual do vídeo será capturado automaticamente."
          className="field-input !min-h-[84px] py-2.5"
        />
        <div className="flex justify-end">
          <button type="submit" disabled={saving || !content.trim()} className="btn-primary !min-h-[36px] text-xs">
            <Plus className="h-3.5 w-3.5" />
            Salvar anotação
          </button>
        </div>
      </form>

      {notes.length === 0 ? (
        <p className="py-6 text-center text-xs text-[var(--p-muted)]">
          Nenhuma anotação registrada nesta aula.
        </p>
      ) : (
        <div className="divide-y divide-[var(--p-border)] rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]">
          {notes.map((note) => (
            <div key={note.id} className="group flex items-start gap-3.5 p-3.5">
              <button
                onClick={() => onSeek(note.timestamp_seconds)}
                className="font-mono-num mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-2 py-0.5 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/20"
                title="Ir para este momento do vídeo"
              >
                <Clock className="h-3 w-3" />
                {formatDuration(note.timestamp_seconds)}
              </button>
              <p className="flex-1 whitespace-pre-wrap text-sm leading-relaxed text-white/90">
                {note.content}
              </p>
              <button
                onClick={() => handleDelete(note.id)}
                aria-label="Excluir anotação"
                className="text-[var(--p-muted)] opacity-0 transition hover:text-red-400 group-hover:opacity-100 focus:opacity-100"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
