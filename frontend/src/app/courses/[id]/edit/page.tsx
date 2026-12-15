"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Eye, EyeOff, Image as ImageIcon, Link2, Plus, Save, Trash2, Upload } from "lucide-react";
import { API_BASE, apiFetch, CourseDetail, getToken, mediaUrl, Tag } from "@/lib/api";
import { CoverImagePicker } from "@/components/CoverImagePicker";
import { useAuth } from "@/components/AuthProvider";

export default function EditCoursePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [newModuleTitle, setNewModuleTitle] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [coverUrlInput, setCoverUrlInput] = useState("");

  const loadData = useCallback(async () => {
    const [c, tags] = await Promise.all([
      apiFetch<CourseDetail>(`/api/courses/${params.id}?include_hidden=true`),
      apiFetch<Tag[]>("/api/courses/tags"),
    ]);
    setCourse(c);
    setAllTags(tags);
    setTitle(c.title);
    setDescription(c.description || "");
    setSelectedTagIds(c.tags.map((t) => t.id));
  }, [params.id]);

  useEffect(() => {
    if (user?.role === "ADMIN") {
      loadData();
    }
  }, [user, loadData]);

  async function handleSaveCourse(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch(`/api/courses/${params.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        title,
        description,
        tag_ids: selectedTagIds,
      }),
    });
    setStatusMsg("Alterações salvas.");
    setTimeout(() => setStatusMsg(null), 2500);
  }

  async function handleAddModule(e: React.FormEvent) {
    e.preventDefault();
    if (!newModuleTitle.trim()) return;
    await apiFetch(`/api/courses/${params.id}/modules`, {
      method: "POST",
      body: JSON.stringify({ title: newModuleTitle.trim() }),
    });
    setNewModuleTitle("");
    await loadData();
  }

  async function handleRenameModule(moduleId: string, newTitle: string) {
    if (!newTitle.trim()) return;
    await apiFetch(`/api/courses/modules/${moduleId}`, {
      method: "PATCH",
      body: JSON.stringify({ title: newTitle.trim() }),
    });
    await loadData();
  }

  async function handleUpdateLesson(
    lessonId: string,
    patch: { title?: string; lesson_code?: string; module_id?: string; is_hidden?: boolean }
  ) {
    await apiFetch(`/api/lessons/${lessonId}`, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    await loadData();
  }

  async function handleCoverUrlApply() {
    if (!course || !coverUrlInput.trim()) return;
    setUploadingCover(true);
    setStatusMsg(null);
    try {
      await apiFetch(`/api/courses/${course.id}/cover-url`, {
        method: "POST",
        body: JSON.stringify({ url: coverUrlInput.trim() }),
      });
      setCoverUrlInput("");
      await loadData();
      setStatusMsg("Capa do curso atualizada.");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Erro ao baixar imagem da URL.");
    } finally {
      setUploadingCover(false);
    }
  }

  async function handleDeleteCourse() {
    if (!confirm("Excluir este curso da plataforma? O grupo original no Telegram não será alterado.")) {
      return;
    }
    await apiFetch(`/api/courses/${params.id}`, { method: "DELETE" });
    router.replace("/");
  }

  async function handleCoverUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingCover(true);
    setStatusMsg(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const token = getToken();
      const res = await fetch(`${API_BASE}/api/courses/${params.id}/cover`, {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.detail || "Erro ao enviar capa");
      }
      await loadData();
      setStatusMsg("Capa atualizada.");
      setTimeout(() => setStatusMsg(null), 2500);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Erro ao enviar capa.");
    } finally {
      setUploadingCover(false);
      e.target.value = "";
    }
  }

  if (user && user.role !== "ADMIN") {
    return <p className="p-8 text-center text-sm text-[var(--p-muted)]">Acesso restrito a administradores.</p>;
  }

  if (!course) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--p-accent)] border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1040px] space-y-8 px-5 py-8 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--p-border)] pb-5">
        <div className="flex items-center gap-3">
          <Link href={`/courses/${course.id}`} className="btn-secondary !min-h-[36px] text-xs">
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar ao player
          </Link>
          <h1 className="text-xl font-medium text-white">Editar curso</h1>
        </div>
        <button
          onClick={handleDeleteCourse}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-red-400/30 bg-red-500/10 px-3 text-xs font-medium text-red-300 transition hover:bg-red-500/20"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Excluir curso
        </button>
      </div>

      <form onSubmit={handleSaveCourse} className="surface-card space-y-5 p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative aspect-video w-full overflow-hidden rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] sm:w-56 shrink-0">
            {mediaUrl(course.cover_url) ? (
              <img
                src={mediaUrl(course.cover_url)!}
                alt={`Capa de ${course.title}`}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[var(--p-muted)]">
                <ImageIcon className="h-6 w-6" />
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-white">Capa do curso</p>
                <p className="text-xs text-[var(--p-muted)]">
                  Busque uma imagem abaixo ou envie um arquivo do computador (JPG, PNG ou WebP).
                </p>
              </div>
              <label className="btn-secondary !min-h-[34px] inline-flex shrink-0 cursor-pointer text-xs">
                <Upload className="h-3.5 w-3.5" />
                {uploadingCover ? "Enviando..." : "Enviar arquivo"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleCoverUpload}
                  disabled={uploadingCover}
                  className="sr-only"
                />
              </label>
            </div>

            <CoverImagePicker
              initialQuery={title || course.title}
              selectedUrl={coverUrlInput}
              onSelectUrl={setCoverUrlInput}
              disabled={uploadingCover}
              columns={5}
            />

            {coverUrlInput.trim().startsWith("http") && (
              <button
                type="button"
                onClick={handleCoverUrlApply}
                disabled={uploadingCover}
                className="btn-primary !min-h-[34px] text-xs"
              >
                <Link2 className="h-3.5 w-3.5" />
                {uploadingCover ? "Aplicando capa..." : "Aplicar imagem selecionada"}
              </button>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="course-title" className="mb-1.5 block text-xs font-medium text-white/80">
            Título do curso
          </label>
          <input
            id="course-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="field-input"
          />
        </div>

        <div>
          <label htmlFor="course-desc" className="mb-1.5 block text-xs font-medium text-white/80">
            Descrição
          </label>
          <textarea
            id="course-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="field-input !min-h-[84px] py-2.5"
          />
        </div>

        {allTags.length > 0 && (
          <div>
            <span className="mb-2 block text-xs font-medium text-white/80">Tags</span>
            <div className="flex flex-wrap gap-2">
              {allTags.map((t) => {
                const active = selectedTagIds.includes(t.id);
                return (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() =>
                      setSelectedTagIds((prev) =>
                        active ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                      )
                    }
                    className={`min-h-[32px] rounded-[6px] border px-3 text-xs font-medium transition ${
                      active
                        ? "border-[var(--p-accent)] bg-[var(--p-accent)]/15 text-[var(--p-accent)]"
                        : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
                    }`}
                  >
                    {t.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-2">
          <span className="text-xs text-[var(--p-accent)]">{statusMsg || ""}</span>
          <button type="submit" className="btn-primary !min-h-[38px] text-xs">
            <Save className="h-3.5 w-3.5" />
            Salvar alterações
          </button>
        </div>
      </form>

      <form onSubmit={handleAddModule} className="flex gap-2.5">
        <input
          type="text"
          value={newModuleTitle}
          onChange={(e) => setNewModuleTitle(e.target.value)}
          placeholder="Nome de um novo módulo..."
          className="field-input"
        />
        <button type="submit" className="btn-secondary shrink-0">
          <Plus className="h-4 w-4" />
          Adicionar módulo
        </button>
      </form>

      <div className="space-y-4">
        {course.modules.map((mod) => (
          <div key={mod.id} className="surface-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-[var(--p-border)] bg-white/[0.02] px-4 py-3">
              <input
                type="text"
                aria-label="Nome do módulo"
                defaultValue={mod.title}
                onBlur={(e) => {
                  if (e.target.value !== mod.title) handleRenameModule(mod.id, e.target.value);
                }}
                className="w-full max-w-md rounded-[6px] border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-white hover:border-[var(--p-border)] focus:border-[var(--p-accent)] focus:bg-[var(--p-bg)] focus:outline-none"
              />
              <span className="font-mono-num text-xs text-[var(--p-muted)]">{mod.lessons.length} aulas</span>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {mod.lessons.map((lesson) => (
                <div
                  key={lesson.id}
                  className={`flex flex-wrap items-center gap-2 px-4 py-2.5 text-xs ${
                    lesson.is_hidden ? "opacity-40" : ""
                  }`}
                >
                  <input
                    type="text"
                    aria-label="Código da aula"
                    defaultValue={lesson.lesson_code || ""}
                    placeholder="#01"
                    onBlur={(e) => {
                      if (e.target.value !== (lesson.lesson_code || "")) {
                        handleUpdateLesson(lesson.id, { lesson_code: e.target.value });
                      }
                    }}
                    className="font-mono-num w-20 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2.5 py-1.5 text-[var(--p-accent)] outline-none focus:border-[var(--p-accent)]"
                  />
                  <input
                    type="text"
                    aria-label="Título da aula"
                    defaultValue={lesson.title}
                    onBlur={(e) => {
                      if (e.target.value !== lesson.title) {
                        handleUpdateLesson(lesson.id, { title: e.target.value });
                      }
                    }}
                    className="min-w-[200px] flex-1 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-3 py-1.5 text-white outline-none focus:border-[var(--p-accent)]"
                  />
                  <select
                    aria-label="Módulo da aula"
                    value={lesson.module_id || ""}
                    onChange={(e) => handleUpdateLesson(lesson.id, { module_id: e.target.value })}
                    className="rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2.5 py-1.5 text-white/90 outline-none focus:border-[var(--p-accent)]"
                  >
                    {course.modules.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => handleUpdateLesson(lesson.id, { is_hidden: !lesson.is_hidden })}
                    aria-label={lesson.is_hidden ? "Exibir aula" : "Ocultar aula"}
                    className="btn-secondary !min-h-[34px] !px-2.5"
                  >
                    {lesson.is_hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
