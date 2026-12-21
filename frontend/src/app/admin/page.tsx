"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArchiveRestore,
  Ban,
  BookOpen,
  Check,
  ChevronRight,
  DownloadCloud,
  Globe,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Play,
  PlaySquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Tag as TagIcon,
  Terminal,
  Trash2,
  Unlock,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  API_BASE,
  apiFetch,
  ApiError,
  CourseSummary,
  getToken,
  ImportJobStatus,
  mediaUrl,
  StorageStats,
  Tag,
  TelegramDialog,
  TelegramStatus,
  User,
} from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { AnimatedModal } from "@/components/AnimatedModal";
import { ConfirmModal } from "@/components/ConfirmModal";
import { PhoneInput } from "@/components/PhoneInput";
import { SlidingTabs } from "@/components/SlidingTabs";
import { CoverImagePicker } from "@/components/CoverImagePicker";
import {
  AccessMode,
  AccessSelector,
  accessModeToPayload,
  accessStateToMode,
} from "@/components/AccessSelector";
import { formatBytes } from "@/lib/format";
import { clearViewCache } from "@/lib/viewCache";

function formatLastSeen(iso?: string | null): string {
  if (!iso) return "Nunca acessou";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Nunca acessou";
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 2) return "Agora";
  if (diffMin < 60) return `Há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Há ${diffHours}h`;
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface UserCourseProgress {
  course_id: string;
  title: string;
  status: "completed" | "in_progress" | "not_started";
  completed_lessons: number;
  total_lessons: number;
  progress_percent: number;
  last_watched_at?: string | null;
}

type AdminTab = "import" | "courses" | "users" | "system";
type ImportModalTarget =
  | { source: "telegram"; dialog: TelegramDialog }
  | { source: "youtube"; playlistUrl: string };

const ACTIVE_IMPORT_JOB_STORAGE_KEY = "trilha_active_import_job_id";

function formatImportLogTime(ts: string): string {
  if (!ts || /^\d{2}:\d{2}:\d{2}$/.test(ts)) return ts;
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) return ts;
  return parsed.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function AdminPage() {
  const { user, refreshUser } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>("import");
  const [importSourceTab, setImportSourceTab] = useState<"telegram" | "youtube">("telegram");

  const [tgStatus, setTgStatus] = useState<TelegramStatus | null>(null);
  const showTgSkeleton = useDelayedLoading(tgStatus === null, 160);
  const [apiId, setApiId] = useState("");
  const [apiHash, setApiHash] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [twoFaPassword, setTwoFaPassword] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [needs2FA, setNeeds2FA] = useState(false);
  const [tgMsg, setTgMsg] = useState<string | null>(null);
  const [tgErr, setTgErr] = useState<string | null>(null);
  const [savingConfig, setSavingConfig] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [verifyingCode, setVerifyingCode] = useState(false);

  const [dialogs, setDialogs] = useState<TelegramDialog[]>([]);
  const [dialogSearch, setDialogSearch] = useState("");
  const [loadingDialogs, setLoadingDialogs] = useState(false);
  const [importingId, setImportingId] = useState<number | null>(null);
  const [importModal, setImportModal] = useState<ImportModalTarget | null>(null);
  const [importTitle, setImportTitle] = useState("");
  const [importCoverMode, setImportCoverMode] = useState<"auto" | "upload" | "url">("auto");
  const [importCoverFile, setImportCoverFile] = useState<File | null>(null);
  const [importCoverPreview, setImportCoverPreview] = useState<string | null>(null);
  const [importCoverUrl, setImportCoverUrl] = useState("");
  const [autoCoverUrl, setAutoCoverUrl] = useState<string | null>(null);
  const [autoCoverLoading, setAutoCoverLoading] = useState(false);
  const [autoCoverMissing, setAutoCoverMissing] = useState(false);
  const [importAccessMode, setImportAccessMode] = useState<AccessMode>("private");
  const [importAllowedIds, setImportAllowedIds] = useState<string[]>([]);
  const [importDestination, setImportDestination] = useState<"new_course" | "existing_course">("new_course");
  const [importTargetCourseId, setImportTargetCourseId] = useState("");

  const [ytPlaylistUrl, setYtPlaylistUrl] = useState("");
  const [ytImporting, setYtImporting] = useState(false);
  const [ytMsg, setYtMsg] = useState<{ text: string; courseId?: string } | null>(null);
  const [ytErr, setYtErr] = useState<string | null>(null);
  const [activeImportJob, setActiveImportJob] = useState<ImportJobStatus | null>(null);
  const [resumingImport, setResumingImport] = useState(false);
  const [hasPendingCoverUpload, setHasPendingCoverUpload] = useState(false);
  const importLogEndRef = useRef<HTMLDivElement | null>(null);
  const isMountedRef = useRef(true);
  const pollTokenRef = useRef(0);
  const pendingCoverUploadRef = useRef(false);
  const dialogsCountRef = useRef(0);
  dialogsCountRef.current = dialogs.length;

  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [courseSearch, setCourseSearch] = useState("");
  const [courseArchiveFilter, setCourseArchiveFilter] = useState<"active" | "archived">("active");
  const [archivingCourseId, setArchivingCourseId] = useState<string | null>(null);
  const [accessModalCourse, setAccessModalCourse] = useState<CourseSummary | null>(null);
  const [accessModalMode, setAccessModalMode] = useState<AccessMode>("private");
  const [accessModalUserIds, setAccessModalUserIds] = useState<string[]>([]);
  const [savingAccess, setSavingAccess] = useState(false);

  const [users, setUsers] = useState<User[]>([]);
  const [newUserName, setNewUserName] = useState("");
  const [newUserUsername, setNewUserUsername] = useState("");
  const [newUserPass, setNewUserPass] = useState("");
  const [newUserRole, setNewUserRole] = useState<"MEMBER" | "ADMIN">("MEMBER");
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [editUserName, setEditUserName] = useState("");
  const [editUserUsername, setEditUserUsername] = useState("");
  const [editUserRole, setEditUserRole] = useState<"MEMBER" | "ADMIN">("MEMBER");
  const [editUserPass, setEditUserPass] = useState("");
  const [savingUserEdit, setSavingUserEdit] = useState(false);
  const [userEditErr, setUserEditErr] = useState<string | null>(null);
  const [inspectingUser, setInspectingUser] = useState<User | null>(null);
  const [inspectingCourses, setInspectingCourses] = useState<UserCourseProgress[]>([]);
  const [loadingUserProgress, setLoadingUserProgress] = useState(false);

  const [tags, setTags] = useState<Tag[]>([]);
  const [newTagName, setNewTagName] = useState("");

  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [downloadsEnabled, setDownloadsEnabled] = useState<boolean>(true);
  const [downloadsToggleInit, setDownloadsToggleInit] = useState(false);
  const [togglingDownloads, setTogglingDownloads] = useState(false);
  const [confirmTgLogoutOpen, setConfirmTgLogoutOpen] = useState(false);
  const [loggingOutTg, setLoggingOutTg] = useState(false);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<User | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  const lastDeleteUserRef = useRef<User | null>(null);
  if (confirmDeleteUser) lastDeleteUserRef.current = confirmDeleteUser;
  const modalDeleteUser = confirmDeleteUser ?? lastDeleteUserRef.current;

  const lastInspectingUserRef = useRef<User | null>(null);
  if (inspectingUser) lastInspectingUserRef.current = inspectingUser;
  const modalInspectingUser = inspectingUser ?? lastInspectingUserRef.current;

  const lastEditingUserRef = useRef<User | null>(null);
  if (editingUser) lastEditingUserRef.current = editingUser;
  const modalEditingUser = editingUser ?? lastEditingUserRef.current;

  const lastImportModalRef = useRef<ImportModalTarget | null>(null);
  if (importModal) lastImportModalRef.current = importModal;
  const modalImportTarget = importModal ?? lastImportModalRef.current;

  const lastAccessModalCourseRef = useRef<CourseSummary | null>(null);
  if (accessModalCourse) lastAccessModalCourseRef.current = accessModalCourse;
  const modalAccessCourse = accessModalCourse ?? lastAccessModalCourseRef.current;

  const loadAll = useCallback(async () => {
    const [st, u, t, stor, appCfg, courseList] = await Promise.all([
      apiFetch<TelegramStatus>("/api/telegram/status"),
      apiFetch<User[]>("/api/auth/users"),
      apiFetch<Tag[]>("/api/courses/tags"),
      apiFetch<StorageStats>("/api/admin/storage"),
      apiFetch<{ downloads_enabled: boolean }>("/api/settings").catch(() => ({
        downloads_enabled: true,
      })),
      apiFetch<CourseSummary[]>("/api/courses?include_archived=true").catch(() => []),
    ]);
    setTgStatus(st);
    setUsers(u);
    setTags(t);
    setStorage(stor);
    setDownloadsEnabled(appCfg.downloads_enabled);
    setCourses(courseList);
  }, []);

  useEffect(() => {
    if (user?.role === "ADMIN") {
      loadAll();
    }
  }, [user, loadAll]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingConfig(true);
    setTgErr(null);
    setTgMsg(null);
    try {
      const st = await apiFetch<TelegramStatus>("/api/telegram/config", {
        method: "POST",
        body: JSON.stringify({ api_id: Number(apiId), api_hash: apiHash.trim() }),
      });
      setTgStatus(st);
      setTgMsg("Credenciais salvas. Informe seu telefone com DDI no Passo 2.");
    } catch (err) {
      setTgErr(err instanceof ApiError ? err.message : "Erro ao salvar credenciais");
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
    setSendingCode(true);
    setTgErr(null);
    setTgMsg(null);
    try {
      await apiFetch("/api/telegram/send-code", {
        method: "POST",
        body: JSON.stringify({ phone: phone.trim() }),
      });
      setCodeSent(true);
      setTgMsg("Código enviado. Verifique as mensagens oficiais do Telegram.");
    } catch (err) {
      setTgErr(err instanceof ApiError ? err.message : "Erro ao enviar código");
    } finally {
      setSendingCode(false);
    }
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
    setVerifyingCode(true);
    setTgErr(null);
    setTgMsg(null);
    try {
      await apiFetch("/api/telegram/verify", {
        method: "POST",
        body: JSON.stringify({
          phone: phone.trim(),
          code: code.trim(),
          password: twoFaPassword || undefined,
        }),
      });
      setCodeSent(false);
      setNeeds2FA(false);
      setTgMsg("Conta do Telegram conectada.");
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.status === 428) {
        setNeeds2FA(true);
      }
      setTgErr(err instanceof ApiError ? err.message : "Erro na verificação");
    } finally {
      setVerifyingCode(false);
    }
  }

  async function handleConfirmTelegramLogout() {
    setLoggingOutTg(true);
    try {
      await apiFetch("/api/telegram/logout", { method: "POST" });
      setDialogs([]);
      setConfirmTgLogoutOpen(false);
      await loadAll();
    } finally {
      setLoggingOutTg(false);
    }
  }

  async function handleLoadDialogs() {
    setLoadingDialogs(true);
    setTgErr(null);
    try {
      const list = await apiFetch<TelegramDialog[]>("/api/telegram/dialogs");
      setDialogs(list);
    } catch (err) {
      setTgErr(err instanceof ApiError ? err.message : "Erro ao listar grupos");
    } finally {
      setLoadingDialogs(false);
    }
  }

  useEffect(() => {
    if (!importModal || importModal.source !== "telegram") {
      setAutoCoverUrl(null);
      setAutoCoverLoading(false);
      setAutoCoverMissing(false);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    setAutoCoverLoading(true);
    setAutoCoverMissing(false);
    setAutoCoverUrl(null);

    const token = getToken();
    fetch(`${API_BASE}/api/telegram/dialogs/${importModal.dialog.chat_id}/photo`, {
      credentials: "include",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
      .then(async (res) => {
        if (!res.ok) throw new Error("no-photo");
        const blob = await res.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setAutoCoverUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setAutoCoverMissing(true);
      })
      .finally(() => {
        if (!cancelled) setAutoCoverLoading(false);
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [importModal]);

  function openYouTubeImportModal(e: React.FormEvent) {
    e.preventDefault();
    if (!ytPlaylistUrl.trim()) return;
    setYtErr(null);
    setYtMsg(null);
    setImportModal({ source: "youtube", playlistUrl: ytPlaylistUrl.trim() });
    setImportTitle("");
    setImportCoverMode("auto");
    setImportCoverFile(null);
    setImportCoverUrl("");
    setImportAccessMode("private");
    setImportAllowedIds([]);
    setImportDestination("new_course");
    setImportTargetCourseId(courses[0]?.id || "");
    if (importCoverPreview) URL.revokeObjectURL(importCoverPreview);
    setImportCoverPreview(null);
  }

  useEffect(() => {
    if (activeImportJob?.logs.length) {
      importLogEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [activeImportJob?.logs.length]);

  useEffect(() => {
    if (user?.role !== "ADMIN" || activeTab !== "users") return;
    const refreshUsers = () => {
      apiFetch<User[]>("/api/auth/users")
        .then((u) => {
          setUsers(u);
          setInspectingUser((prev) => (prev ? u.find((item) => item.id === prev.id) || prev : null));
        })
        .catch(() => {});
    };
    refreshUsers();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        refreshUsers();
      }
    }, 15000);
    return () => window.clearInterval(id);
  }, [user, activeTab]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      pollTokenRef.current += 1;
    };
  }, []);

  useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (!pendingCoverUploadRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  const pollImportJob = useCallback(async (jobId: string): Promise<ImportJobStatus | null> => {
    const token = ++pollTokenRef.current;
    try {
      sessionStorage.setItem(ACTIVE_IMPORT_JOB_STORAGE_KEY, jobId);
    } catch {
      // ignore storage errors
    }

    while (isMountedRef.current && pollTokenRef.current === token) {
      const status = await apiFetch<ImportJobStatus>(`/api/admin/import-jobs/${jobId}`);
      if (!isMountedRef.current || pollTokenRef.current !== token) return null;
      setActiveImportJob(status);
      if (status.status === "completed" || status.status === "error") {
        return status;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return null;
  }, []);

  useEffect(() => {
    if (user?.role !== "ADMIN") return;
    let cancelled = false;

    async function resumeActiveOrRecentImport() {
      try {
        const running = await apiFetch<ImportJobStatus[]>("/api/admin/import-jobs/active");
        if (cancelled) return;

        if (running.length > 0) {
          const job = running[0];
          setActiveImportJob(job);
          setResumingImport(true);
          try {
            const finalStatus = await pollImportJob(job.id);
            if (!cancelled && finalStatus?.status === "completed") {
              await loadAll();
              if (job.source === "telegram" && dialogsCountRef.current > 0) {
                await handleLoadDialogs();
              }
            }
          } finally {
            if (!cancelled) setResumingImport(false);
          }
          return;
        }

        let savedId: string | null = null;
        try {
          savedId = sessionStorage.getItem(ACTIVE_IMPORT_JOB_STORAGE_KEY);
        } catch {
          savedId = null;
        }
        if (!savedId) return;

        const savedJob = await apiFetch<ImportJobStatus>(`/api/admin/import-jobs/${savedId}`);
        if (cancelled) return;
        setActiveImportJob(savedJob);
        if (savedJob.status === "running") {
          setResumingImport(true);
          try {
            const finalStatus = await pollImportJob(savedJob.id);
            if (!cancelled && finalStatus?.status === "completed") {
              await loadAll();
              if (savedJob.source === "telegram" && dialogsCountRef.current > 0) {
                await handleLoadDialogs();
              }
            }
          } finally {
            if (!cancelled) setResumingImport(false);
          }
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          try {
            sessionStorage.removeItem(ACTIVE_IMPORT_JOB_STORAGE_KEY);
          } catch {
            // ignore
          }
        }
      }
    }

    resumeActiveOrRecentImport();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.role, pollImportJob, loadAll]);

  async function runImportJob(
    startEndpoint: string,
    body: Record<string, unknown>
  ): Promise<NonNullable<ImportJobStatus["result"]> | null> {
    const { job_id } = await apiFetch<{ job_id: string }>(startEndpoint, {
      method: "POST",
      body: JSON.stringify(body),
    });

    const finalStatus = await pollImportJob(job_id);
    if (!finalStatus) {
      return null;
    }
    if (finalStatus.status === "error") {
      throw new Error(finalStatus.error || "Falha ao importar curso.");
    }
    if (!finalStatus.result) {
      throw new Error("Importação concluída sem resultado.");
    }
    return finalStatus.result;
  }

  async function handleConfirmYouTubeImport(playlistUrl: string) {
    const isModule = importDestination === "existing_course" && Boolean(importTargetCourseId);
    const willUploadCover =
      !isModule &&
      ((importCoverMode === "upload" && Boolean(importCoverFile)) ||
        (importCoverMode === "url" && importCoverUrl.trim().startsWith("http")));
    setYtImporting(true);
    setYtErr(null);
    setYtMsg(null);
    setImportModal(null);
    pendingCoverUploadRef.current = willUploadCover;
    setHasPendingCoverUpload(willUploadCover);
    try {
      const res = await runImportJob("/api/courses/import-youtube/start", {
        playlist_url: playlistUrl,
        ...(isModule
          ? {
              target_course_id: importTargetCourseId,
              ...(importTitle.trim() ? { module_title: importTitle.trim() } : {}),
            }
          : {
              ...(importTitle.trim() ? { custom_title: importTitle.trim() } : {}),
              ...accessModeToPayload(importAccessMode, importAllowedIds),
            }),
      });
      if (!res) return;

      if (!isModule && res.course_id) {
        if (importCoverMode === "upload" && importCoverFile) {
          const form = new FormData();
          form.append("file", importCoverFile);
          const token = getToken();
          await fetch(`${API_BASE}/api/courses/${res.course_id}/cover`, {
            method: "POST",
            credentials: "include",
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
            body: form,
          });
        } else if (importCoverMode === "url" && importCoverUrl.trim().startsWith("http")) {
          await apiFetch(`/api/courses/${res.course_id}/cover-url`, {
            method: "POST",
            body: JSON.stringify({ url: importCoverUrl.trim() }),
          });
        }
      }

      setYtMsg({
        text: isModule
          ? `Módulo adicionado ao curso "${res.title}" com ${res.lessons_added} aula(s).`
          : `Playlist "${res.title}" importada com ${res.lessons_added} aula(s).`,
        courseId: res.course_id,
      });
      setYtPlaylistUrl("");
      setImportCoverFile(null);
      setImportCoverUrl("");
      if (importCoverPreview) {
        URL.revokeObjectURL(importCoverPreview);
        setImportCoverPreview(null);
      }
      await loadAll();
    } catch (err) {
      setYtErr(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Erro ao importar playlist do YouTube"
      );
    } finally {
      pendingCoverUploadRef.current = false;
      setHasPendingCoverUpload(false);
      setYtImporting(false);
    }
  }

  function openImportModal(dialog: TelegramDialog) {
    setImportModal({ source: "telegram", dialog });
    setImportTitle(dialog.title);
    setImportCoverMode("auto");
    setImportCoverFile(null);
    setImportCoverUrl("");
    setImportAccessMode("private");
    setImportAllowedIds([]);
    setImportDestination("new_course");
    setImportTargetCourseId(courses[0]?.id || "");
    if (importCoverPreview) URL.revokeObjectURL(importCoverPreview);
    setImportCoverPreview(null);
  }

  function openCourseAccessModal(course: CourseSummary) {
    setAccessModalCourse(course);
    setAccessModalMode(accessStateToMode(course.is_restricted, course.allowed_user_ids));
    setAccessModalUserIds(course.allowed_user_ids || []);
  }

  async function handleSaveCourseAccess() {
    if (!accessModalCourse) return;
    setSavingAccess(true);
    try {
      await apiFetch(`/api/courses/${accessModalCourse.id}`, {
        method: "PATCH",
        body: JSON.stringify(accessModeToPayload(accessModalMode, accessModalUserIds)),
      });
      setAccessModalCourse(null);
      await loadAll();
    } finally {
      setSavingAccess(false);
    }
  }

  function closeImportModal() {
    if (importingId !== null || ytImporting) return;
    setImportModal(null);
    setImportCoverFile(null);
    setImportCoverUrl("");
    if (importCoverPreview) URL.revokeObjectURL(importCoverPreview);
    setImportCoverPreview(null);
  }

  function handleSelectImportCover(file: File | null) {
    if (importCoverPreview) URL.revokeObjectURL(importCoverPreview);
    setImportCoverFile(file);
    setImportCoverPreview(file ? URL.createObjectURL(file) : null);
  }

  async function handleImportGroup(
    chatId: number,
    options?: {
      customTitle?: string;
      coverFile?: File | null;
      coverUrl?: string | null;
      isRestricted?: boolean;
      allowedUserIds?: string[];
      targetCourseId?: string;
      moduleTitle?: string;
    }
  ) {
    const willUploadCover = Boolean(options?.coverFile || options?.coverUrl?.trim());
    setImportingId(chatId);
    setTgErr(null);
    setTgMsg(null);
    setImportModal(null);
    pendingCoverUploadRef.current = willUploadCover;
    setHasPendingCoverUpload(willUploadCover);
    try {
      const res = await runImportJob("/api/telegram/import/start", {
        chat_id: chatId,
        ...(options?.targetCourseId
          ? {
              target_course_id: options.targetCourseId,
              ...(options.moduleTitle?.trim() ? { module_title: options.moduleTitle.trim() } : {}),
            }
          : {
              ...(options?.customTitle?.trim() ? { custom_title: options.customTitle.trim() } : {}),
              ...(options?.isRestricted !== undefined ? { is_restricted: options.isRestricted } : {}),
              ...(options?.allowedUserIds !== undefined ? { allowed_user_ids: options.allowedUserIds } : {}),
            }),
      });
      if (!res) return;

      if (options?.coverFile && res.course_id) {
        const form = new FormData();
        form.append("file", options.coverFile);
        const token = getToken();
        const coverRes = await fetch(`${API_BASE}/api/courses/${res.course_id}/cover`, {
          method: "POST",
          credentials: "include",
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          body: form,
        });
        if (!coverRes.ok) {
          throw new Error("Curso importado, mas houve erro ao enviar a imagem de capa.");
        }
      } else if (options?.coverUrl?.trim() && res.course_id) {
        await apiFetch(`/api/courses/${res.course_id}/cover-url`, {
          method: "POST",
          body: JSON.stringify({ url: options.coverUrl.trim() }),
        });
      }

      setTgMsg(
        `Curso "${res.title}" importado com ${res.lessons_added} aula(s) e ${res.modules_created} módulo(s).`
      );
      setImportModal(null);
      setImportCoverFile(null);
      setImportCoverUrl("");
      if (importCoverPreview) {
        URL.revokeObjectURL(importCoverPreview);
        setImportCoverPreview(null);
      }
      await Promise.all([handleLoadDialogs(), loadAll()]);
    } catch (err) {
      setTgErr(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Erro ao importar grupo"
      );
    } finally {
      pendingCoverUploadRef.current = false;
      setHasPendingCoverUpload(false);
      setImportingId(null);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    await apiFetch("/api/auth/users", {
      method: "POST",
      body: JSON.stringify({
        name: newUserName,
        username: newUserUsername,
        password: newUserPass,
        role: newUserRole,
      }),
    });
    setNewUserName("");
    setNewUserUsername("");
    setNewUserPass("");
    await loadAll();
  }

  async function openUserProgressModal(target: User) {
    setInspectingUser(target);
    setInspectingCourses([]);
    setLoadingUserProgress(true);
    try {
      const data = await apiFetch<UserCourseProgress[]>(`/api/auth/users/${target.id}/progress`);
      setInspectingCourses(data);
    } catch {
      setInspectingCourses([]);
    } finally {
      setLoadingUserProgress(false);
    }
  }

  function openEditUserModal(target: User) {
    setEditingUser(target);
    setEditUserName(target.name);
    setEditUserUsername(target.username);
    setEditUserRole(target.role);
    setEditUserPass("");
    setUserEditErr(null);
  }

  async function handleSaveUserEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUserEdit(true);
    setUserEditErr(null);
    try {
      const payload: Record<string, string> = {
        name: editUserName.trim(),
        username: editUserUsername.trim(),
        role: editUserRole,
      };
      if (editUserPass.trim()) {
        payload.password = editUserPass;
      }
      await apiFetch(`/api/auth/users/${editingUser.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (editingUser.id === user?.id) {
        await refreshUser();
      }
      setEditingUser(null);
      await loadAll();
    } catch (err) {
      setUserEditErr(err instanceof ApiError ? err.message : "Erro ao atualizar usuário");
    } finally {
      setSavingUserEdit(false);
    }
  }

  async function handleToggleDownloads() {
    setDownloadsToggleInit(true);
    setTogglingDownloads(true);
    try {
      const res = await apiFetch<{ downloads_enabled: boolean }>("/api/admin/settings", {
        method: "PUT",
        body: JSON.stringify({ downloads_enabled: !downloadsEnabled }),
      });
      setDownloadsEnabled(res.downloads_enabled);
    } finally {
      setTogglingDownloads(false);
    }
  }

  async function handleToggleArchiveCourse(course: CourseSummary) {
    setArchivingCourseId(course.id);
    try {
      const nextArchived = !Boolean(course.is_archived);
      await apiFetch(`/api/courses/${course.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_archived: nextArchived }),
      });
      clearViewCache();
      await loadAll();
    } finally {
      setArchivingCourseId(null);
    }
  }

  async function handleToggleUserBlock(target: User) {
    await apiFetch(`/api/auth/users/${target.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_blocked: !target.is_blocked }),
    });
    await loadAll();
  }

  async function handleConfirmDeleteUser() {
    if (!confirmDeleteUser) return;
    setDeletingUser(true);
    try {
      await apiFetch(`/api/auth/users/${confirmDeleteUser.id}`, { method: "DELETE" });
      setConfirmDeleteUser(null);
      await loadAll();
    } finally {
      setDeletingUser(false);
    }
  }

  async function handleCreateTag(e: React.FormEvent) {
    e.preventDefault();
    if (!newTagName.trim()) return;
    await apiFetch("/api/courses/tags", {
      method: "POST",
      body: JSON.stringify({ name: newTagName.trim(), color: "#dafa9c" }),
    });
    setNewTagName("");
    await loadAll();
  }

  async function handleDeleteTag(id: string) {
    await apiFetch(`/api/courses/tags/${id}`, { method: "DELETE" });
    await loadAll();
  }

  async function handleClearCache() {
    await apiFetch("/api/admin/storage/clear-cache", { method: "POST" });
    await loadAll();
  }

  if (user && user.role !== "ADMIN") {
    return <p className="p-8 text-center text-sm text-[var(--p-muted)]">Acesso restrito a administradores.</p>;
  }

  const filteredDialogs = dialogs.filter((d) =>
    d.title.toLowerCase().includes(dialogSearch.trim().toLowerCase())
  );
  const memberUsers = users.filter((u) => u.role !== "ADMIN");
  const isImportRunning =
    activeImportJob?.status === "running" ||
    resumingImport ||
    ytImporting ||
    importingId !== null;
  const activeCoursesCount = courses.filter((c) => !c.is_archived).length;
  const archivedCoursesCount = courses.filter((c) => c.is_archived).length;
  const effectiveArchiveFilter = archivedCoursesCount === 0 ? "active" : courseArchiveFilter;
  const filteredCourses = courses.filter((c) => {
    const matchesArchive =
      effectiveArchiveFilter === "archived" ? Boolean(c.is_archived) : !c.is_archived;
    return matchesArchive && c.title.toLowerCase().includes(courseSearch.trim().toLowerCase());
  });

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-6 px-4 py-6 sm:px-8 sm:py-10">
      <div className="space-y-5 border-b border-[var(--p-border)] pb-5">
        <div>
          <p className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
            Administração
          </p>
          <h1 className="mt-1 text-3xl tracking-[-0.04em] text-white sm:text-4xl">
            Painel de controle
          </h1>
        </div>

        <SlidingTabs
          ariaLabel="Seções administrativas"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            {
              key: "import",
              label: (
                <>
                  {isImportRunning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--p-accent)]" />
                  ) : (
                    <DownloadCloud className="h-3.5 w-3.5" />
                  )}
                  Importar
                </>
              ),
            },
            {
              key: "courses",
              label: (
                <>
                  <BookOpen className="h-3.5 w-3.5" />
                  Cursos e Acesso
                  <span className="font-mono-num min-w-[18px] rounded-full bg-current/15 px-1.5 py-0.5 text-center text-[10px]">
                    {activeCoursesCount}
                  </span>
                </>
              ),
            },
            {
              key: "users",
              label: (
                <>
                  <Users className="h-3.5 w-3.5" />
                  Usuários
                  <span className="font-mono-num min-w-[18px] rounded-full bg-current/15 px-1.5 py-0.5 text-center text-[10px]">
                    {users.length}
                  </span>
                </>
              ),
            },
            {
              key: "system",
              label: (
                <>
                  <Settings2 className="h-3.5 w-3.5" />
                  Sistema
                </>
              ),
            },
          ]}
        />
      </div>

      {/* TAB 1: IMPORTAR (Telegram | YouTube) */}
      {activeTab === "import" && (
        <div className="space-y-4">
          <SlidingTabs
            ariaLabel="Fonte da importação"
            value={importSourceTab}
            onChange={setImportSourceTab}
            items={[
              {
                key: "telegram",
                label: (
                  <>
                    <Send className="h-3.5 w-3.5" />
                    Telegram
                  </>
                ),
              },
              {
                key: "youtube",
                label: (
                  <>
                    <PlaySquare className="h-3.5 w-3.5" />
                    YouTube
                  </>
                ),
              },
            ]}
          />

          {activeImportJob && (
            <section
              aria-live="polite"
              className={`content-reveal surface-card space-y-3.5 p-5 ${
                activeImportJob.status === "error"
                  ? "border-red-400/35"
                  : activeImportJob.status === "completed"
                    ? "border-[var(--p-accent)]/35"
                    : ""
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {activeImportJob.status === "running" ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--p-accent)]" />
                  ) : activeImportJob.status === "completed" ? (
                    <Check className="h-4 w-4 shrink-0 text-[var(--p-accent)]" />
                  ) : (
                    <X className="h-4 w-4 shrink-0 text-red-400" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-white">
                      {activeImportJob.stage}
                    </p>
                    <p className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                      Importação · {activeImportJob.source === "youtube" ? "YouTube" : "Telegram"}
                      {activeImportJob.status === "running" && (
                        <span className="normal-case tracking-normal">
                          {" · "}
                          {hasPendingCoverUpload
                            ? "mantenha a aba aberta até enviar a capa personalizada"
                            : "pode sair ou recarregar que continua no servidor"}
                        </span>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2.5">
                  <span
                    className={`font-mono-num text-sm font-semibold ${
                      activeImportJob.status === "error"
                        ? "text-red-300"
                        : "text-[var(--p-accent)]"
                    }`}
                  >
                    {activeImportJob.percent}%
                  </span>
                  {activeImportJob.status !== "running" && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveImportJob(null);
                        try {
                          sessionStorage.removeItem(ACTIVE_IMPORT_JOB_STORAGE_KEY);
                        } catch {
                          // ignore
                        }
                      }}
                      aria-label="Fechar log de importação"
                      className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-300 ease-out ${
                    activeImportJob.status === "error" ? "bg-red-400" : "bg-[var(--p-accent)]"
                  }`}
                  style={{ width: `${Math.max(activeImportJob.status === "running" ? 4 : 0, activeImportJob.percent)}%` }}
                />
              </div>

              {activeImportJob.logs.length > 0 && (
                <div className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-3">
                  <div className="mb-2 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--p-muted)]">
                    <Terminal className="h-3 w-3 text-[var(--p-accent)]" />
                    Log da importação
                  </div>
                  <div className="font-mono-num max-h-36 space-y-1 overflow-y-auto pr-1 text-[11px] leading-relaxed">
                    {activeImportJob.logs.map((entry, idx) => (
                      <div key={`${entry.ts}-${idx}`} className="flex items-start gap-2">
                        <span className="shrink-0 text-[var(--p-muted)]">
                          [{formatImportLogTime(entry.ts)}]
                        </span>
                        <span
                          className={
                            entry.level === "error"
                              ? "text-red-300"
                              : entry.level === "ok"
                                ? "text-[var(--p-accent)]"
                                : "text-white/80"
                          }
                        >
                          {entry.message}
                        </span>
                      </div>
                    ))}
                    <div ref={importLogEndRef} />
                  </div>
                </div>
              )}

              {activeImportJob.status === "completed" && activeImportJob.result?.course_id && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--p-border)] pt-3">
                  <p className="font-mono-num text-xs text-[var(--p-muted)]">
                    <span className="font-medium text-white">{activeImportJob.result.title}</span>
                    {" · "}
                    {activeImportJob.result.modules_created} módulo(s) ·{" "}
                    {activeImportJob.result.lessons_added} aula(s)
                    {activeImportJob.result.attachments_added > 0
                      ? ` · ${activeImportJob.result.attachments_added} anexo(s)`
                      : ""}
                  </p>
                  <div className="flex items-center gap-2">
                    <Link
                      href={`/courses/${activeImportJob.result.course_id}/edit`}
                      className="btn-primary !min-h-[34px] text-xs"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Revisar / Editar curso
                    </Link>
                    <Link
                      href={`/courses/${activeImportJob.result.course_id}`}
                      className="btn-secondary !min-h-[34px] text-xs"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      Abrir curso
                    </Link>
                  </div>
                </div>
              )}
            </section>
          )}

          {importSourceTab === "telegram" && (
      /* 1. Telegram MTProto */
      <section className="surface-card space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Send className="h-4 w-4 text-[var(--p-accent)]" />
              <h2 className="text-base font-medium text-white">Conexão MTProto com o Telegram</h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--p-muted)]">
              Conecte sua conta pessoal para listar seus grupos e fazer streaming sob demanda.
            </p>
          </div>
          {tgStatus?.connected && (
            <div className="flex items-center gap-3">
              <span className="font-mono-num inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-3 py-1.5 text-xs text-[var(--p-accent)]">
                <Check className="h-3.5 w-3.5" />
                {tgStatus.connected_name || tgStatus.phone}
              </span>
              <button onClick={() => setConfirmTgLogoutOpen(true)} className="btn-secondary !min-h-[34px] text-xs">
                <LogOut className="h-3.5 w-3.5" />
                Desconectar
              </button>
            </div>
          )}
        </div>

        {tgMsg && (
          <p className="rounded-[8px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-4 py-2.5 text-xs text-[var(--p-accent)]">
            {tgMsg}
          </p>
        )}
        {tgErr && (
          <p role="alert" className="rounded-[8px] border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
            {tgErr}
          </p>
        )}

        {tgStatus === null ? (
          showTgSkeleton ? (
            <div className="content-reveal h-14 animate-pulse rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]" />
          ) : (
            <div className="h-14" aria-hidden="true" />
          )
        ) : !tgStatus.connected ? (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <form
              onSubmit={handleSaveConfig}
              className="space-y-3 rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-5"
            >
              <p className="font-mono-num text-xs text-[var(--p-muted)]">
                01 · Credenciais em{" "}
                <a
                  href="https://my.telegram.org"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2 transition-colors hover:text-white"
                >
                  my.telegram.org
                </a>
              </p>
              <input
                type="number"
                required
                value={apiId}
                onChange={(e) => setApiId(e.target.value)}
                placeholder="API ID (ex: 12345678)"
                className="field-input"
              />
              <input
                type="text"
                required
                value={apiHash}
                onChange={(e) => setApiHash(e.target.value)}
                placeholder="API Hash"
                className="field-input"
              />
              <button type="submit" disabled={savingConfig} aria-busy={savingConfig} className="btn-secondary">
                {savingConfig && <Loader2 className="h-4 w-4 animate-spin" />}
                {savingConfig
                  ? tgStatus?.configured
                    ? "Atualizando..."
                    : "Salvando..."
                  : tgStatus?.configured
                    ? "Atualizar credenciais"
                    : "Salvar credenciais"}
              </button>
            </form>

            <div className="space-y-3 rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-5">
              <p className="font-mono-num text-xs text-[var(--p-muted)]">
                02 · Autenticação da conta
              </p>
              {!codeSent ? (
                <form onSubmit={handleSendCode} className="space-y-3">
                  <PhoneInput
                    required
                    value={phone}
                    onChange={setPhone}
                    disabled={!tgStatus?.configured || sendingCode}
                  />
                  <button
                    type="submit"
                    disabled={!tgStatus?.configured || phone.length < 10 || sendingCode}
                    aria-busy={sendingCode}
                    className="btn-primary"
                  >
                    {sendingCode && <Loader2 className="h-4 w-4 animate-spin" />}
                    {sendingCode ? "Enviando código..." : "Enviar código de acesso"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyCode} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    disabled={verifyingCode}
                    placeholder="Código recebido no Telegram"
                    className="field-input"
                  />
                  {needs2FA && (
                    <input
                      type="password"
                      required
                      value={twoFaPassword}
                      onChange={(e) => setTwoFaPassword(e.target.value)}
                      disabled={verifyingCode}
                      placeholder="Senha 2FA do Telegram"
                      className="field-input"
                    />
                  )}
                  <button type="submit" disabled={verifyingCode} aria-busy={verifyingCode} className="btn-primary">
                    {verifyingCode && <Loader2 className="h-4 w-4 animate-spin" />}
                    {verifyingCode ? "Verificando..." : "Confirmar conexão"}
                  </button>
                </form>
              )}
            </div>
          </div>
        ) : null}

        {tgStatus?.connected && (
          <div className="space-y-4 border-t border-[var(--p-border)] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button onClick={handleLoadDialogs} disabled={loadingDialogs} className="btn-primary">
                <RefreshCw className={`h-4 w-4 ${loadingDialogs ? "animate-spin" : ""}`} />
                {dialogs.length > 0 ? "Atualizar grupos" : "Carregar grupos e canais"}
              </button>

              {dialogs.length > 0 && (
                <input
                  type="search"
                  value={dialogSearch}
                  onChange={(e) => setDialogSearch(e.target.value)}
                  placeholder="Filtrar grupo pelo nome..."
                  className="field-input sm:w-72"
                />
              )}
            </div>

            {filteredDialogs.length > 0 && (
              <div className="max-h-96 divide-y divide-[var(--p-border)] overflow-y-auto rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]">
                {filteredDialogs.map((d) => (
                  <div
                    key={d.chat_id}
                    className="flex flex-col gap-3 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">{d.title}</p>
                      <p className="font-mono-num truncate text-[11px] text-[var(--p-muted)]">
                        {d.chat_type} {d.username ? `· @${d.username}` : ""} · ID {d.chat_id}
                      </p>
                    </div>
                    <div className="flex flex-wrap shrink-0 items-center gap-2">
                      {d.already_imported && d.course_id && (
                        <Link href={`/courses/${d.course_id}`} className="btn-secondary !min-h-[34px] text-xs">
                          Abrir curso
                        </Link>
                      )}
                      <button
                        onClick={() =>
                          d.already_imported ? handleImportGroup(d.chat_id) : openImportModal(d)
                        }
                        disabled={isImportRunning}
                        className={
                          d.already_imported
                            ? "btn-secondary !min-h-[34px] text-xs"
                            : "btn-primary !min-h-[34px] text-xs"
                        }
                      >
                        <DownloadCloud className="h-3.5 w-3.5" />
                        {importingId === d.chat_id
                          ? "Importando..."
                          : d.already_imported
                          ? "Sincronizar"
                          : "Importar curso"}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
          )}

          {importSourceTab === "youtube" && (
      <section className="surface-card space-y-4 p-4 sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <PlaySquare className="h-4 w-4 text-[var(--p-accent)]" />
            <h2 className="text-base font-medium text-white">Importar Playlist do YouTube</h2>
          </div>
          <p className="mt-0.5 text-xs text-[var(--p-muted)]">
            Cole o link de uma playlist pública ou não listada. Na próxima etapa você escolhe destino, capa e quem pode ver.
          </p>
        </div>

        <form onSubmit={openYouTubeImportModal} className="flex flex-col gap-2.5 sm:flex-row">
          <input
            type="url"
            required
            value={ytPlaylistUrl}
            onChange={(e) => setYtPlaylistUrl(e.target.value)}
            disabled={isImportRunning}
            placeholder="https://www.youtube.com/playlist?list=..."
            className="field-input flex-1"
          />
          <button type="submit" disabled={isImportRunning || !ytPlaylistUrl.trim()} className="btn-primary shrink-0">
            <DownloadCloud className="h-4 w-4" />
            Configurar e importar
          </button>
        </form>

        {ytMsg && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-4 py-2.5 text-xs text-[var(--p-accent)]">
            <span>{ytMsg.text}</span>
            {ytMsg.courseId && (
              <Link
                href={`/courses/${ytMsg.courseId}`}
                className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 hover:text-white"
              >
                Abrir curso
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        )}
        {ytErr && (
          <p role="alert" className="rounded-[8px] border border-red-400/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
            {ytErr}
          </p>
        )}
      </section>
          )}
        </div>
      )}

      {/* TAB 2: CURSOS E ACESSO */}
      {activeTab === "courses" && (
        <section className="surface-card space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[var(--p-accent)]" />
                <h2 className="text-base font-medium text-white">Cursos e controle de acesso</h2>
              </div>
              <p className="mt-0.5 text-xs text-[var(--p-muted)]">
                Defina quem acessa cada curso ou arquive cursos concluídos (mantendo anotações e flashcards ativos).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {archivedCoursesCount > 0 && (
                <SlidingTabs
                  size="compact"
                  ariaLabel="Status de arquivamento dos cursos"
                  value={effectiveArchiveFilter}
                  onChange={setCourseArchiveFilter}
                  items={[
                    { key: "active", label: `Ativos (${activeCoursesCount})` },
                    { key: "archived", label: `Arquivados (${archivedCoursesCount})` },
                  ]}
                />
              )}
              <input
                type="search"
                value={courseSearch}
                onChange={(e) => setCourseSearch(e.target.value)}
                placeholder="Buscar curso..."
                className="field-input sm:w-64"
              />
            </div>
          </div>

          {filteredCourses.length === 0 ? (
            <div className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] py-12 text-center text-xs text-[var(--p-muted)]">
              {courses.length === 0
                ? "Nenhum curso importado ainda. Use a aba Importar para adicionar cursos do Telegram ou YouTube."
                : "Nenhum curso encontrado com esse filtro."}
            </div>
          ) : (
            <div className="divide-y divide-[var(--p-border)] rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]">
              {filteredCourses.map((c) => {
                const allowedCount = (c.allowed_user_ids || []).length;
                const isPrivate = Boolean(c.is_restricted) && allowedCount === 0;
                const isSelected = Boolean(c.is_restricted) && allowedCount > 0;
                const thumb = mediaUrl(c.cover_url);
                return (
                  <div
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 text-sm"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <div className="h-11 w-20 shrink-0 overflow-hidden rounded-[6px] border border-[var(--p-border)] bg-black">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--p-muted)]">
                            <ImageIcon className="h-4 w-4" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">{c.title}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                          {c.is_archived && (
                            <span className="inline-flex items-center gap-1 rounded-[4px] border border-white/15 bg-white/10 px-1.5 py-0.5 text-[10px] font-medium text-white/80">
                              <Archive className="h-2.5 w-2.5" />
                              Arquivado
                            </span>
                          )}
                          <span className="font-mono-num rounded-[4px] border border-[var(--p-border)] px-1.5 py-0.5 text-[10px] text-[var(--p-muted)]">
                            {c.source_type === "youtube" ? "YouTube" : "Telegram"}
                          </span>
                          <span className="font-mono-num text-[var(--p-muted)]">
                            {c.total_lessons} aula(s)
                          </span>
                          {isPrivate ? (
                            <span className="inline-flex items-center gap-1 rounded-[4px] border border-amber-400/30 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                              <Lock className="h-2.5 w-2.5" />
                              Privado (só admins)
                            </span>
                          ) : isSelected ? (
                            <span className="inline-flex items-center gap-1 rounded-[4px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--p-accent)]">
                              <ShieldCheck className="h-2.5 w-2.5" />
                              {allowedCount} membro(s)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-[4px] border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] font-medium text-white/80">
                              <Globe className="h-2.5 w-2.5" />
                              Público
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:shrink-0">
                      <button
                        type="button"
                        onClick={() => openCourseAccessModal(c)}
                        className="btn-primary !min-h-[36px] text-xs sm:!min-h-[34px]"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        Acesso
                      </button>
                      <button
                        type="button"
                        disabled={archivingCourseId === c.id}
                        onClick={() => handleToggleArchiveCourse(c)}
                        title={
                          c.is_archived
                            ? "Restaurar curso para o catálogo"
                            : "Arquivar curso (oculta do catálogo mantendo anotações e flashcards ativos)"
                        }
                        className="btn-secondary !min-h-[36px] text-xs sm:!min-h-[34px]"
                      >
                        {c.is_archived ? (
                          <>
                            <ArchiveRestore className="h-3.5 w-3.5 text-[var(--p-accent)]" />
                            Restaurar
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" />
                            Arquivar
                          </>
                        )}
                      </button>
                      <Link
                        href={`/courses/${c.id}/edit`}
                        className="btn-secondary !min-h-[36px] text-xs sm:!min-h-[34px]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Editar
                      </Link>
                      <Link
                        href={`/courses/${c.id}`}
                        className="btn-secondary !min-h-[36px] text-xs sm:!min-h-[34px]"
                      >
                        Abrir
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: USUÁRIOS */}
      {activeTab === "users" && (
        <section className="surface-card space-y-4 p-4 sm:p-6">
          <div>
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[var(--p-accent)]" />
              <h2 className="text-base font-medium text-white">Usuários privados</h2>
            </div>
            <p className="mt-0.5 text-xs text-[var(--p-muted)]">
              Cada conta acompanha o próprio progresso e anotações no catálogo compartilhado.
            </p>
          </div>

          <form onSubmit={handleCreateUser} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <input
              type="text"
              required
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              placeholder="Nome"
              className="field-input"
            />
            <input
              type="text"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={newUserUsername}
              onChange={(e) => setNewUserUsername(e.target.value)}
              placeholder="Usuário (ex: ana.silva)"
              className="field-input"
            />
            <input
              type="password"
              required
              minLength={6}
              value={newUserPass}
              onChange={(e) => setNewUserPass(e.target.value)}
              placeholder="Senha (mín. 6)"
              className="field-input"
            />
            <div className="flex gap-2">
              <select
                aria-label="Papel do usuário"
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as "MEMBER" | "ADMIN")}
                className="field-input"
              >
                <option value="MEMBER">Membro</option>
                <option value="ADMIN">Admin</option>
              </select>
              <button type="submit" className="btn-primary shrink-0">
                <Plus className="h-4 w-4" />
                Criar
              </button>
            </div>
          </form>

          <div className="divide-y divide-[var(--p-border)] rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]">
            {users.map((u) => {
              const totalLessons = u.total_lessons ?? 0;
              const completedLessons = u.completed_lessons ?? 0;
              const progressPct = Math.round(u.progress_percent ?? 0);
              return (
              <div key={u.id} className="flex items-center justify-between gap-3 px-4 py-3 text-xs transition hover:bg-white/[0.02]">
                <button
                  type="button"
                  onClick={() => openUserProgressModal(u)}
                  className="group min-w-0 flex-1 space-y-1 text-left cursor-pointer"
                  title="Ver progresso por curso"
                >
                  <p className="flex flex-wrap items-center gap-1.5 font-medium text-white group-hover:text-[var(--p-accent)] transition-colors">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        u.is_online
                          ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]"
                          : "bg-white/20"
                      }`}
                      title={u.is_online ? "Online agora" : "Offline"}
                    />
                    <span className="truncate">{u.name}</span>
                    {u.is_online && (
                      <span className="font-mono-num rounded-[4px] border border-emerald-400/30 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                        Online
                      </span>
                    )}
                    <span className="font-mono-num rounded-[4px] border border-[var(--p-border)] px-1.5 py-0.5 text-[10px] text-[var(--p-muted)]">
                      {u.role}
                    </span>
                    {u.is_blocked && (
                      <span className="font-mono-num rounded-[4px] border border-red-400/35 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-300">
                        BLOQUEADO
                      </span>
                    )}
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--p-muted)] opacity-60 transition sm:opacity-0 sm:group-hover:opacity-100" />
                  </p>
                  <p className="font-mono-num flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--p-muted)]">
                    <span>@{u.username}</span>
                    <span>·</span>
                    <span>
                      {u.is_online ? "Ativo agora" : `Último acesso: ${formatLastSeen(u.last_seen_at)}`}
                    </span>
                  </p>
                  {u.is_online && u.current_activity?.is_playing && u.current_activity?.lesson_title && (
                    <div className="mt-1 inline-flex max-w-full items-center gap-2 rounded-[6px] border border-[var(--p-accent)]/25 bg-[var(--p-accent)]/[0.07] px-2.5 py-1 text-[11px]">
                      <span className="flex h-3 items-end gap-[2px] shrink-0" aria-hidden="true">
                        <span className="eq-bar h-full w-[2px] rounded-full bg-[var(--p-accent)]" />
                        <span
                          className="eq-bar h-full w-[2px] rounded-full bg-[var(--p-accent)]"
                          style={{ animationDelay: "180ms" }}
                        />
                        <span
                          className="eq-bar h-full w-[2px] rounded-full bg-[var(--p-accent)]"
                          style={{ animationDelay: "360ms" }}
                        />
                      </span>
                      <span className="shrink-0 font-medium text-[var(--p-accent)]">
                        Assistindo:
                      </span>
                      <span className="truncate text-white/90">
                        {u.current_activity.course_title ? `${u.current_activity.course_title} · ` : ""}
                        {u.current_activity.lesson_code ? `${u.current_activity.lesson_code} ` : ""}
                        {u.current_activity.lesson_title}
                      </span>
                    </div>
                  )}
                  {totalLessons > 0 && (
                    <div className="flex items-center gap-2 pt-0.5">
                      <div className="h-1 w-24 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-[var(--p-accent)]"
                          style={{ width: `${Math.min(100, progressPct)}%` }}
                        />
                      </div>
                      <span className="font-mono-num text-[10px] text-[var(--p-muted)]">
                        {completedLessons}/{totalLessons} aulas ({progressPct}%)
                      </span>
                    </div>
                  )}
                </button>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditUserModal(u)}
                    aria-label={`Editar usuário ${u.name}`}
                    title="Editar usuário ou alterar senha"
                    className="flex h-9 w-9 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white sm:h-auto sm:w-auto sm:p-1.5 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {u.id !== user?.id && (
                    <button
                      type="button"
                      onClick={() => handleToggleUserBlock(u)}
                      aria-label={u.is_blocked ? `Liberar ${u.name}` : `Bloquear ${u.name}`}
                      title={u.is_blocked ? "Liberar acesso" : "Bloquear usuário"}
                      className={`flex h-9 w-9 items-center justify-center rounded-[6px] transition hover:bg-white/[0.06] sm:h-auto sm:w-auto sm:p-1.5 cursor-pointer ${
                        u.is_blocked
                          ? "text-[var(--p-accent)] hover:text-[var(--p-accent-hover)]"
                          : "text-[var(--p-muted)] hover:text-amber-300"
                      }`}
                    >
                      {u.is_blocked ? (
                        <Unlock className="h-3.5 w-3.5" />
                      ) : (
                        <Ban className="h-3.5 w-3.5" />
                      )}
                    </button>
                  )}
                  {u.id !== user?.id && (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteUser(u)}
                      aria-label={`Excluir usuário ${u.name}`}
                      title="Excluir usuário"
                      className="flex h-9 w-9 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-red-400 sm:h-auto sm:w-auto sm:p-1.5 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 4: SISTEMA (Tags, Downloads e Armazenamento) */}
      {activeTab === "system" && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="surface-card space-y-4 p-4 sm:p-6">
            <div className="flex items-center gap-2">
              <TagIcon className="h-4 w-4 text-[var(--p-accent)]" />
              <h2 className="text-base font-medium text-white">Tags de organização</h2>
            </div>

            <form onSubmit={handleCreateTag} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                placeholder="Ex: Programação, Inglês, Design..."
                className="field-input"
              />
              <button type="submit" className="btn-primary shrink-0">
                <Plus className="h-4 w-4" />
                Criar tag
              </button>
            </form>

            <div className="flex flex-wrap gap-2">
              {tags.map((t) => (
                <span
                  key={t.id}
                  className="inline-flex items-center gap-2 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2.5 py-1 text-xs text-white"
                >
                  {t.name}
                  <button
                    onClick={() => handleDeleteTag(t.id)}
                    aria-label={`Remover tag ${t.name}`}
                    className="text-[var(--p-muted)] hover:text-white"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </section>

          {storage && (
            <section className="surface-card space-y-4 p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HardDrive className="h-4 w-4 text-[var(--p-accent)]" />
                  <h2 className="text-base font-medium text-white">Armazenamento e cache</h2>
                </div>
                <button onClick={handleClearCache} className="btn-secondary !min-h-[34px] text-xs">
                  Limpar cache
                </button>
              </div>
              <div className="flex items-center justify-between gap-4 rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] px-4 py-3">
                <div>
                  <p className="text-xs font-medium text-white">Permitir download de vídeos</p>
                  <p className="mt-0.5 text-[11px] text-[var(--p-muted)]">
                    Quando desativado, oculta o botão de baixar vídeo e permite apenas streaming.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={downloadsEnabled}
                  data-on={downloadsEnabled ? "true" : "false"}
                  disabled={togglingDownloads}
                  onClick={handleToggleDownloads}
                  style={{ ["--toggle-travel" as string]: "20px" }}
                  className={`t-toggle relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border p-[3px] cursor-pointer disabled:opacity-50 ${
                    downloadsToggleInit ? "is-init" : ""
                  } ${
                    downloadsEnabled
                      ? "border-[var(--p-accent)] bg-[var(--p-accent)]"
                      : "border-[var(--p-border-strong)] bg-[var(--p-surface)]"
                  }`}
                >
                  <span
                    className={`t-toggle-thumb inline-block h-4 w-4 rounded-full ${
                      downloadsEnabled
                        ? "bg-[var(--p-accent-ink)]"
                        : "bg-white/60"
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-3.5">
                  <p className="text-[var(--p-muted)]">Cache streaming</p>
                  <p className="font-mono-num mt-1.5 text-sm font-medium text-white">
                    {formatBytes(storage.chunk_cache_bytes)}
                  </p>
                  <p className="font-mono-num mt-0.5 text-[10px] text-[var(--p-muted)]">
                    Máx {formatBytes(storage.chunk_cache_max_bytes)}
                  </p>
                </div>
                <div className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-3.5">
                  <p className="text-[var(--p-muted)]">Miniaturas</p>
                  <p className="font-mono-num mt-1.5 text-sm font-medium text-white">
                    {formatBytes(storage.thumbs_bytes)}
                  </p>
                </div>
              </div>
            </section>
          )}
        </div>
      )}
      {/* User per-course progress modal */}
      <AnimatedModal
        open={Boolean(inspectingUser)}
        onClose={() => setInspectingUser(null)}
        ariaLabel={modalInspectingUser ? `Progresso de ${modalInspectingUser.name}` : "Progresso do usuário"}
      >
        {modalInspectingUser && (
          <div className="surface-card flex max-h-[85dvh] w-full max-w-lg flex-col overflow-hidden shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--p-border)] p-5">
              <div>
                <p className="font-mono-num flex items-center gap-2 text-[11px] text-[var(--p-muted)]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      modalInspectingUser.is_online ? "bg-emerald-400" : "bg-white/20"
                    }`}
                  />
                  <span>
                    @{modalInspectingUser.username} ·{" "}
                    {modalInspectingUser.is_online
                      ? "Online agora"
                      : `Último acesso: ${formatLastSeen(modalInspectingUser.last_seen_at)}`}
                  </span>
                </p>
                <h2 className="mt-0.5 text-lg font-medium text-white">
                  Progresso de {modalInspectingUser.name}
                </h2>
                {modalInspectingUser.is_online &&
                  modalInspectingUser.current_activity?.is_playing &&
                  modalInspectingUser.current_activity?.lesson_title && (
                  <div className="mt-2 inline-flex max-w-full items-center gap-2 rounded-[6px] border border-[var(--p-accent)]/25 bg-[var(--p-accent)]/[0.08] px-2.5 py-1 text-[11px]">
                    <Play className="h-3 w-3 shrink-0 fill-current text-[var(--p-accent)]" />
                    <span className="truncate text-white/90">
                      {modalInspectingUser.current_activity.course_title
                        ? `${modalInspectingUser.current_activity.course_title} · `
                        : ""}
                      {modalInspectingUser.current_activity.lesson_title}
                    </span>
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspectingUser(null)}
                aria-label="Fechar"
                className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {loadingUserProgress ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="h-5 w-5 animate-spin text-[var(--p-accent)]" />
                </div>
              ) : inspectingCourses.length === 0 ? (
                <p className="py-10 text-center text-xs text-[var(--p-muted)]">
                  Este usuário ainda não iniciou nenhum curso.
                </p>
              ) : (
                <div className="space-y-3">
                  {inspectingCourses.map((c) => {
                    const pct = Math.round(c.progress_percent);
                    const statusLabel =
                      c.status === "completed"
                        ? "Concluído"
                        : c.status === "in_progress"
                          ? "Em andamento"
                          : "Não iniciado";
                    const statusClass =
                      c.status === "completed"
                        ? "border-[var(--p-accent)]/35 bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                        : c.status === "in_progress"
                          ? "border-white/20 bg-white/[0.06] text-white"
                          : "border-[var(--p-border)] bg-transparent text-[var(--p-muted)]";

                    return (
                      <div
                        key={c.course_id}
                        className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            href={`/courses/${c.course_id}`}
                            className="text-xs font-medium text-white transition hover:text-[var(--p-accent)]"
                          >
                            {c.title}
                          </Link>
                          <span
                            className={`font-mono-num shrink-0 rounded-[5px] border px-2 py-0.5 text-[10px] font-medium ${statusClass}`}
                          >
                            {statusLabel}
                          </span>
                        </div>

                        <div className="mt-2.5 flex items-center gap-3">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full bg-[var(--p-accent)] transition-all"
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                          <span className="font-mono-num shrink-0 text-[11px] text-white">
                            {pct}%
                          </span>
                        </div>

                        <div className="font-mono-num mt-1.5 flex items-center justify-between text-[10px] text-[var(--p-muted)]">
                          <span>
                            {c.completed_lessons}/{c.total_lessons} aulas concluídas
                          </span>
                          {c.last_watched_at && (
                            <span>Visto: {formatLastSeen(c.last_watched_at)}</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </AnimatedModal>

      {/* Edit user / change password modal */}
      <AnimatedModal
        open={Boolean(editingUser)}
        canClose={!savingUserEdit}
        onClose={() => setEditingUser(null)}
        ariaLabel="Editar usuário"
      >
        {modalEditingUser && (
          <form
            onSubmit={handleSaveUserEdit}
            className="surface-card max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono-num text-[11px] uppercase tracking-wider text-[var(--p-muted)]">
                  @{modalEditingUser.username}
                </p>
                <h2 className="mt-0.5 text-lg font-medium text-white">
                  Editar usuário e senha
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                disabled={savingUserEdit}
                aria-label="Fechar"
                className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Nome</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={editUserName}
                  onChange={(e) => setEditUserName(e.target.value)}
                  className="field-input"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Usuário</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={editUserUsername}
                  onChange={(e) => setEditUserUsername(e.target.value)}
                  className="field-input"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Papel</label>
                <select
                  value={editUserRole}
                  onChange={(e) => setEditUserRole(e.target.value as "MEMBER" | "ADMIN")}
                  className="field-input"
                >
                  <option value="MEMBER">Membro</option>
                  <option value="ADMIN">Admin</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-white/80">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--p-accent)]" />
                  Nova senha (opcional)
                </label>
                <input
                  type="password"
                  minLength={6}
                  value={editUserPass}
                  onChange={(e) => setEditUserPass(e.target.value)}
                  placeholder="Deixe em branco para manter a atual"
                  className="field-input"
                />
              </div>

              {userEditErr && (
                <p
                  role="alert"
                  className="rounded-[8px] border border-red-400/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300"
                >
                  {userEditErr}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--p-border)] pt-4">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                disabled={savingUserEdit}
                className="btn-secondary !min-h-[36px] text-xs"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={savingUserEdit}
                className="btn-primary !min-h-[36px] text-xs"
              >
                {savingUserEdit ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Salvar alterações
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </AnimatedModal>

      {/* Unified Import Modal (Telegram & YouTube) */}
      <AnimatedModal
        open={Boolean(importModal)}
        canClose={importingId === null && !ytImporting}
        onClose={closeImportModal}
        ariaLabel="Configurar importação"
      >
        {modalImportTarget && (() => {
          const isModalBusy = importingId !== null || ytImporting;
          const isYouTube = modalImportTarget.source === "youtube";
          return (
          <div className="surface-card max-h-[90dvh] w-full max-w-md space-y-5 overflow-y-auto p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono-num text-[11px] uppercase tracking-wider text-[var(--p-muted)]">
                  {isYouTube ? "Importar do YouTube" : "Importar do Telegram"}
                </p>
                <h2 className="mt-0.5 text-lg font-medium text-white">
                  Configurar importação
                </h2>
              </div>
              <button
                type="button"
                onClick={closeImportModal}
                disabled={isModalBusy}
                aria-label="Fechar"
                className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              {courses.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-white/80">Destino da importação</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isModalBusy}
                      onClick={() => setImportDestination("new_course")}
                      className={`rounded-[8px] border px-3 py-2 text-xs font-medium transition cursor-pointer ${
                        importDestination === "new_course"
                          ? "border-[var(--p-accent)] bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                          : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
                      }`}
                    >
                      Criar novo curso
                    </button>
                    <button
                      type="button"
                      disabled={isModalBusy}
                      onClick={() => {
                        setImportDestination("existing_course");
                        if (!importTargetCourseId && courses[0]) {
                          setImportTargetCourseId(courses[0].id);
                        }
                      }}
                      className={`rounded-[8px] border px-3 py-2 text-xs font-medium transition cursor-pointer ${
                        importDestination === "existing_course"
                          ? "border-[var(--p-accent)] bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                          : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
                      }`}
                    >
                      Módulo de curso existente
                    </button>
                  </div>

                  {importDestination === "existing_course" && (
                    <div>
                      <label
                        htmlFor="import-target-course"
                        className="mb-1.5 block text-xs font-medium text-white/80"
                      >
                        Curso de destino
                      </label>
                      <select
                        id="import-target-course"
                        value={importTargetCourseId}
                        onChange={(e) => setImportTargetCourseId(e.target.value)}
                        disabled={isModalBusy}
                        className="field-input"
                      >
                        {courses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="import-course-title"
                  className="mb-1.5 block text-xs font-medium text-white/80"
                >
                  {importDestination === "existing_course" ? "Nome do módulo" : "Título do curso"}
                </label>
                <input
                  id="import-course-title"
                  type="text"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  disabled={isModalBusy}
                  placeholder={isYouTube ? "Deixe vazio para usar o nome da playlist" : ""}
                  className="field-input"
                />
              </div>

              {importDestination === "new_course" && (
                <>
                  <div className="space-y-2.5">
                    <p className="text-xs font-medium text-white/80">Capa do curso</p>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        disabled={isModalBusy}
                        onClick={() => setImportCoverMode("auto")}
                        className={`flex flex-col items-start gap-1 rounded-[8px] border p-2.5 text-left transition cursor-pointer ${
                          importCoverMode === "auto"
                            ? "border-[var(--p-accent)] bg-[var(--p-accent)]/10 text-white"
                            : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
                        }`}
                      >
                        <Sparkles
                          className={`h-3.5 w-3.5 ${
                            importCoverMode === "auto" ? "text-[var(--p-accent)]" : ""
                          }`}
                        />
                        <span className="text-xs font-medium">Automática</span>
                      </button>

                      <button
                        type="button"
                        disabled={isModalBusy}
                        onClick={() => setImportCoverMode("upload")}
                        className={`flex flex-col items-start gap-1 rounded-[8px] border p-2.5 text-left transition cursor-pointer ${
                          importCoverMode === "upload"
                            ? "border-[var(--p-accent)] bg-[var(--p-accent)]/10 text-white"
                            : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
                        }`}
                      >
                        <ImageIcon
                          className={`h-3.5 w-3.5 ${
                            importCoverMode === "upload" ? "text-[var(--p-accent)]" : ""
                          }`}
                        />
                        <span className="text-xs font-medium">Arquivo</span>
                      </button>

                      <button
                        type="button"
                        disabled={isModalBusy}
                        onClick={() => setImportCoverMode("url")}
                        className={`flex flex-col items-start gap-1 rounded-[8px] border p-2.5 text-left transition cursor-pointer ${
                          importCoverMode === "url"
                            ? "border-[var(--p-accent)] bg-[var(--p-accent)]/10 text-white"
                            : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
                        }`}
                      >
                        <Search
                          className={`h-3.5 w-3.5 ${
                            importCoverMode === "url" ? "text-[var(--p-accent)]" : ""
                          }`}
                        />
                        <span className="text-xs font-medium">Buscar web</span>
                      </button>
                    </div>

                    {importCoverMode === "auto" && (
                      <div className="pt-1">
                        {isYouTube ? (
                          <div className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] px-3.5 py-3 text-xs text-[var(--p-muted)]">
                            Será usada automaticamente a miniatura do 1º vídeo da playlist. Se preferir, escolha <strong className="text-white">Arquivo</strong> ou <strong className="text-white">Buscar web</strong>.
                          </div>
                        ) : autoCoverLoading ? (
                          <div className="flex aspect-video w-full items-center justify-center gap-2 rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] text-xs text-[var(--p-muted)]">
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Carregando foto do grupo...
                          </div>
                        ) : autoCoverUrl ? (
                          <div className="space-y-1.5">
                            <div className="relative aspect-video w-full overflow-hidden rounded-[8px] border border-[var(--p-border)] bg-black">
                              <img
                                src={autoCoverUrl}
                                alt="Foto atual do grupo no Telegram"
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <p className="text-[11px] text-[var(--p-muted)]">
                              Esta é a foto atual do grupo no Telegram que será usada como capa.
                            </p>
                          </div>
                        ) : autoCoverMissing ? (
                          <div className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] px-3.5 py-3 text-xs text-[var(--p-muted)]">
                            Este grupo não possui foto de perfil — será usada a miniatura do 1º vídeo (ou capa padrão). Se preferir, escolha <strong className="text-white">Arquivo</strong> ou <strong className="text-white">Buscar web</strong>.
                          </div>
                        ) : null}
                      </div>
                    )}

                    {importCoverMode === "upload" && (
                      <div className="space-y-2.5 pt-1">
                        {importCoverPreview && (
                          <div className="relative aspect-video w-full overflow-hidden rounded-[8px] border border-[var(--p-border)] bg-black">
                            <img
                              src={importCoverPreview}
                              alt="Pré-visualização da capa"
                              className="h-full w-full object-cover"
                            />
                          </div>
                        )}
                        <label className="btn-secondary w-full cursor-pointer text-xs">
                          <Upload className="h-3.5 w-3.5" />
                          {importCoverFile ? importCoverFile.name : "Selecionar imagem (JPG, PNG ou WebP)"}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            disabled={isModalBusy}
                            onChange={(e) => handleSelectImportCover(e.target.files?.[0] || null)}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    )}

                    {importCoverMode === "url" && (
                      <div className="pt-1">
                        <CoverImagePicker
                          initialQuery={
                            importTitle || (modalImportTarget.source === "telegram" ? modalImportTarget.dialog.title : "")
                          }
                          selectedUrl={importCoverUrl}
                          onSelectUrl={setImportCoverUrl}
                          disabled={isModalBusy}
                          columns={2}
                        />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2 border-t border-[var(--p-border)] pt-3">
                    <p className="text-xs font-medium text-white/80">Quem pode ver este curso</p>
                    <AccessSelector
                      mode={importAccessMode}
                      onModeChange={setImportAccessMode}
                      selectedUserIds={importAllowedIds}
                      onToggleUser={(id) =>
                        setImportAllowedIds((prev) =>
                          prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                        )
                      }
                      members={memberUsers}
                      disabled={isModalBusy}
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--p-border)] pt-4">
              <button
                type="button"
                onClick={closeImportModal}
                disabled={isModalBusy}
                className="btn-secondary !min-h-[36px] text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  isModalBusy ||
                  (importDestination === "existing_course" && !importTargetCourseId) ||
                  (importDestination === "new_course" &&
                    ((importCoverMode === "upload" && !importCoverFile) ||
                      (importCoverMode === "url" && !importCoverUrl.trim().startsWith("http"))))
                }
                onClick={() => {
                  if (modalImportTarget.source === "youtube") {
                    handleConfirmYouTubeImport(modalImportTarget.playlistUrl);
                  } else {
                    handleImportGroup(
                      modalImportTarget.dialog.chat_id,
                      importDestination === "existing_course"
                        ? {
                            targetCourseId: importTargetCourseId,
                            moduleTitle: importTitle,
                          }
                        : {
                            customTitle: importTitle,
                            coverFile: importCoverMode === "upload" ? importCoverFile : null,
                            coverUrl: importCoverMode === "url" ? importCoverUrl : null,
                            isRestricted: importAccessMode !== "all",
                            allowedUserIds: importAccessMode === "selected" ? importAllowedIds : [],
                          }
                    );
                  }
                }}
                className="btn-primary !min-h-[36px] text-xs"
              >
                {isModalBusy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Importando...
                  </>
                ) : (
                  <>
                    <DownloadCloud className="h-3.5 w-3.5" />
                    {importDestination === "existing_course" ? "Adicionar módulo" : "Importar curso"}
                  </>
                )}
              </button>
            </div>
          </div>
          );
        })()}
      </AnimatedModal>

      {/* Quick Course Access Modal */}
      <AnimatedModal
        open={Boolean(accessModalCourse)}
        canClose={!savingAccess}
        onClose={() => setAccessModalCourse(null)}
        ariaLabel={
          modalAccessCourse ? `Controle de acesso — ${modalAccessCourse.title}` : "Controle de acesso"
        }
      >
        {modalAccessCourse && (
          <div className="surface-card max-h-[90dvh] w-full max-w-md space-y-5 overflow-y-auto p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono-num text-[11px] uppercase tracking-wider text-[var(--p-muted)]">
                  Controle de acesso
                </p>
                <h2 className="mt-0.5 truncate text-lg font-medium text-white">
                  {modalAccessCourse.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setAccessModalCourse(null)}
                disabled={savingAccess}
                aria-label="Fechar"
                className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <AccessSelector
              mode={accessModalMode}
              onModeChange={setAccessModalMode}
              selectedUserIds={accessModalUserIds}
              onToggleUser={(id) =>
                setAccessModalUserIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                )
              }
              members={memberUsers}
              disabled={savingAccess}
            />

            <div className="flex items-center justify-end gap-2 border-t border-[var(--p-border)] pt-4">
              <button
                type="button"
                onClick={() => setAccessModalCourse(null)}
                disabled={savingAccess}
                className="btn-secondary !min-h-[36px] text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveCourseAccess}
                disabled={savingAccess}
                className="btn-primary !min-h-[36px] text-xs"
              >
                {savingAccess ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Salvar acesso
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </AnimatedModal>

      <ConfirmModal
        open={confirmTgLogoutOpen}
        tone="warning"
        busy={loggingOutTg}
        title="Desconectar conta do Telegram?"
        description="Cursos importados de grupos privados desta conta deixarão de reproduzir até você reconectar uma conta com acesso a esses grupos."
        confirmLabel={loggingOutTg ? "Desconectando..." : "Desconectar"}
        onCancel={() => setConfirmTgLogoutOpen(false)}
        onConfirm={handleConfirmTelegramLogout}
      />

      <ConfirmModal
        open={Boolean(confirmDeleteUser)}
        tone="danger"
        busy={deletingUser}
        title="Excluir usuário permanentemente?"
        description={
          modalDeleteUser ? (
            <>
              A conta <strong className="text-white">{modalDeleteUser.name}</strong> (
              <span className="font-mono-num">@{modalDeleteUser.username}</span>) e todo o seu
              progresso, anotações e flashcards serão removidos.
            </>
          ) : (
            "Esta conta será removida permanentemente."
          )
        }
        confirmLabel={deletingUser ? "Excluindo..." : "Excluir usuário"}
        onCancel={() => setConfirmDeleteUser(null)}
        onConfirm={handleConfirmDeleteUser}
      />
    </div>
  );
}
