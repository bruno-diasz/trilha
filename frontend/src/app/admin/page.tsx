"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  DownloadCloud,
  HardDrive,
  LogOut,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  apiFetch,
  ApiError,
  StorageStats,
  Tag,
  TelegramDialog,
  TelegramStatus,
  User,
} from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { PhoneInput } from "@/components/PhoneInput";
import { formatBytes } from "@/lib/format";

export default function AdminPage() {
  const { user } = useAuth();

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

  const [dialogs, setDialogs] = useState<TelegramDialog[]>([]);
  const [dialogSearch, setDialogSearch] = useState("");
  const [loadingDialogs, setLoadingDialogs] = useState(false);
  const [importingId, setImportingId] = useState<number | null>(null);

  const [users, setUsers] = useState<User[]>([]);
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPass, setNewUserPass] = useState("");
  const [newUserRole, setNewUserRole] = useState<"MEMBER" | "ADMIN">("MEMBER");

  const [tags, setTags] = useState<Tag[]>([]);
  const [newTagName, setNewTagName] = useState("");

  const [storage, setStorage] = useState<StorageStats | null>(null);

  const loadAll = useCallback(async () => {
    const [st, u, t, stor] = await Promise.all([
      apiFetch<TelegramStatus>("/api/telegram/status"),
      apiFetch<User[]>("/api/auth/users"),
      apiFetch<Tag[]>("/api/courses/tags"),
      apiFetch<StorageStats>("/api/admin/storage"),
    ]);
    setTgStatus(st);
    setUsers(u);
    setTags(t);
    setStorage(stor);
  }, []);

  useEffect(() => {
    if (user?.role === "ADMIN") {
      loadAll();
    }
  }, [user, loadAll]);

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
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
    }
  }

  async function handleSendCode(e: React.FormEvent) {
    e.preventDefault();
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
    }
  }

  async function handleVerifyCode(e: React.FormEvent) {
    e.preventDefault();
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

  async function handleImportGroup(chatId: number) {
    setImportingId(chatId);
    setTgErr(null);
    setTgMsg(null);
    try {
      const res = await apiFetch<{ title: string; lessons_added: number; modules_created: number }>(
        "/api/telegram/import",
        {
          method: "POST",
          body: JSON.stringify({ chat_id: chatId }),
        }
      );
      setTgMsg(
        `Curso "${res.title}" importado com ${res.lessons_added} aula(s) e ${res.modules_created} módulo(s).`
      );
      await handleLoadDialogs();
    } catch (err) {
      setTgErr(err instanceof ApiError ? err.message : "Erro ao importar grupo");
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
        email: newUserEmail,
        password: newUserPass,
        role: newUserRole,
      }),
    });
    setNewUserName("");
    setNewUserEmail("");
    setNewUserPass("");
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
          Administração
        </p>
        <h1 className="mt-1 text-3xl text-white">Telegram, usuários e cache</h1>
      </div>

      {/* 1. Telegram MTProto */}
      <section className="surface-card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-medium text-white">Conexão MTProto com o Telegram</h2>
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

        {!tgStatus?.connected && (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <form
              onSubmit={handleSaveConfig}
              className="space-y-3 rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-5"
            >
              <p className="font-mono-num text-xs text-[var(--p-muted)]">
                01 · Credenciais em my.telegram.org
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
              <button type="submit" className="btn-secondary">
                {tgStatus?.configured ? "Atualizar credenciais" : "Salvar credenciais"}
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
                    disabled={!tgStatus?.configured}
                  />
                  <button type="submit" disabled={!tgStatus?.configured || phone.length < 10} className="btn-primary">
                    Enviar código de acesso
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyCode} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Código recebido no Telegram"
                    className="field-input"
                  />
                  {needs2FA && (
                    <input
                      type="password"
                      required
                      value={twoFaPassword}
                      onChange={(e) => setTwoFaPassword(e.target.value)}
                      placeholder="Senha 2FA do Telegram"
                      className="field-input"
                    />
                  )}
                  <button type="submit" className="btn-primary">
                    Confirmar conexão
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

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
                        onClick={() => handleImportGroup(d.chat_id)}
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
            <h2 className="text-base font-medium text-white">Usuários privados</h2>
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
              type="email"
              required
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              placeholder="E-mail"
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
            {users.map((u) => (
              <div key={u.id} className="flex items-center justify-between px-4 py-3 text-xs">
                <div>
                  <p className="font-medium text-white">
                    {u.name}{" "}
                    <span className="font-mono-num ml-1.5 rounded-[4px] border border-[var(--p-border)] px-1.5 py-0.5 text-[10px] text-[var(--p-muted)]">
                      {u.role}
                    </span>
                  </p>
                  <p className="mt-0.5 text-[var(--p-muted)]">{u.email}</p>
                </div>
                {u.id !== user?.id && (
                  <button
                    onClick={() => handleDeleteUser(u.id)}
                    aria-label={`Excluir usuário ${u.name}`}
                    className="text-[var(--p-muted)] transition hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-6">
          <section className="surface-card space-y-4 p-6">
            <h2 className="text-base font-medium text-white">Tags de organização</h2>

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
              <div className="grid grid-cols-3 gap-3 text-xs">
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
                  <p className="text-[var(--p-muted)]">Aulas offline</p>
                  <p className="font-mono-num mt-1.5 text-sm font-medium text-white">
                    {formatBytes(storage.offline_bytes)}
                  </p>
                  <p className="font-mono-num mt-0.5 text-[10px] text-[var(--p-muted)]">
                    {storage.offline_lessons_count} aula(s)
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
    </div>
  );
}
