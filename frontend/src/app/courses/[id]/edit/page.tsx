"use client";

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { API_BASE, apiFetch, CourseDetail, getToken, Lesson, mediaUrl, Tag, User } from "@/lib/api";
import {
  AccessMode,
  AccessSelector,
  accessModeToPayload,
  accessStateToMode,
} from "@/components/AccessSelector";
import { ConfirmModal } from "@/components/ConfirmModal";
import { CoverImagePicker } from "@/components/CoverImagePicker";
import { useAuth } from "@/components/AuthProvider";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { clearViewCache } from "@/lib/viewCache";

interface LessonDraft {
  lesson_code: string;
  title: string;
  module_id: string;
  is_hidden: boolean;
}

const EDIT_LARGE_COURSE_THRESHOLD = 80;
const EDIT_MODULE_PAGE_SIZE = 50;

const EditLessonRow = memo(function EditLessonRow({
  lesson,
  fallbackModuleId,
  draft,
  moduleOptions,
  onUpdate,
}: {
  lesson: Lesson;
  fallbackModuleId: string;
  draft: LessonDraft | undefined;
  moduleOptions: Array<{ id: string; title: string }>;
  onUpdate: (lesson: Lesson, fallbackModuleId: string, patch: Partial<LessonDraft>) => void;
}) {
  const current: LessonDraft = draft ?? {
    lesson_code: lesson.lesson_code || "",
    title: lesson.title,
    module_id: lesson.module_id || fallbackModuleId,
    is_hidden: lesson.is_hidden,
  };

  return (
    <div
      className={`flex flex-wrap items-center gap-2 px-3 py-2.5 text-xs sm:px-4 ${
        current.is_hidden ? "opacity-40" : ""
      }`}
    >
      <input
        type="text"
        aria-label="Código da aula"
        value={current.lesson_code}
        placeholder="#01"
        onChange={(e) =>
          onUpdate(lesson, fallbackModuleId, { lesson_code: e.target.value })
        }
        className="font-mono-num w-20 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2.5 py-1.5 text-[var(--p-accent)] outline-none focus:border-[var(--p-accent)]"
      />
      <input
        type="text"
        aria-label="Título da aula"
        value={current.title}
        onChange={(e) => onUpdate(lesson, fallbackModuleId, { title: e.target.value })}
        className="min-w-[160px] flex-1 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-3 py-1.5 text-white outline-none focus:border-[var(--p-accent)]"
      />
      {moduleOptions.length > 1 && (
        <select
          aria-label="Módulo da aula"
          value={current.module_id}
          onChange={(e) =>
            onUpdate(lesson, fallbackModuleId, { module_id: e.target.value })
          }
          className="w-full max-w-full shrink-0 truncate rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] pl-2.5 pr-8 py-1.5 text-white/90 outline-none focus:border-[var(--p-accent)] sm:w-44"
        >
          {moduleOptions.map((m) => (
            <option key={m.id} value={m.id}>
              {m.title}
            </option>
          ))}
        </select>
      )}
      <button
        type="button"
        onClick={() =>
          onUpdate(lesson, fallbackModuleId, { is_hidden: !current.is_hidden })
        }
        aria-label={current.is_hidden ? "Exibir aula" : "Ocultar aula"}
        title={current.is_hidden ? "Exibir aula" : "Ocultar aula"}
        className="btn-secondary !min-h-[34px] !px-2.5 cursor-pointer"
      >
        {current.is_hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
});

export default function EditCoursePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const showEditSpinner = useDelayedLoading(!course, 160);
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [members, setMembers] = useState<User[]>([]);

  // Draft state for course fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [accessMode, setAccessMode] = useState<AccessMode>("private");
  const [allowedUserIds, setAllowedUserIds] = useState<string[]>([]);

  // Draft state for modules & lessons (lessonDrafts is sparse: only modified lessons are stored)
  const [moduleTitles, setModuleTitles] = useState<Record<string, string>>({});
  const [lessonDrafts, setLessonDrafts] = useState<Record<string, LessonDraft>>({});
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  const [moduleVisibleLimits, setModuleVisibleLimits] = useState<Record<string, number>>({});
  const [lessonQuery, setLessonQuery] = useState("");
  const deferredLessonQuery = useDeferredValue(lessonQuery);

  const [newModuleTitle, setNewModuleTitle] = useState("");
  const [savingAll, setSavingAll] = useState(false);
  const [togglingArchive, setTogglingArchive] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingCourse, setDeletingCourse] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [coverUrlInput, setCoverUrlInput] = useState("");
  const [pendingCoverFile, setPendingCoverFile] = useState<File | null>(null);
  const [pendingCoverPreview, setPendingCoverPreview] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (pendingCoverPreview) URL.revokeObjectURL(pendingCoverPreview);
    };
  }, [pendingCoverPreview]);

  const clearPendingCover = useCallback(() => {
    setCoverUrlInput("");
    setPendingCoverFile(null);
    setPendingCoverPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
  }, []);

  const syncDraftsFromCourse = useCallback((c: CourseDetail) => {
    setTitle(c.title);
    setDescription(c.description || "");
    setSelectedTagIds(c.tags.map((t) => t.id));
    setAccessMode(accessStateToMode(c.is_restricted, c.allowed_user_ids));
    setAllowedUserIds(c.allowed_user_ids || []);

    const modMap: Record<string, string> = {};
    let totalLessons = 0;
    for (const mod of c.modules) {
      modMap[mod.id] = mod.title;
      totalLessons += mod.lessons.length;
    }
    setModuleTitles(modMap);
    setLessonDrafts({});
    setModuleVisibleLimits({});

    const nextExpanded: Record<string, boolean> = {};
    const expandByDefault = totalLessons <= EDIT_LARGE_COURSE_THRESHOLD || c.modules.length === 1;
    for (const mod of c.modules) {
      nextExpanded[mod.id] = expandByDefault;
    }
    setExpandedModules(nextExpanded);
    clearPendingCover();
  }, [clearPendingCover]);

  const loadData = useCallback(async () => {
    const [c, tags, users] = await Promise.all([
      apiFetch<CourseDetail>(`/api/courses/${params.id}?include_hidden=true`),
      apiFetch<Tag[]>("/api/courses/tags"),
      apiFetch<User[]>("/api/auth/users"),
    ]);
    setCourse(c);
    setAllTags(tags);
    setMembers(users.filter((u) => u.role !== "ADMIN"));
    syncDraftsFromCourse(c);
  }, [params.id, syncDraftsFromCourse]);

  useEffect(() => {
    if (user?.role === "ADMIN") {
      loadData();
    }
  }, [user, loadData]);

  const lessonsById = useMemo(() => {
    const map = new Map<string, { lesson: Lesson; modId: string }>();
    if (!course) return map;
    for (const mod of course.modules) {
      for (const l of mod.lessons) {
        map.set(l.id, { lesson: l, modId: mod.id });
      }
    }
    return map;
  }, [course]);

  const moduleOptions = useMemo(() => {
    if (!course) return [];
    return course.modules.map((m) => ({
      id: m.id,
      title: moduleTitles[m.id] ?? m.title,
    }));
  }, [course, moduleTitles]);

  const filteredModules = useMemo(() => {
    if (!course) return [];
    const term = deferredLessonQuery.trim().toLowerCase();
    if (!term) return course.modules;
    return course.modules
      .map((mod) => {
        const modTitle = (moduleTitles[mod.id] ?? mod.title).toLowerCase();
        const modMatches = modTitle.includes(term);
        const lessons = modMatches
          ? mod.lessons
          : mod.lessons.filter((l) => {
              const d = lessonDrafts[l.id];
              const code = d ? d.lesson_code : l.lesson_code || "";
              const lTitle = d ? d.title : l.title;
              return `${code} ${lTitle}`.toLowerCase().includes(term);
            });
        return { ...mod, lessons };
      })
      .filter((mod) => mod.lessons.length > 0);
  }, [course, deferredLessonQuery, moduleTitles, lessonDrafts]);

  // Compute exact diff against persisted course in O(edited) instead of O(all lessons)
  const diff = useMemo(() => {
    if (!course) {
      return {
        courseChanged: false,
        coverChanged: false,
        changedModules: [] as Array<{ id: string; title: string }>,
        changedLessons: [] as Array<{ id: string; patch: Partial<LessonDraft> }>,
        totalChanges: 0,
      };
    }

    const origTags = [...course.tags.map((t) => t.id)].sort().join(",");
    const currTags = [...selectedTagIds].sort().join(",");
    const origMode = accessStateToMode(course.is_restricted, course.allowed_user_ids);
    const origAllowed = [...(course.allowed_user_ids || [])].sort().join(",");
    const currAllowed = [...(accessMode === "selected" ? allowedUserIds : [])].sort().join(",");

    const courseChanged =
      title.trim() !== course.title ||
      description !== (course.description || "") ||
      origTags !== currTags ||
      origMode !== accessMode ||
      (accessMode === "selected" && origAllowed !== currAllowed);

    const coverChanged = Boolean(pendingCoverFile || coverUrlInput.trim().startsWith("http"));

    const changedModules: Array<{ id: string; title: string }> = [];
    for (const mod of course.modules) {
      const draftModTitle = (moduleTitles[mod.id] ?? mod.title).trim();
      if (draftModTitle && draftModTitle !== mod.title) {
        changedModules.push({ id: mod.id, title: draftModTitle });
      }
    }

    const changedLessons: Array<{ id: string; patch: Partial<LessonDraft> }> = [];
    for (const [lessonId, d] of Object.entries(lessonDrafts)) {
      const entry = lessonsById.get(lessonId);
      if (!entry) continue;
      const { lesson: l, modId } = entry;
      const patch: Partial<LessonDraft> = {};
      if (d.lesson_code !== (l.lesson_code || "")) patch.lesson_code = d.lesson_code;
      if (d.title.trim() && d.title.trim() !== l.title) patch.title = d.title.trim();
      if (d.module_id !== (l.module_id || modId)) patch.module_id = d.module_id;
      if (d.is_hidden !== l.is_hidden) patch.is_hidden = d.is_hidden;
      if (Object.keys(patch).length > 0) {
        changedLessons.push({ id: lessonId, patch });
      }
    }

    const totalChanges =
      (courseChanged ? 1 : 0) +
      (coverChanged ? 1 : 0) +
      changedModules.length +
      changedLessons.length;

    return { courseChanged, coverChanged, changedModules, changedLessons, totalChanges };
  }, [
    course,
    lessonsById,
    title,
    description,
    selectedTagIds,
    accessMode,
    allowedUserIds,
    moduleTitles,
    lessonDrafts,
    pendingCoverFile,
    coverUrlInput,
  ]);

  useEffect(() => {
    if (diff.totalChanges === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [diff.totalChanges]);

  function handleBack() {
    if (diff.totalChanges > 0) {
      setConfirmLeaveOpen(true);
      return;
    }
    router.back();
  }

  function handleDiscardAll() {
    if (!course) return;
    syncDraftsFromCourse(course);
    setStatusMsg("Alterações descartadas.");
    setTimeout(() => setStatusMsg(null), 2000);
  }

  async function handleSaveAll(e?: React.FormEvent) {
    e?.preventDefault();
    if (!course || diff.totalChanges === 0) return;
    setSavingAll(true);
    setStatusMsg(null);
    try {
      const tasks: Promise<unknown>[] = [];

      if (diff.coverChanged) {
        if (pendingCoverFile) {
          tasks.push(
            (async () => {
              const formData = new FormData();
              formData.append("file", pendingCoverFile);
              const token = getToken();
              const res = await fetch(`${API_BASE}/api/courses/${params.id}/cover`, {
                method: "POST",
                credentials: "include",
                headers: token ? { Authorization: `Bearer ${token}` } : {},
                body: formData,
              });
              if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err?.detail || "Erro ao enviar capa");
              }
            })()
          );
        } else if (coverUrlInput.trim().startsWith("http")) {
          tasks.push(
            apiFetch(`/api/courses/${course.id}/cover-url`, {
              method: "POST",
              body: JSON.stringify({ url: coverUrlInput.trim() }),
            })
          );
        }
      }

      if (diff.courseChanged) {
        tasks.push(
          apiFetch(`/api/courses/${params.id}`, {
            method: "PATCH",
            body: JSON.stringify({
              title: title.trim() || course.title,
              description,
              tag_ids: selectedTagIds,
              ...accessModeToPayload(accessMode, allowedUserIds),
            }),
          })
        );
      }

      for (const m of diff.changedModules) {
        tasks.push(
          apiFetch(`/api/courses/modules/${m.id}`, {
            method: "PATCH",
            body: JSON.stringify({ title: m.title }),
          })
        );
      }

      for (const l of diff.changedLessons) {
        tasks.push(
          apiFetch(`/api/lessons/${l.id}`, {
            method: "PATCH",
            body: JSON.stringify(l.patch),
          })
        );
      }

      await Promise.all(tasks);
      clearViewCache();
      await loadData();
      setStatusMsg("Todas as alterações foram salvas.");
      setTimeout(() => setStatusMsg(null), 2500);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Erro ao salvar alterações.");
    } finally {
      setSavingAll(false);
    }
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

  const updateLessonDraft = useCallback(
    (lesson: Lesson, fallbackModuleId: string, patch: Partial<LessonDraft>) => {
      setLessonDrafts((prev) => {
        const base: LessonDraft = prev[lesson.id] ?? {
          lesson_code: lesson.lesson_code || "",
          title: lesson.title,
          module_id: lesson.module_id || fallbackModuleId,
          is_hidden: lesson.is_hidden,
        };
        const next: LessonDraft = { ...base, ...patch };
        const isClean =
          next.lesson_code === (lesson.lesson_code || "") &&
          next.title === lesson.title &&
          next.module_id === (lesson.module_id || fallbackModuleId) &&
          next.is_hidden === lesson.is_hidden;
        if (isClean) {
          if (!(lesson.id in prev)) return prev;
          const copy = { ...prev };
          delete copy[lesson.id];
          return copy;
        }
        return { ...prev, [lesson.id]: next };
      });
    },
    []
  );

  function handleCoverFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverUrlInput("");
    setPendingCoverFile(file);
    setPendingCoverPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    e.target.value = "";
  }

  function handleCoverUrlSelect(url: string) {
    setPendingCoverFile(null);
    setPendingCoverPreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCoverUrlInput(url);
  }

  async function handleToggleArchive() {
    if (!course || togglingArchive) return;
    setTogglingArchive(true);
    setStatusMsg(null);
    try {
      const nextArchived = !Boolean(course.is_archived);
      await apiFetch(`/api/courses/${params.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_archived: nextArchived }),
      });
      clearViewCache();
      await loadData();
      setStatusMsg(
        nextArchived
          ? "Curso arquivado. Ele foi ocultado do catálogo, mas suas anotações e flashcards continuam ativos."
          : "Curso restaurado para o catálogo principal."
      );
      setTimeout(() => setStatusMsg(null), 3500);
    } finally {
      setTogglingArchive(false);
    }
  }

  async function handleConfirmDeleteCourse() {
    setDeletingCourse(true);
    try {
      await apiFetch(`/api/courses/${params.id}`, { method: "DELETE" });
      clearViewCache();
      router.replace("/");
    } finally {
      setDeletingCourse(false);
    }
  }

  if (user && user.role !== "ADMIN") {
    return <p className="p-8 text-center text-sm text-[var(--p-muted)]">Acesso restrito a administradores.</p>;
  }

  if (!course) {
    return (
      <div className="flex min-h-[60vh] w-full items-center justify-center">
        {showEditSpinner && (
          <div className="content-reveal h-5 w-5 animate-spin rounded-full border-2 border-[var(--p-accent)] border-t-transparent" />
        )}
      </div>
    );
  }

  return (
    <div className="content-reveal mx-auto w-full max-w-[1040px] space-y-6 px-4 py-6 pb-28 sm:space-y-8 sm:px-8 sm:py-8 sm:pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--p-border)] pb-5">
        <div className="min-w-0 space-y-1.5">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 text-xs text-[var(--p-muted)] transition hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-medium text-white sm:text-2xl">Editar curso</h1>
            {course.is_archived && (
              <span className="inline-flex items-center gap-1 rounded-[5px] border border-white/15 bg-white/10 px-2 py-0.5 text-[11px] font-medium text-white/80">
                <Archive className="h-3 w-3" />
                Arquivado
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/courses/${course.id}`} className="btn-secondary !min-h-[36px] text-xs">
            <ExternalLink className="h-3.5 w-3.5" />
            Abrir curso
          </Link>
          <button
            type="button"
            disabled={togglingArchive}
            onClick={handleToggleArchive}
            title={
              course.is_archived
                ? "Restaurar curso para o catálogo"
                : "Oculta do catálogo mantendo anotações e flashcards ativos"
            }
            className="btn-secondary !min-h-[36px] text-xs"
          >
            {course.is_archived ? (
              <>
                <ArchiveRestore className="h-3.5 w-3.5 text-[var(--p-accent)]" />
                Desarquivar
              </>
            ) : (
              <>
                <Archive className="h-3.5 w-3.5" />
                Arquivar curso
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setConfirmDeleteOpen(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border border-red-400/30 bg-red-500/10 px-3 text-xs font-medium text-red-300 transition hover:bg-red-500/20 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Excluir curso
          </button>
        </div>
      </div>

      {statusMsg && (
        <p className="rounded-[8px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-4 py-2.5 text-xs text-[var(--p-accent)]">
          {statusMsg}
        </p>
      )}

      <form onSubmit={handleSaveAll} className="surface-card space-y-5 p-4 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative aspect-video w-full overflow-hidden rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] sm:w-56 shrink-0">
            {pendingCoverPreview || (coverUrlInput.trim().startsWith("http") ? coverUrlInput.trim() : null) || mediaUrl(course.cover_url) ? (
              <img
                src={
                  pendingCoverPreview ||
                  (coverUrlInput.trim().startsWith("http") ? coverUrlInput.trim() : mediaUrl(course.cover_url)!)
                }
                alt={`Capa de ${course.title}`}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-[var(--p-muted)]">
                <ImageIcon className="h-6 w-6" />
              </div>
            )}
            {diff.coverChanged && (
              <span className="font-mono-num absolute left-2 top-2 rounded-[5px] bg-[var(--p-accent)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--p-accent-ink)]">
                Prévia
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-white">Capa do curso</p>
                <p className="text-xs text-[var(--p-muted)]">
                  Busque uma imagem abaixo ou selecione um arquivo do computador (JPG, PNG ou WebP). Clique em Salvar alterações para aplicar.
                </p>
              </div>
              <label className="btn-secondary !min-h-[34px] inline-flex shrink-0 cursor-pointer text-xs">
                <Upload className="h-3.5 w-3.5" />
                Escolher arquivo
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleCoverFileSelect}
                  disabled={savingAll}
                  className="sr-only"
                />
              </label>
            </div>

            <CoverImagePicker
              initialQuery={title || course.title}
              selectedUrl={coverUrlInput}
              onSelectUrl={handleCoverUrlSelect}
              disabled={savingAll}
              columns={5}
            />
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
                    className={`min-h-[32px] rounded-[6px] border px-3 text-xs font-medium transition cursor-pointer ${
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

        <div className="space-y-3 rounded-[10px] border border-[var(--p-border)] bg-[var(--p-bg)]/60 p-4">
          <div>
            <span className="block text-xs font-medium text-white">Controle de acesso</span>
            <span className="text-xs text-[var(--p-muted)]">
              Administradores sempre têm acesso a todos os cursos.
            </span>
          </div>
          <AccessSelector
            mode={accessMode}
            onModeChange={setAccessMode}
            selectedUserIds={allowedUserIds}
            onToggleUser={(id) =>
              setAllowedUserIds((prev) =>
                prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
              )
            }
            members={members}
          />
        </div>
      </form>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <form onSubmit={handleAddModule} className="flex flex-1 flex-col gap-2.5 sm:flex-row">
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

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--p-muted)]" />
            <input
              type="search"
              aria-label="Filtrar aulas para edição"
              value={lessonQuery}
              onChange={(e) => setLessonQuery(e.target.value)}
              placeholder="Buscar aula ou código..."
              className="field-input !pl-8 !pr-8 text-xs"
            />
            {lessonQuery && (
              <button
                type="button"
                onClick={() => setLessonQuery("")}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--p-muted)] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {filteredModules.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const allExpanded = filteredModules.every((m) => !!expandedModules[m.id]);
                const next: Record<string, boolean> = { ...expandedModules };
                for (const m of filteredModules) {
                  next[m.id] = !allExpanded;
                }
                setExpandedModules(next);
              }}
              className="btn-secondary shrink-0 text-xs"
            >
              {filteredModules.every((m) => !!expandedModules[m.id])
                ? "Recolher todos"
                : "Expandir todos"}
            </button>
          )}
        </div>
      </div>

      <div className="space-y-4">
        {filteredModules.length === 0 ? (
          <div className="surface-card py-12 text-center text-xs text-[var(--p-muted)]">
            Nenhuma aula encontrada para &ldquo;{lessonQuery}&rdquo;.
          </div>
        ) : (
          filteredModules.map((mod) => {
            const isOpen = !!expandedModules[mod.id] || deferredLessonQuery.trim().length > 0;
            const visibleLimit = moduleVisibleLimits[mod.id] ?? EDIT_MODULE_PAGE_SIZE;
            const visibleLessons =
              mod.lessons.length > visibleLimit ? mod.lessons.slice(0, visibleLimit) : mod.lessons;
            const remaining = mod.lessons.length - visibleLessons.length;

            return (
              <div key={mod.id} className="surface-card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--p-border)] bg-white/[0.02] px-4 py-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-label={isOpen ? "Recolher módulo" : "Expandir módulo"}
                      onClick={() =>
                        setExpandedModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }))
                      }
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
                    >
                      <ChevronDown
                        className={`h-4 w-4 transition-transform duration-200 ${
                          isOpen ? "rotate-0" : "-rotate-90"
                        }`}
                      />
                    </button>
                    <input
                      type="text"
                      aria-label="Nome do módulo"
                      value={moduleTitles[mod.id] ?? mod.title}
                      onChange={(e) =>
                        setModuleTitles((prev) => ({ ...prev, [mod.id]: e.target.value }))
                      }
                      className="min-w-0 flex-1 max-w-md rounded-[6px] border border-transparent bg-transparent px-2 py-1 text-sm font-medium text-white hover:border-[var(--p-border)] focus:border-[var(--p-accent)] focus:bg-[var(--p-bg)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }))
                    }
                    className="font-mono-num shrink-0 text-xs text-[var(--p-muted)] hover:text-white cursor-pointer"
                  >
                    {mod.lessons.length} {mod.lessons.length === 1 ? "aula" : "aulas"}
                  </button>
                </div>

                {isOpen && (
                  <div className="divide-y divide-white/[0.06]">
                    {visibleLessons.map((lesson) => (
                      <EditLessonRow
                        key={lesson.id}
                        lesson={lesson}
                        fallbackModuleId={mod.id}
                        draft={lessonDrafts[lesson.id]}
                        moduleOptions={moduleOptions}
                        onUpdate={updateLessonDraft}
                      />
                    ))}

                    {remaining > 0 && (
                      <div className="flex flex-wrap items-center justify-center gap-2 bg-white/[0.01] px-4 py-3">
                        <span className="font-mono-num text-xs text-[var(--p-muted)]">
                          Mostrando {visibleLessons.length} de {mod.lessons.length} aulas
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setModuleVisibleLimits((prev) => ({
                              ...prev,
                              [mod.id]: (prev[mod.id] ?? EDIT_MODULE_PAGE_SIZE) + EDIT_MODULE_PAGE_SIZE,
                            }))
                          }
                          className="btn-secondary !min-h-[32px] text-xs"
                        >
                          Carregar mais {Math.min(EDIT_MODULE_PAGE_SIZE, remaining)}
                        </button>
                        {remaining > EDIT_MODULE_PAGE_SIZE && (
                          <button
                            type="button"
                            onClick={() =>
                              setModuleVisibleLimits((prev) => ({
                                ...prev,
                                [mod.id]: (prev[mod.id] ?? EDIT_MODULE_PAGE_SIZE) + 250,
                              }))
                            }
                            className="btn-secondary !min-h-[32px] text-xs"
                          >
                            +{Math.min(250, remaining)} aulas
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Sticky save/discard bar when there are unsaved changes */}
      {diff.totalChanges > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-40 mx-auto max-w-[1040px] px-4 sm:px-8 md:bottom-4">
          <div className="surface-card flex flex-wrap items-center justify-between gap-3 border-[var(--p-accent)]/40 bg-[#141414]/95 px-4 py-3 shadow-2xl backdrop-blur-md sm:px-5 sm:py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-[var(--p-accent)]" />
              <p className="text-xs font-medium text-white">
                {diff.totalChanges === 1
                  ? "1 alteração não salva"
                  : `${diff.totalChanges} alterações não salvas`}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDiscardAll}
                disabled={savingAll}
                className="btn-secondary !min-h-[36px] text-xs cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Desfazer
              </button>
              <button
                type="button"
                onClick={() => handleSaveAll()}
                disabled={savingAll}
                className="btn-primary !min-h-[36px] text-xs cursor-pointer"
              >
                {savingAll ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Save className="h-3.5 w-3.5" />
                    Salvar alterações
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteOpen}
        tone="danger"
        busy={deletingCourse || togglingArchive}
        title="Excluir curso permanentemente?"
        description={
          <>
            O curso <strong className="text-white">{course.title}</strong> será removido da plataforma
            junto com progresso, anotações e flashcards vinculados.
            {!course.is_archived && (
              <span className="mt-1.5 block text-white/75">
                Quer apenas ocultar do catálogo mantendo suas anotações e revisões? Use{" "}
                <strong className="text-[var(--p-accent)]">Arquivar curso</strong>.
              </span>
            )}
          </>
        }
        confirmLabel={deletingCourse ? "Excluindo..." : "Excluir curso"}
        secondaryAction={
          !course.is_archived
            ? {
                label: togglingArchive ? "Arquivando..." : "Arquivar curso",
                icon: <Archive className="h-3.5 w-3.5" />,
                onClick: async () => {
                  await handleToggleArchive();
                  setConfirmDeleteOpen(false);
                },
              }
            : undefined
        }
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={handleConfirmDeleteCourse}
      />

      <ConfirmModal
        open={confirmLeaveOpen}
        tone="warning"
        title="Descartar alterações não salvas?"
        description="Você tem alterações pendentes neste curso. Se sair agora, elas serão perdidas."
        confirmLabel="Sair e descartar"
        cancelLabel="Continuar editando"
        onCancel={() => setConfirmLeaveOpen(false)}
        onConfirm={() => {
          setConfirmLeaveOpen(false);
          router.back();
        }}
      />
    </div>
  );
}
