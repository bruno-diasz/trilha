"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Check,
  ChevronDown,
  FileText,
  KeyRound,
  Layers,
  Loader2,
  LogOut,
  ShieldCheck,
  User as UserIcon,
  X,
} from "lucide-react";
import { apiFetch, ApiError, FlashcardStats } from "@/lib/api";
import { AnimatedModal } from "@/components/AnimatedModal";
import { useAuth } from "@/components/AuthProvider";
import { PomodoroTimer } from "@/components/PomodoroTimer";
import { TrilhaLogo } from "@/components/TrilhaLogo";

export function Navbar() {
  const { user, logout, refreshUser } = useAuth();
  const pathname = usePathname();

  const [showProfileModal, setShowProfileModal] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountMenuClosing, setAccountMenuClosing] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const accountCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const passwordFieldsRef = useRef<HTMLDivElement>(null);
  const passwordShakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordErr, setPasswordErr] = useState<string | null>(null);
  const [passwordOk, setPasswordOk] = useState(false);
  const [dueCount, setDueCount] = useState(0);
  const lastPositiveDueRef = useRef(0);
  if (dueCount > 0) lastPositiveDueRef.current = dueCount;
  const badgeDisplayCount = dueCount > 0 ? dueCount : lastPositiveDueRef.current;
  const navPillRef = useRef<HTMLSpanElement>(null);
  const navLinkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const prevNavKeyRef = useRef<string | null>(null);

  const activeNavKey =
    pathname === "/"
      ? "catalog"
      : pathname.startsWith("/notes")
        ? "notes"
        : pathname.startsWith("/review")
          ? "review"
          : null;

  const activeNavKeyRef = useRef<string | null>(activeNavKey);
  activeNavKeyRef.current = activeNavKey;

  useLayoutEffect(() => {
    const pill = navPillRef.current;
    if (!pill) return;
    if (!activeNavKey) {
      pill.style.opacity = "0";
      prevNavKeyRef.current = null;
      return;
    }
    const target = navLinkRefs.current[activeNavKey];
    if (!target || target.offsetWidth === 0) return;
    const shouldAnimate = prevNavKeyRef.current !== null && prevNavKeyRef.current !== activeNavKey;
    if (!shouldAnimate) {
      pill.style.transition = "none";
      pill.style.transform = `translateX(${target.offsetLeft}px)`;
      pill.style.width = `${target.offsetWidth}px`;
      void pill.offsetWidth;
      pill.style.transition = "";
    } else {
      pill.style.transition = "";
      pill.style.transform = `translateX(${target.offsetLeft}px)`;
      pill.style.width = `${target.offsetWidth}px`;
    }
    pill.style.opacity = "1";
    prevNavKeyRef.current = activeNavKey;
  }, [activeNavKey, user]);

  useEffect(() => {
    const snapNavPill = () => {
      const pill = navPillRef.current;
      const key = activeNavKeyRef.current;
      if (!pill || !key) return;
      const target = navLinkRefs.current[key];
      if (!target || target.offsetWidth === 0) return;
      pill.style.transition = "none";
      pill.style.transform = `translateX(${target.offsetLeft}px)`;
      pill.style.width = `${target.offsetWidth}px`;
      void pill.offsetWidth;
      pill.style.transition = "";
      pill.style.opacity = "1";
    };
    window.addEventListener("resize", snapNavPill);
    document.fonts?.ready?.then(snapNavPill).catch(() => {});
    return () => window.removeEventListener("resize", snapNavPill);
  }, []);

  const closeAccountMenu = useCallback(() => {
    setAccountMenuOpen((prev) => {
      if (!prev) return prev;
      setAccountMenuClosing(true);
      const closeMs =
        parseFloat(
          getComputedStyle(document.documentElement).getPropertyValue("--dropdown-close-dur")
        ) || 150;
      if (accountCloseTimerRef.current) clearTimeout(accountCloseTimerRef.current);
      accountCloseTimerRef.current = setTimeout(() => {
        setAccountMenuClosing(false);
      }, closeMs);
      return false;
    });
  }, []);

  function toggleAccountMenu() {
    if (accountMenuOpen) {
      closeAccountMenu();
    } else {
      if (accountCloseTimerRef.current) clearTimeout(accountCloseTimerRef.current);
      setAccountMenuClosing(false);
      setAccountMenuOpen(true);
    }
  }

  function triggerPasswordShake() {
    const el = passwordFieldsRef.current;
    if (!el) return;
    const cs = getComputedStyle(document.documentElement);
    const ms = (prop: string, fb: number) => {
      const v = parseFloat(cs.getPropertyValue(prop));
      return Number.isFinite(v) ? v : fb;
    };
    el.classList.remove("is-shaking");
    void el.offsetWidth;
    el.classList.add("is-shaking");
    const shakeMs = ms("--shake-dur-a", 80) * 2 + ms("--shake-dur-b", 60) * 2;
    if (passwordShakeTimerRef.current) clearTimeout(passwordShakeTimerRef.current);
    passwordShakeTimerRef.current = setTimeout(() => {
      el.classList.remove("is-shaking");
    }, shakeMs + 20);
  }

  useEffect(() => {
    return () => {
      if (accountCloseTimerRef.current) clearTimeout(accountCloseTimerRef.current);
      if (passwordShakeTimerRef.current) clearTimeout(passwordShakeTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!user || pathname === "/login") return;
    const refreshDue = () => {
      const tzOffset = new Date().getTimezoneOffset();
      apiFetch<FlashcardStats>(`/api/flashcards/stats?tz_offset_minutes=${tzOffset}`)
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
        closeAccountMenu();
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeAccountMenu();
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [accountMenuOpen, closeAccountMenu]);

  const mustChange = Boolean(user?.must_change_password);
  const modalOpen = Boolean(user && pathname !== "/login" && (mustChange || showProfileModal));

  if (!user || pathname === "/login") return null;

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
      triggerPasswordShake();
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
      triggerPasswordShake();
    } finally {
      setSavingPassword(false);
    }
  }

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-[var(--p-border)] bg-[#0f0f0f]/92 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center justify-between gap-3 px-4 sm:px-8 md:h-16">
          <div className="flex min-w-0 items-center gap-3 md:gap-8">
            <Link href="/" aria-label="Trilha — Página inicial" className="shrink-0">
              <TrilhaLogo size={26} />
            </Link>

            <nav aria-label="Navegação principal" className="relative hidden items-center gap-1 md:flex">
              <span
                ref={navPillRef}
                aria-hidden="true"
                className="pointer-events-none absolute left-0 top-0 bottom-0 z-0 rounded-[8px] bg-[var(--p-surface)] opacity-0 transition-[transform,width,opacity] duration-[250ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              />
              <Link
                href="/"
                ref={(el) => {
                  navLinkRefs.current.catalog = el;
                }}
                className={`relative z-10 inline-flex min-h-[38px] items-center rounded-[8px] px-3 text-sm font-medium transition-colors duration-150 ${
                  activeNavKey === "catalog"
                    ? "text-white"
                    : "text-[var(--p-muted)] hover:text-white"
                }`}
              >
                Catálogo
              </Link>
              <Link
                href="/notes"
                ref={(el) => {
                  navLinkRefs.current.notes = el;
                }}
                className={`relative z-10 inline-flex min-h-[38px] items-center rounded-[8px] px-3 text-sm font-medium transition-colors duration-150 ${
                  activeNavKey === "notes"
                    ? "text-white"
                    : "text-[var(--p-muted)] hover:text-white"
                }`}
              >
                Anotações
              </Link>
              <Link
                href="/review"
                ref={(el) => {
                  navLinkRefs.current.review = el;
                }}
                className={`relative z-10 inline-flex min-h-[38px] items-center gap-1.5 rounded-[8px] px-3 text-sm font-medium transition-colors duration-150 ${
                  activeNavKey === "review"
                    ? "text-white"
                    : "text-[var(--p-muted)] hover:text-white"
                }`}
              >
                Revisão
                <span
                  className="t-badge !top-0.5 !-right-1.5"
                  data-open={dueCount > 0 ? "true" : "false"}
                  aria-hidden={dueCount === 0}
                >
                  <span className="t-badge-dot font-mono-num rounded-full bg-[var(--p-accent)] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[var(--p-accent-ink)] shadow-sm">
                    {badgeDisplayCount > 99 ? "99+" : badgeDisplayCount || ""}
                  </span>
                </span>
              </Link>
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
            <PomodoroTimer />

            <div ref={accountMenuRef} className="relative">
              <button
                type="button"
                onClick={toggleAccountMenu}
                aria-expanded={accountMenuOpen}
                aria-haspopup="menu"
                aria-label="Menu da conta"
                className={`inline-flex min-h-[40px] items-center gap-2 rounded-[8px] border px-2 text-xs transition cursor-pointer sm:px-2.5 ${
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
                  className={`h-3.5 w-3.5 text-[var(--p-muted)] transition-transform duration-200 ${
                    accountMenuOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              <div
                role="menu"
                data-origin="top-right"
                aria-hidden={!accountMenuOpen}
                className={`t-dropdown surface-card absolute right-0 mt-2 w-56 overflow-hidden p-1.5 shadow-2xl ${
                  accountMenuOpen ? "is-open" : accountMenuClosing ? "is-closing" : ""
                }`}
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
                      tabIndex={accountMenuOpen ? 0 : -1}
                      onClick={closeAccountMenu}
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
                    tabIndex={accountMenuOpen ? 0 : -1}
                    onClick={() => {
                      closeAccountMenu();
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
                    tabIndex={accountMenuOpen ? 0 : -1}
                    onClick={() => {
                      closeAccountMenu();
                      logout();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-[6px] px-3 py-2 text-left text-xs text-red-300 transition hover:bg-red-500/10 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sair da conta
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Navegação principal mobile"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--p-border)] bg-[#0f0f0f]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        <div
          className={`mx-auto grid h-14 max-w-lg items-stretch ${
            user.role === "ADMIN" ? "grid-cols-4" : "grid-cols-3"
          }`}
        >
          <Link
            href="/"
            aria-current={pathname === "/" ? "page" : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition active:scale-95 ${
              pathname === "/"
                ? "text-[var(--p-accent)]"
                : "text-[var(--p-muted)] hover:text-white"
            }`}
          >
            <BookOpen className="h-[18px] w-[18px]" />
            <span>Catálogo</span>
          </Link>

          <Link
            href="/notes"
            aria-current={pathname.startsWith("/notes") ? "page" : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition active:scale-95 ${
              pathname.startsWith("/notes")
                ? "text-[var(--p-accent)]"
                : "text-[var(--p-muted)] hover:text-white"
            }`}
          >
            <FileText className="h-[18px] w-[18px]" />
            <span>Anotações</span>
          </Link>

          <Link
            href="/review"
            aria-current={pathname.startsWith("/review") ? "page" : undefined}
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition active:scale-95 ${
              pathname.startsWith("/review")
                ? "text-[var(--p-accent)]"
                : "text-[var(--p-muted)] hover:text-white"
            }`}
          >
            <span className="relative inline-flex">
              <Layers className="h-[18px] w-[18px]" />
              {dueCount > 0 && (
                <span className="font-mono-num absolute -right-2.5 -top-1.5 rounded-full bg-[var(--p-accent)] px-1 py-[1px] text-[9px] font-semibold leading-none text-[var(--p-accent-ink)] shadow-sm">
                  {dueCount > 99 ? "99+" : dueCount}
                </span>
              )}
            </span>
            <span>Revisão</span>
          </Link>

          {user.role === "ADMIN" && (
            <Link
              href="/admin"
              aria-current={pathname.startsWith("/admin") ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition active:scale-95 ${
                pathname.startsWith("/admin")
                  ? "text-[var(--p-accent)]"
                  : "text-[var(--p-muted)] hover:text-white"
              }`}
            >
              <ShieldCheck className="h-[18px] w-[18px]" />
              <span>Admin</span>
            </Link>
          )}
        </div>
      </nav>

      {/* Profile / Change Password Modal (mandatory when must_change_password is true) */}
      <AnimatedModal
        open={modalOpen}
        canClose={!mustChange && !savingPassword}
        onClose={closeModal}
        ariaLabel={mustChange ? "Defina sua nova senha" : "Alterar senha"}
        backdropClassName="bg-black/80"
      >
        <form
          onSubmit={handleChangePassword}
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

            <div className={`t-input-wrap space-y-3 ${passwordErr ? "is-error" : ""}`}>
              <div ref={passwordFieldsRef} className={`t-input space-y-3 ${passwordErr ? "is-error" : ""}`}>
                {!mustChange && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-white/80">
                      Senha atual
                    </label>
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.target.value);
                        if (passwordErr) setPasswordErr(null);
                      }}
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
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (passwordErr) setPasswordErr(null);
                    }}
                    disabled={savingPassword}
                    placeholder="Mínimo de 6 caracteres"
                    className={`field-input ${passwordErr ? "!border-red-400/55" : ""}`}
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
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (passwordErr) setPasswordErr(null);
                    }}
                    disabled={savingPassword}
                    placeholder="Repita a nova senha"
                    className={`field-input ${passwordErr ? "!border-red-400/55" : ""}`}
                  />
                </div>
              </div>

              {passwordErr && (
                <p
                  role="alert"
                  className="t-error-msg rounded-[8px] border border-red-400/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300"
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
      </AnimatedModal>
    </>
  );
}
