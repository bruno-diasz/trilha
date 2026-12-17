"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ChevronDown, KeyRound, Loader2, LogOut, ShieldCheck, User as UserIcon, X } from "lucide-react";
import { apiFetch, ApiError, FlashcardStats } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { PomodoroTimer } from "@/components/PomodoroTimer";
import { TrilhaLogo } from "@/components/TrilhaLogo";

export function Navbar() {
  const { user, logout, refreshUser } = useAuth();
  const pathname = usePathname();

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordErr, setPasswordErr] = useState<string | null>(null);
  const [passwordOk, setPasswordOk] = useState(false);
  const [dueCount, setDueCount] = useState(0);

  useEffect(() => {
    if (!user || pathname === "/login") return;
    const refreshDue = () => {
      apiFetch<FlashcardStats>("/api/flashcards/stats")
        .then((st) => setDueCount(st.due_count))
        .catch(() => {});
    };
    refreshDue();
    window.addEventListener("trilha-flashcards-changed", refreshDue);
    return () => window.removeEventListener("trilha-flashcards-changed", refreshDue);
  }, [user, pathname]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    function handleOutside(e: MouseEvent) {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setAccountMenuOpen(false);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [accountMenuOpen]);

  if (!user || pathname === "/login") return null;

  const mustChange = Boolean(user.must_change_password);
  const modalOpen = mustChange || showProfileModal;

  function openModal() {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordErr(null);
    setPasswordOk(false);
    setShowProfileModal(true);
  }

  function closeModal() {
    if (mustChange || savingPassword) return;
    setShowProfileModal(false);
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordErr(null);
    setPasswordOk(false);

    if (newPassword !== confirmPassword) {
      setPasswordErr("As senhas não coincidem.");
      return;
    }

    setSavingPassword(true);
    try {
      await apiFetch("/api/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          ...(mustChange ? {} : { current_password: currentPassword }),
          new_password: newPassword,
        }),
      });
      await refreshUser();
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordOk(true);
      setTimeout(() => {
        setShowProfileModal(false);
        setPasswordOk(false);
      }, 900);
    } catch (err) {
      setPasswordErr(err instanceof ApiError ? err.message : "Erro ao alterar senha.");
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-[var(--p-border)] bg-[#0f0f0f]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex min-w-0 items-center gap-3 sm:gap-8">
            <Link href="/" aria-label="Trilha — Página inicial" className="shrink-0">
              <TrilhaLogo size={28} />
            </Link>

            <nav aria-label="Navegação principal" className="flex items-center gap-0.5 sm:gap-1">
              <Link
                href="/"
                className={`inline-flex min-h-[38px] items-center rounded-[8px] px-2.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                  pathname === "/"
                    ? "bg-[var(--p-surface)] text-white"
                    : "text-[var(--p-muted)] hover:text-white"
                }`}
              >
                Catálogo
              </Link>
              <Link
                href="/notes"
                className={`inline-flex min-h-[38px] items-center rounded-[8px] px-2.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                  pathname.startsWith("/notes")
                    ? "bg-[var(--p-surface)] text-white"
                    : "text-[var(--p-muted)] hover:text-white"
                }`}
              >
                Anotações
              </Link>
              <Link
                href="/review"
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] px-2.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                  pathname.startsWith("/review")
                    ? "bg-[var(--p-surface)] text-white"
                    : "text-[var(--p-muted)] hover:text-white"
                }`}
              >
                Revisão
                {dueCount > 0 && (
                  <span className="font-mono-num rounded-full bg-[var(--p-accent)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--p-accent-ink)]">
                    {dueCount > 99 ? "99+" : dueCount}
                  </span>
                )}
              </Link>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <PomodoroTimer />

            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setAccountMenuOpen((o) => !o)}
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                className={`inline-flex min-h-[36px] items-center gap-2 rounded-[8px] border px-2.5 text-xs transition cursor-pointer ${
                  accountMenuOpen
                    ? "border-[var(--p-border)] bg-[var(--p-surface)] text-white"
                    : "border-transparent text-white/85 hover:border-[var(--p-border)] hover:bg-[var(--p-surface)] hover:text-white"
                }`}
              >
                <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[var(--p-border)] bg-[var(--p-surface)] text-[var(--p-accent)]">
                  <UserIcon className="h-3.5 w-3.5" />
                </span>
                <span className="hidden max-w-[140px] truncate md:inline">{user.name}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-[var(--p-muted)] transition-transform ${
                    accountMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {accountMenuOpen && (
                <div
                  role="menu"
                  className="surface-card absolute right-0 mt-2 w-56 overflow-hidden p-1.5 shadow-2xl"
                >
                  <div className="border-b border-[var(--p-border)] px-3 py-2">
                    <p className="truncate text-xs font-medium text-white">{user.name}</p>
                    <p className="font-mono-num truncate text-[11px] text-[var(--p-muted)]">
                      @{user.username} · {user.role === "ADMIN" ? "Admin" : "Membro"}
                    </p>
                  </div>
                  <div className="pt-1">
                    {user.role === "ADMIN" && (
                      <Link
                        href="/admin"
                        role="menuitem"
                        onClick={() => setAccountMenuOpen(false)}
                        className={`flex w-full items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-xs transition ${
                          pathname.startsWith("/admin")
                            ? "bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                            : "text-white/90 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        <ShieldCheck className="h-3.5 w-3.5 text-[var(--p-accent)]" />
                        Painel Admin
                      </Link>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        openModal();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-xs text-white/90 transition hover:bg-white/5 hover:text-white cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-[var(--p-accent)]" />
                      Alterar senha
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setAccountMenuOpen(false);
                        logout();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-xs text-red-300 transition hover:bg-red-500/10 cursor-pointer"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sair da conta
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Profile / Change Password Modal (mandatory when must_change_password is true) */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={mustChange ? "Defina sua nova senha" : "Alterar senha"}
          onClick={closeModal}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleChangePassword}
            onClick={(e) => e.stopPropagation()}
            className="surface-card w-full max-w-md space-y-5 p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
                  @{user.username} · {user.name}
                </p>
                <h2 className="mt-0.5 flex items-center gap-2 text-lg font-medium text-white">
                  <KeyRound className="h-4 w-4 text-[var(--p-accent)]" />
                  {mustChange ? "Defina sua nova senha" : "Alterar minha senha"}
                </h2>
                {mustChange && (
                  <p className="mt-1 text-xs text-[var(--p-muted)]">
                    Você entrou com uma senha temporária. Escolha uma senha pessoal para continuar.
                  </p>
                )}
              </div>
              {!mustChange && (
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={savingPassword}
                  aria-label="Fechar"
                  className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="space-y-3">
              {!mustChange && (
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-white/80">
                    Senha atual
                  </label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    disabled={savingPassword}
                    className="field-input"
                  />
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">
                  Nova senha
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoFocus={mustChange}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  disabled={savingPassword}
                  placeholder="Mínimo de 6 caracteres"
                  className="field-input"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">
                  Confirmar nova senha
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  disabled={savingPassword}
                  placeholder="Repita a nova senha"
                  className="field-input"
                />
              </div>

              {passwordErr && (
                <p
                  role="alert"
                  className="rounded-[8px] border border-red-400/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300"
                >
                  {passwordErr}
                </p>
              )}

              {passwordOk && (
                <p className="rounded-[8px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 px-3.5 py-2 text-xs text-[var(--p-accent)]">
                  Senha atualizada com sucesso!
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--p-border)] pt-4">
              {!mustChange ? (
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={savingPassword}
                  className="btn-secondary !min-h-[36px] text-xs"
                >
                  Cancelar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={logout}
                  disabled={savingPassword}
                  className="btn-secondary !min-h-[36px] text-xs"
                >
                  Sair
                </button>
              )}
              <button
                type="submit"
                disabled={savingPassword || !newPassword || !confirmPassword}
                className="btn-primary !min-h-[36px] text-xs"
              >
                {savingPassword ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Salvar nova senha
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
