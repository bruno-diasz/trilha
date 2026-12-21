"use client";

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Loader2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Upload,
  Wand2,
  X,
} from "lucide-react";
import { API_BASE, apiFetch, CourseDetail, getToken, Lesson, mediaUrl, Tag, User } from "@/lib/api";
import {
  AccessMode,
  AccessSelector,
  accessModeToPayload,
  accessStateToMode,
} from "@/components/AccessSelector";
import { AnimatedModal } from "@/components/AnimatedModal";
import { ConfirmModal } from "@/components/ConfirmModal";
import { CoverImagePicker } from "@/components/CoverImagePicker";
import { LazyMount, LoadMoreSentinel } from "@/components/LazyMount";
import { SlidingTabs } from "@/components/SlidingTabs";
import { useAuth } from "@/components/AuthProvider";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { clearViewCache } from "@/lib/viewCache";

interface LessonDraft {
  lesson_code: string;
  title: string;
  module_id: string;
  is_hidden: boolean;
}

const EDIT_MODULE_PAGE_SIZE = 50;
const EDIT_ROW_PX = 55;

type BulkRenameMode = "replace" | "add_prefix" | "add_suffix";
type BulkMatchPosition = "anywhere" | "prefix" | "suffix";

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function computeRenamedTitle(
  title: string,
  opts: {
    mode: BulkRenameMode;
    find: string;
    replace: string;
    matchPosition: BulkMatchPosition;
    caseSensitive: boolean;
    text: string;
  }
): { title: string; skippedEmpty: boolean } {
  const { mode, find, replace, matchPosition, caseSensitive, text } = opts;

  if (mode === "add_prefix") {
    if (!text) return { title, skippedEmpty: false };
    const candidate = `${text}${title}`.trim();
    if (!candidate) return { title, skippedEmpty: true };
    return { title: candidate.slice(0, 255), skippedEmpty: false };
  }

  if (mode === "add_suffix") {
    if (!text) return { title, skippedEmpty: false };
    const candidate = `${title}${text}`.trim();
    if (!candidate) return { title, skippedEmpty: true };
    return { title: candidate.slice(0, 255), skippedEmpty: false };
  }

  if (!find) return { title, skippedEmpty: false };

  let candidate: string;
  if (matchPosition === "prefix") {
    const matched = caseSensitive
      ? title.startsWith(find)
      : title.toLowerCase().startsWith(find.toLowerCase());
    if (!matched) return { title, skippedEmpty: false };
    candidate = `${replace}${title.slice(find.length)}`.trim();
  } else if (matchPosition === "suffix") {
    const matched = caseSensitive
      ? title.endsWith(find)
      : title.toLowerCase().endsWith(find.toLowerCase());
    if (!matched) return { title, skippedEmpty: false };
    candidate = `${title.slice(0, -find.length)}${replace}`.trim();
  } else {
    if (caseSensitive) {
      if (!title.includes(find)) return { title, skippedEmpty: false };
      candidate = title.split(find).join(replace).trim();
    } else {
      const regex = new RegExp(escapeRegExp(find), "gi");
      if (!regex.test(title)) return { title, skippedEmpty: false };
      regex.lastIndex = 0;
      candidate = title.replace(regex, () => replace).trim();
    }
  }

  candidate = candidate.replace(/\s{2,}/g, " ").trim();
  if (!candidate) return { title, skippedEmpty: true };
  return { title: candidate.slice(0, 255), skippedEmpty: false };
}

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
  const [moduleOrder, setModuleOrder] = useState<string[]>([]);
  const [draggingModId, setDraggingModId] = useState<string | null>(null);
  const lastDragSwapRef = useRef<number>(0);
  const dragClientYRef = useRef<number | null>(null);
  const [lessonDrafts, setLessonDrafts] = useState<Record<string, LessonDraft>>({});
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});
  const [moduleVisibleLimits, setModuleVisibleLimits] = useState<Record<string, number>>({});
  const [lessonQuery, setLessonQuery] = useState("");
  const deferredLessonQuery = useDeferredValue(lessonQuery);

  const [newModuleTitle, setNewModuleTitle] = useState("");
  const [showAddModuleForm, setShowAddModuleForm] = useState(false);
  const [savingAll, setSavingAll] = useState(false);
  const [togglingArchive, setTogglingArchive] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingCourse, setDeletingCourse] = useState(false);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkModuleId, setBulkModuleId] = useState("");
  const [bulkMode, setBulkMode] = useState<BulkRenameMode>("replace");
  const [bulkFind, setBulkFind] = useState("");
  const [bulkReplace, setBulkReplace] = useState("");
  const [bulkPosition, setBulkPosition] = useState<BulkMatchPosition>("anywhere");
  const [bulkCaseSensitive, setBulkCaseSensitive] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [bulkApplying, setBulkApplying] = useState(false);
  const [bulkError, setBulkError] = useState<string | null>(null);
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
    const nextExpanded: Record<string, boolean> = {};
    for (const mod of c.modules) {
      modMap[mod.id] = mod.title;
      nextExpanded[mod.id] = true;
    }
    setModuleTitles(modMap);
    setModuleOrder(c.modules.map((m) => m.id));
    setLessonDrafts({});
    setModuleVisibleLimits({});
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

  const orderedModules = useMemo(() => {
    if (!course) return [];
    if (moduleOrder.length === 0) return course.modules;
    const byId = new Map(course.modules.map((m) => [m.id, m]));
    const sorted = moduleOrder
      .map((id) => byId.get(id))
      .filter((m): m is (typeof course.modules)[number] => Boolean(m));
    if (sorted.length === course.modules.length) return sorted;
    const seen = new Set(sorted.map((m) => m.id));
    for (const m of course.modules) {
      if (!seen.has(m.id)) sorted.push(m);
    }
    return sorted;
  }, [course, moduleOrder]);

  const moveModule = useCallback((modId: string, direction: -1 | 1) => {
    setModuleOrder((prev) => {
      const idx = prev.indexOf(modId);
      if (idx < 0) return prev;
      const target = idx + direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = prev.slice();
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  }, []);

  useEffect(() => {
    if (!draggingModId) {
      dragClientYRef.current = null;
      return;
    }

    const EDGE_PX = 120;
    const MAX_SPEED = 18;
    let rafId: number | null = null;

    const onWindowDragOver = (e: DragEvent) => {
      dragClientYRef.current = e.clientY;
    };

    const tick = () => {
      const y = dragClientYRef.current;
      if (y !== null) {
        const vh = window.innerHeight;
        if (y < EDGE_PX) {
          const ratio = (EDGE_PX - y) / EDGE_PX;
          window.scrollBy(0, -Math.max(2, Math.round(ratio * MAX_SPEED)));
        } else if (y > vh - EDGE_PX) {
          const ratio = (y - (vh - EDGE_PX)) / EDGE_PX;
          window.scrollBy(0, Math.max(2, Math.round(ratio * MAX_SPEED)));
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener("dragover", onWindowDragOver);
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("dragover", onWindowDragOver);
      if (rafId !== null) cancelAnimationFrame(rafId);
      dragClientYRef.current = null;
    };
  }, [draggingModId]);

  const reorderModule = useCallback((sourceId: string, targetId: string) => {
    if (sourceId === targetId) return;
    setModuleOrder((prev) => {
      const fromIdx = prev.indexOf(sourceId);
      const toIdx = prev.indexOf(targetId);
      if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return prev;
      const next = prev.slice();
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return next;
    });
  }, []);

  const moduleOptions = useMemo(() => {
    return orderedModules.map((m) => ({
      id: m.id,
      title: moduleTitles[m.id] ?? m.title,
    }));
  }, [orderedModules, moduleTitles]);

  const filteredModules = useMemo(() => {
    if (!course) return [];
    const term = deferredLessonQuery.trim().toLowerCase();
    if (!term) return orderedModules;
    return orderedModules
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
  }, [course, orderedModules, deferredLessonQuery, moduleTitles, lessonDrafts]);

  // Compute exact diff against persisted course in O(edited) instead of O(all lessons)
  const diff = useMemo(() => {
    if (!course) {
      return {
        courseChanged: false,
        coverChanged: false,
        changedModules: [] as Array<{ id: string; title?: string; sort_order?: number }>,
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

    const origOrder = course.modules.map((m) => m.id);
    const orderChanged = orderedModules.some((m, idx) => origOrder[idx] !== m.id);

    const changedModules: Array<{ id: string; title?: string; sort_order?: number }> = [];
    for (let idx = 0; idx < orderedModules.length; idx++) {
      const mod = orderedModules[idx];
      const draftModTitle = (moduleTitles[mod.id] ?? mod.title).trim();
      const titleChanged = Boolean(draftModTitle && draftModTitle !== mod.title);
      const sortChanged = orderChanged && (mod.sort_order !== idx || origOrder[idx] !== mod.id);
      if (titleChanged || sortChanged) {
        changedModules.push({
          id: mod.id,
          ...(titleChanged ? { title: draftModTitle } : {}),
          ...(sortChanged ? { sort_order: idx } : {}),
        });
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
    orderedModules,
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
            body: JSON.stringify({
              ...(m.title !== undefined ? { title: m.title } : {}),
              ...(m.sort_order !== undefined ? { sort_order: m.sort_order } : {}),
            }),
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

  const bulkPreview = useMemo(() => {
    if (!bulkModalOpen || !course) {
      return {
        totalAffected: 0,
        skippedEmpty: 0,
        samples: [] as Array<{ id: string; before: string; after: string }>,
      };
    }

    let totalAffected = 0;
    let skippedEmpty = 0;
    const samples: Array<{ id: string; before: string; after: string }> = [];

    for (const mod of course.modules) {
      if (bulkModuleId && mod.id !== bulkModuleId) continue;
      for (const lesson of mod.lessons) {
        const res = computeRenamedTitle(lesson.title, {
          mode: bulkMode,
          find: bulkFind,
          replace: bulkReplace,
          matchPosition: bulkPosition,
          caseSensitive: bulkCaseSensitive,
          text: bulkText,
        });
        if (res.skippedEmpty) {
          skippedEmpty++;
          continue;
        }
        if (res.title !== lesson.title) {
          totalAffected++;
          if (samples.length < 6) {
            samples.push({ id: lesson.id, before: lesson.title, after: res.title });
          }
        }
      }
    }

    return { totalAffected, skippedEmpty, samples };
  }, [
    bulkModalOpen,
    course,
    bulkModuleId,
    bulkMode,
    bulkFind,
    bulkReplace,
    bulkPosition,
    bulkCaseSensitive,
    bulkText,
  ]);

  function openBulkRenameModal() {
    setBulkModuleId("");
    setBulkMode("replace");
    setBulkFind("");
    setBulkReplace("");
    setBulkPosition("anywhere");
    setBulkCaseSensitive(false);
    setBulkText("");
    setBulkError(null);
    setBulkModalOpen(true);
  }

  async function handleApplyBulkRename(e: React.FormEvent) {
    e.preventDefault();
    if (!course || bulkApplying || bulkPreview.totalAffected === 0) return;
    setBulkApplying(true);
    setBulkError(null);
    try {
      const res = await apiFetch<{ updated_count: number; skipped_empty_count: number }>(
        `/api/courses/${params.id}/lessons/bulk-rename`,
        {
          method: "POST",
          body: JSON.stringify({
            module_id: bulkModuleId || null,
            mode: bulkMode,
            find: bulkFind,
            replace: bulkReplace,
            match_position: bulkPosition,
            case_sensitive: bulkCaseSensitive,
            text: bulkText,
          }),
        }
      );
      setBulkModalOpen(false);
      clearViewCache();
      await loadData();
      const msg =
        res.updated_count === 1
          ? "1 aula renomeada em lote."
          : `${res.updated_count} aulas renomeadas em lote.`;
      setStatusMsg(msg);
      setTimeout(() => setStatusMsg(null), 3000);
    } catch (err) {
      setBulkError(err instanceof Error ? err.message : "Erro ao renomear aulas em lote.");
    } finally {
      setBulkApplying(false);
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
    setShowAddModuleForm(false);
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

      <section className="space-y-3 pt-2">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--p-border)] pb-3">
          <div>
            <h2 className="text-base font-medium text-white">Módulos e aulas</h2>
            <p className="font-mono-num mt-0.5 text-xs text-[var(--p-muted)]">
              {course.modules.length} {course.modules.length === 1 ? "módulo" : "módulos"} ·{" "}
              {course.modules.reduce((acc, m) => acc + m.lessons.length, 0)} aulas
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddModuleForm((prev) => !prev)}
              className={`btn-secondary !min-h-[36px] text-xs ${
                showAddModuleForm ? "!border-[var(--p-accent)]/50 !text-[var(--p-accent)]" : ""
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              Novo módulo
            </button>

            <button
              type="button"
              onClick={openBulkRenameModal}
              disabled={course.total_lessons === 0}
              title="Remover, substituir ou adicionar prefixo/sufixo em várias aulas de uma vez"
              className="btn-secondary !min-h-[36px] text-xs"
            >
              <Wand2 className="h-3.5 w-3.5 text-[var(--p-accent)]" />
              Renomear em lote
            </button>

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
                className="btn-secondary !min-h-[36px] text-xs"
              >
                {filteredModules.every((m) => !!expandedModules[m.id])
                  ? "Recolher todos"
                  : "Expandir todos"}
              </button>
            )}
          </div>
        </div>

        {showAddModuleForm && (
          <form
            onSubmit={handleAddModule}
            className="content-reveal surface-card flex flex-col gap-2.5 p-3 sm:flex-row sm:items-center"
          >
            <input
              type="text"
              autoFocus
              value={newModuleTitle}
              onChange={(e) => setNewModuleTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setShowAddModuleForm(false);
                  setNewModuleTitle("");
                }
              }}
              placeholder="Nome do novo módulo..."
              className="field-input !min-h-[38px] flex-1 text-xs"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowAddModuleForm(false);
                  setNewModuleTitle("");
                }}
                className="btn-secondary !min-h-[36px] text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={!newModuleTitle.trim()}
                className="btn-primary !min-h-[36px] text-xs"
              >
                <Check className="h-3.5 w-3.5" />
                Criar módulo
              </button>
            </div>
          </form>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--p-muted)]" />
          <input
            type="search"
            aria-label="Filtrar aulas para edição"
            value={lessonQuery}
            onChange={(e) => setLessonQuery(e.target.value)}
            placeholder="Buscar aula por nome ou código..."
            className="field-input !pl-10 !pr-9 text-xs"
          />
          {lessonQuery && (
            <button
              type="button"
              onClick={() => setLessonQuery("")}
              aria-label="Limpar busca"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--p-muted)] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </section>

      <div className="space-y-4">
        {filteredModules.length === 0 ? (
          <div className="surface-card py-12 text-center text-xs text-[var(--p-muted)]">
            Nenhuma aula encontrada para &ldquo;{lessonQuery}&rdquo;.
          </div>
        ) : (
          filteredModules.map((mod, modIdx) => {
            const isOpen = !!expandedModules[mod.id] || deferredLessonQuery.trim().length > 0;
            const visibleLimit = moduleVisibleLimits[mod.id] ?? EDIT_MODULE_PAGE_SIZE;
            const visibleLessons =
              mod.lessons.length > visibleLimit ? mod.lessons.slice(0, visibleLimit) : mod.lessons;
            const remaining = mod.lessons.length - visibleLessons.length;
            const canReorder = orderedModules.length > 1 && !deferredLessonQuery.trim();
            const isDragging = draggingModId === mod.id;

            return (
              <div
                key={mod.id}
                onDragOver={
                  canReorder
                    ? (e) => {
                        if (!draggingModId || draggingModId === mod.id) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";

                        const now = performance.now();
                        if (now - lastDragSwapRef.current < 110) return;

                        const fromIdx = moduleOrder.indexOf(draggingModId);
                        const toIdx = moduleOrder.indexOf(mod.id);
                        if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;

                        const rect = e.currentTarget.getBoundingClientRect();
                        const midY = rect.top + rect.height / 2;
                        const draggingDown = fromIdx < toIdx;
                        if (draggingDown && e.clientY < midY) return;
                        if (!draggingDown && e.clientY > midY) return;

                        lastDragSwapRef.current = now;
                        reorderModule(draggingModId, mod.id);
                      }
                    : undefined
                }
                onDrop={
                  canReorder
                    ? (e) => {
                        e.preventDefault();
                        setDraggingModId(null);
                      }
                    : undefined
                }
                className={`surface-card overflow-hidden transition-[opacity,border-color,background-color] duration-150 ${
                  isDragging
                    ? "border-dashed !border-[var(--p-accent)]/60 bg-[var(--p-accent)]/[0.03] opacity-70"
                    : ""
                }`}
              >
                <div
                  data-module-header
                  className="flex items-center justify-between gap-2 border-b border-[var(--p-border)] bg-white/[0.02] px-4 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    {canReorder && (
                      <span
                        draggable
                        onDragStart={(e) => {
                          setDraggingModId(mod.id);
                          lastDragSwapRef.current = 0;
                          dragClientYRef.current = e.clientY;
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", mod.id);
                          const headerEl = e.currentTarget.closest(
                            "[data-module-header]"
                          ) as HTMLElement | null;
                          if (headerEl) {
                            const rect = headerEl.getBoundingClientRect();
                            e.dataTransfer.setDragImage(
                              headerEl,
                              Math.max(16, e.clientX - rect.left),
                              Math.max(16, e.clientY - rect.top)
                            );
                          }
                        }}
                        onDragEnd={() => {
                          setDraggingModId(null);
                        }}
                        title="Arraste para reordenar o módulo"
                        aria-label="Arraste para reordenar o módulo"
                        className="hidden h-7 w-5 shrink-0 cursor-grab items-center justify-center rounded-[5px] text-[var(--p-muted)]/70 transition hover:bg-white/[0.06] hover:text-white active:cursor-grabbing sm:inline-flex"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>
                    )}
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
                  <div className="flex shrink-0 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedModules((prev) => ({ ...prev, [mod.id]: !prev[mod.id] }))
                      }
                      className="font-mono-num shrink-0 text-xs text-[var(--p-muted)] hover:text-white cursor-pointer"
                    >
                      {mod.lessons.length} {mod.lessons.length === 1 ? "aula" : "aulas"}
                    </button>
                    {canReorder && (
                      <div className="inline-flex items-center overflow-hidden rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)]">
                        <button
                          type="button"
                          onClick={() => moveModule(mod.id, -1)}
                          disabled={modIdx === 0}
                          aria-label="Mover módulo para cima"
                          title="Mover módulo para cima"
                          className="flex h-7 w-7 items-center justify-center text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--p-muted)] cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <span className="h-4 w-px bg-[var(--p-border)]" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={() => moveModule(mod.id, 1)}
                          disabled={modIdx === orderedModules.length - 1}
                          aria-label="Mover módulo para baixo"
                          title="Mover módulo para baixo"
                          className="flex h-7 w-7 items-center justify-center text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--p-muted)] cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {isOpen && (
                  <LazyMount
                    placeholderHeight={
                      Math.min(mod.lessons.length, EDIT_MODULE_PAGE_SIZE) * EDIT_ROW_PX
                    }
                  >
                    {() => (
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
                          <div className="flex flex-col items-center gap-2 bg-white/[0.01] px-4 py-3">
                            <LoadMoreSentinel
                              key={visibleLessons.length}
                              onVisible={() =>
                                setModuleVisibleLimits((prev) => ({
                                  ...prev,
                                  [mod.id]:
                                    (prev[mod.id] ?? EDIT_MODULE_PAGE_SIZE) + EDIT_MODULE_PAGE_SIZE,
                                }))
                              }
                            />
                            <span className="font-mono-num inline-flex items-center gap-2 text-xs text-[var(--p-muted)]">
                              <span className="h-3 w-3 animate-spin rounded-full border border-[var(--p-accent)] border-t-transparent" />
                              Mostrando {visibleLessons.length} de {mod.lessons.length} aulas
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </LazyMount>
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

      <AnimatedModal
        open={bulkModalOpen}
        canClose={!bulkApplying}
        onClose={() => setBulkModalOpen(false)}
        ariaLabel="Renomear aulas em lote"
      >
        <form
          onSubmit={handleApplyBulkRename}
          className="surface-card flex max-h-[calc(100dvh-2rem)] w-full max-w-lg flex-col overflow-hidden shadow-2xl"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--p-border)] px-5 py-4 sm:px-6">
            <div className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-[var(--p-accent)]" />
              <h2 className="text-base font-medium text-white">Renomear aulas em lote</h2>
            </div>
            <button
              type="button"
              onClick={() => setBulkModalOpen(false)}
              disabled={bulkApplying}
              aria-label="Fechar"
              className="text-[var(--p-muted)] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4 sm:px-6">
          {diff.totalChanges > 0 && (
            <p className="rounded-[8px] border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
              Você tem alterações manuais não salvas nesta página. Aplicar o renomeio em lote
              recarregará o curso e descartará esses rascunhos — salve antes se quiser mantê-los.
            </p>
          )}
            {course.modules.length > 1 && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Aplicar em</label>
                <select
                  value={bulkModuleId}
                  onChange={(e) => setBulkModuleId(e.target.value)}
                  className="field-input text-xs"
                >
                  <option value="">
                    Todo o curso ({course.modules.reduce((acc, m) => acc + m.lessons.length, 0)} aulas)
                  </option>
                  {course.modules.map((mod) => (
                    <option key={mod.id} value={mod.id}>
                      {mod.title} ({mod.lessons.length} {mod.lessons.length === 1 ? "aula" : "aulas"})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <SlidingTabs
              size="compact"
              ariaLabel="Tipo de renomeio em lote"
              value={bulkMode}
              onChange={(v) => setBulkMode(v as BulkRenameMode)}
              items={[
                { key: "replace", label: "Remover / Substituir" },
                { key: "add_prefix", label: "Adicionar prefixo" },
                { key: "add_suffix", label: "Adicionar sufixo" },
              ]}
            />

            {bulkMode === "replace" ? (
              <div className="space-y-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-white/80">
                    Texto para localizar
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    maxLength={255}
                    value={bulkFind}
                    onChange={(e) => setBulkFind(e.target.value)}
                    placeholder="Ex: [@GrupoCursos] ou | Curso Completo"
                    className="field-input text-xs"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-medium text-white/80">
                    Substituir por <span className="font-normal text-[var(--p-muted)]">(deixe vazio para remover)</span>
                  </label>
                  <input
                    type="text"
                    maxLength={255}
                    value={bulkReplace}
                    onChange={(e) => setBulkReplace(e.target.value)}
                    placeholder="Vazio = remove o trecho encontrado"
                    className="field-input text-xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-xs font-medium text-white/80">Onde procurar</span>
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { key: "anywhere", label: "Em qualquer parte" },
                        { key: "prefix", label: "Apenas no início" },
                        { key: "suffix", label: "Apenas no fim" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setBulkPosition(opt.key)}
                        className={`rounded-[6px] border px-2.5 py-1.5 text-xs transition cursor-pointer ${
                          bulkPosition === opt.key
                            ? "border-[var(--p-accent)]/50 bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                            : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-white/80 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkCaseSensitive}
                    onChange={(e) => setBulkCaseSensitive(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[var(--p-border)] accent-[var(--p-accent)]"
                  />
                  Diferenciar maiúsculas e minúsculas
                </label>
              </div>
            ) : (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">
                  {bulkMode === "add_prefix"
                    ? "Prefixo para adicionar no início"
                    : "Sufixo para adicionar no fim"}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={255}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={
                    bulkMode === "add_prefix" ? 'Ex: "Módulo 1 - "' : 'Ex: " (Atualizado)"'
                  }
                  className="field-input text-xs"
                />
              </div>
            )}

            {/* Live Preview */}
            <div className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                  Pré-visualização
                </span>
                <span className="font-mono-num text-[11px] font-medium text-[var(--p-accent)]">
                  {bulkPreview.totalAffected === 0
                    ? "Nenhuma aula afetada"
                    : bulkPreview.totalAffected === 1
                      ? "1 aula será alterada"
                      : `${bulkPreview.totalAffected} aulas serão alteradas`}
                </span>
              </div>

              {bulkPreview.samples.length > 0 ? (
                <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
                  {bulkPreview.samples.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-[6px] border border-white/[0.05] bg-white/[0.02] px-2.5 py-1.5"
                    >
                      <p className="truncate text-[var(--p-muted)] line-through">{item.before}</p>
                      <p className="mt-0.5 flex items-center gap-1.5 truncate font-medium text-white">
                        <ArrowRight className="h-3 w-3 shrink-0 text-[var(--p-accent)]" />
                        <span className="truncate">{item.after}</span>
                      </p>
                    </div>
                  ))}
                  {bulkPreview.totalAffected > bulkPreview.samples.length && (
                    <p className="font-mono-num pt-0.5 text-center text-[10px] text-[var(--p-muted)]">
                      e mais {bulkPreview.totalAffected - bulkPreview.samples.length} aula(s)...
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px] text-[var(--p-muted)]">
                  {bulkMode === "replace"
                    ? bulkFind
                      ? "Nenhuma aula corresponde ao texto informado."
                      : "Digite um texto acima para ver quais aulas serão alteradas."
                    : "Digite o texto acima para pré-visualizar o resultado."}
                </p>
              )}

              {bulkPreview.skippedEmpty > 0 && (
                <p className="text-[11px] text-amber-300/90">
                  {bulkPreview.skippedEmpty}{" "}
                  {bulkPreview.skippedEmpty === 1
                    ? "aula seria zerada e será mantida intacta."
                    : "aulas ficariam sem título e serão mantidas intactas."}
                </p>
              )}
            </div>

            {bulkError && (
              <p className="rounded-[8px] border border-red-400/30 bg-red-400/10 px-3 py-2 text-xs text-red-300">
                {bulkError}
              </p>
            )}
          </div>

          <div className="flex shrink-0 justify-end gap-2 border-t border-[var(--p-border)] px-5 py-3.5 sm:px-6">
            <button
              type="button"
              onClick={() => setBulkModalOpen(false)}
              disabled={bulkApplying}
              className="btn-secondary !min-h-[36px] text-xs"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={bulkApplying || bulkPreview.totalAffected === 0}
              className="btn-primary !min-h-[36px] text-xs"
            >
              {bulkApplying ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Aplicando...
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  {bulkPreview.totalAffected === 0
                    ? "Aplicar"
                    : bulkPreview.totalAffected === 1
                      ? "Aplicar em 1 aula"
                      : `Aplicar em ${bulkPreview.totalAffected} aulas`}
                </>
              )}
            </button>
          </div>
        </form>
      </AnimatedModal>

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
