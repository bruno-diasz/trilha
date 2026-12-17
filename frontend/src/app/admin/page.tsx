"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Ban,
  Check,
  ChevronRight,
  DownloadCloud,
  HardDrive,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Tag as TagIcon,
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
  getToken,
  StorageStats,
  Tag,
  TelegramDialog,
  TelegramStatus,
  User,
} from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { PhoneInput } from "@/components/PhoneInput";
import { CoverImagePicker } from "@/components/CoverImagePicker";
import { formatBytes } from "@/lib/format";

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

export default function AdminPage() {
  const { user, refreshUser } = useAuth();

  const [tgStatus, setTgStatus] = useState<TelegramStatus | null>(null);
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
  const [importModalDialog, setImportModalDialog] = useState<TelegramDialog | null>(null);
  const [importTitle, setImportTitle] = useState("");
  const [importCoverMode, setImportCoverMode] = useState<"auto" | "upload" | "url">("auto");
  const [importCoverFile, setImportCoverFile] = useState<File | null>(null);
  const [importCoverPreview, setImportCoverPreview] = useState<string | null>(null);
  const [importCoverUrl, setImportCoverUrl] = useState("");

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
  const [togglingDownloads, setTogglingDownloads] = useState(false);

  const loadAll = useCallback(async () => {
    const [st, u, t, stor, appCfg] = await Promise.all([
      apiFetch<TelegramStatus>("/api/telegram/status"),
      apiFetch<User[]>("/api/auth/users"),
      apiFetch<Tag[]>("/api/courses/tags"),
      apiFetch<StorageStats>("/api/admin/storage"),
      apiFetch<{ downloads_enabled: boolean }>("/api/settings").catch(() => ({
        downloads_enabled: true,
      })),
    ]);
    setTgStatus(st);
    setUsers(u);
    setTags(t);
    setStorage(stor);
    setDownloadsEnabled(appCfg.downloads_enabled);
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

  async function handleTelegramLogout() {
    await apiFetch("/api/telegram/logout", { method: "POST" });
    setDialogs([]);
    await loadAll();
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

  function openImportModal(dialog: TelegramDialog) {
    setImportModalDialog(dialog);
    setImportTitle(dialog.title);
    setImportCoverMode("auto");
    setImportCoverFile(null);
    setImportCoverUrl("");
    if (importCoverPreview) URL.revokeObjectURL(importCoverPreview);
    setImportCoverPreview(null);
  }

  function closeImportModal() {
    if (importingId !== null) return;
    setImportModalDialog(null);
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
    options?: { customTitle?: string; coverFile?: File | null; coverUrl?: string | null }
  ) {
    setImportingId(chatId);
    setTgErr(null);
    setTgMsg(null);
    try {
      const res = await apiFetch<{
        course_id: string;
        title: string;
        lessons_added: number;
        modules_created: number;
      }>("/api/telegram/import", {
        method: "POST",
        body: JSON.stringify({
          chat_id: chatId,
          ...(options?.customTitle?.trim() ? { custom_title: options.customTitle.trim() } : {}),
        }),
      });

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
      setImportModalDialog(null);
      setImportCoverFile(null);
      setImportCoverUrl("");
      if (importCoverPreview) {
        URL.revokeObjectURL(importCoverPreview);
        setImportCoverPreview(null);
      }
      await handleLoadDialogs();
    } catch (err) {
      setTgErr(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Erro ao importar grupo"
      );
    } finally {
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

  async function handleToggleUserBlock(target: User) {
    await apiFetch(`/api/auth/users/${target.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_blocked: !target.is_blocked }),
    });
    await loadAll();
  }

  async function handleDeleteUser(id: string) {
    await apiFetch(`/api/auth/users/${id}`, { method: "DELETE" });
    await loadAll();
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

  return (
    <div className="mx-auto max-w-[1360px] space-y-8 px-5 py-10 sm:px-8">
      <div data-enter className="border-b border-[var(--p-border)] pb-6">
        <p className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
          Configurações
        </p>
        <h1 className="mt-1 text-3xl text-white">Telegram, usuários e cache</h1>
      </div>

      {/* 1. Telegram MTProto */}
      <section className="surface-card space-y-5 p-6">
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
              <button onClick={handleTelegramLogout} className="btn-secondary !min-h-[34px] text-xs">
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
          <div className="h-14 animate-pulse rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)]" />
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
                    className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-white">{d.title}</p>
                      <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
                        {d.chat_type} {d.username ? `· @${d.username}` : ""} · ID {d.chat_id}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {d.already_imported && d.course_id && (
                        <Link href={`/courses/${d.course_id}`} className="btn-secondary !min-h-[34px] text-xs">
                          Abrir curso
                        </Link>
                      )}
                      <button
                        onClick={() =>
                          d.already_imported ? handleImportGroup(d.chat_id) : openImportModal(d)
                        }
                        disabled={importingId === d.chat_id}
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

      {/* 2. Users + Tags & Storage */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="surface-card space-y-4 p-6">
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
                  <p className="flex items-center gap-1.5 font-medium text-white group-hover:text-[var(--p-accent)] transition-colors">
                    <span className="truncate">{u.name}</span>
                    <span className="font-mono-num rounded-[4px] border border-[var(--p-border)] px-1.5 py-0.5 text-[10px] text-[var(--p-muted)]">
                      {u.role}
                    </span>
                    {u.is_blocked && (
                      <span className="font-mono-num rounded-[4px] border border-red-400/35 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-300">
                        BLOQUEADO
                      </span>
                    )}
                    <ChevronRight className="h-3.5 w-3.5 text-[var(--p-muted)] opacity-0 transition group-hover:opacity-100" />
                  </p>
                  <p className="font-mono-num flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--p-muted)]">
                    <span>@{u.username}</span>
                    <span>·</span>
                    <span>Último acesso: {formatLastSeen(u.last_seen_at)}</span>
                  </p>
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
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openEditUserModal(u)}
                    aria-label={`Editar usuário ${u.name}`}
                    title="Editar usuário ou alterar senha"
                    className="rounded-[6px] p-1.5 text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  {u.id !== user?.id && (
                    <button
                      type="button"
                      onClick={() => handleToggleUserBlock(u)}
                      aria-label={u.is_blocked ? `Liberar ${u.name}` : `Bloquear ${u.name}`}
                      title={u.is_blocked ? "Liberar acesso" : "Bloquear usuário"}
                      className={`rounded-[6px] p-1.5 transition hover:bg-white/[0.06] cursor-pointer ${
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
                      onClick={() => handleDeleteUser(u.id)}
                      aria-label={`Excluir usuário ${u.name}`}
                      title="Excluir usuário"
                      className="rounded-[6px] p-1.5 text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-red-400 cursor-pointer"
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

        <div className="space-y-6">
          <section className="surface-card space-y-4 p-6">
            <div className="flex items-center gap-2">
              <TagIcon className="h-4 w-4 text-[var(--p-accent)]" />
              <h2 className="text-base font-medium text-white">Tags de organização</h2>
            </div>

            <form onSubmit={handleCreateTag} className="flex gap-2">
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
            <section className="surface-card space-y-4 p-6">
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
                  disabled={togglingDownloads}
                  onClick={handleToggleDownloads}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition cursor-pointer disabled:opacity-50 ${
                    downloadsEnabled
                      ? "border-[var(--p-accent)] bg-[var(--p-accent)]"
                      : "border-[var(--p-border-strong)] bg-[var(--p-surface)]"
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full transition ${
                      downloadsEnabled
                        ? "translate-x-5.5 bg-[var(--p-accent-ink)]"
                        : "translate-x-1 bg-white/60"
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
      </div>
      {/* User per-course progress modal */}
      {inspectingUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Progresso de ${inspectingUser.name}`}
          onClick={() => setInspectingUser(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="surface-card flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--p-border)] p-5">
              <div>
                <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
                  @{inspectingUser.username} · Último acesso: {formatLastSeen(inspectingUser.last_seen_at)}
                </p>
                <h2 className="mt-0.5 text-lg font-medium text-white">
                  Progresso de {inspectingUser.name}
                </h2>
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
        </div>
      )}

      {/* Edit user / change password modal */}
      {editingUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Editar usuário"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleSaveUserEdit}
            className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono-num text-[11px] uppercase tracking-wider text-[var(--p-muted)]">
                  @{editingUser.username}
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
        </div>
      )}

      {/* Import course modal with cover choice */}
      {importModalDialog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Importar curso"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div className="surface-card w-full max-w-md space-y-5 p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono-num text-[11px] uppercase tracking-wider text-[var(--p-muted)]">
                  Importar do Telegram
                </p>
                <h2 className="mt-0.5 text-lg font-medium text-white">
                  Configurar capa e título
                </h2>
              </div>
              <button
                type="button"
                onClick={closeImportModal}
                disabled={importingId !== null}
                aria-label="Fechar"
                className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="import-course-title"
                  className="mb-1.5 block text-xs font-medium text-white/80"
                >
                  Título do curso
                </label>
                <input
                  id="import-course-title"
                  type="text"
                  value={importTitle}
                  onChange={(e) => setImportTitle(e.target.value)}
                  disabled={importingId !== null}
                  className="field-input"
                />
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-medium text-white/80">Capa do curso</p>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={importingId !== null}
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
                    disabled={importingId !== null}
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
                    disabled={importingId !== null}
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
                        disabled={importingId !== null}
                        onChange={(e) => handleSelectImportCover(e.target.files?.[0] || null)}
                        className="sr-only"
                      />
                    </label>
                  </div>
                )}

                {importCoverMode === "url" && (
                  <div className="pt-1">
                    <CoverImagePicker
                      initialQuery={importTitle || importModalDialog.title}
                      selectedUrl={importCoverUrl}
                      onSelectUrl={setImportCoverUrl}
                      disabled={importingId !== null}
                      columns={2}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--p-border)] pt-4">
              <button
                type="button"
                onClick={closeImportModal}
                disabled={importingId !== null}
                className="btn-secondary !min-h-[36px] text-xs"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={
                  importingId !== null ||
                  (importCoverMode === "upload" && !importCoverFile) ||
                  (importCoverMode === "url" && !importCoverUrl.trim().startsWith("http"))
                }
                onClick={() =>
                  handleImportGroup(importModalDialog.chat_id, {
                    customTitle: importTitle,
                    coverFile: importCoverMode === "upload" ? importCoverFile : null,
                    coverUrl: importCoverMode === "url" ? importCoverUrl : null,
                  })
                }
                className="btn-primary !min-h-[36px] text-xs"
              >
                {importingId !== null ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Importando...
                  </>
                ) : (
                  <>
                    <DownloadCloud className="h-3.5 w-3.5" />
                    Importar curso
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
