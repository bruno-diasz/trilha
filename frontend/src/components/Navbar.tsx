"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { TrilhaLogo } from "@/components/TrilhaLogo";

export function Navbar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();

  if (!user || pathname === "/login") return null;

  return (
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
            {user.role === "ADMIN" && (
              <Link
                href="/admin"
                className={`inline-flex min-h-[38px] items-center rounded-[8px] px-2.5 text-xs font-medium transition sm:px-3 sm:text-sm ${
                  pathname.startsWith("/admin")
                    ? "bg-[var(--p-surface)] text-white"
                    : "text-[var(--p-muted)] hover:text-white"
                }`}
              >
                <span className="hidden md:inline">Admin e Telegram</span>
                <span className="md:hidden">Admin</span>
              </Link>
            )}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <div className="hidden items-center gap-2 text-xs text-[var(--p-muted)] md:flex">
            <span className="max-w-[140px] truncate text-white/90">{user.name}</span>
            {user.role === "ADMIN" && (
              <span className="font-mono-num rounded-[6px] border border-[var(--p-border)] bg-[var(--p-surface)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--p-accent)]">
                ADMIN
              </span>
            )}
          </div>
          <button
            onClick={logout}
            aria-label="Sair da conta"
            className="btn-secondary !min-h-[36px] !px-2.5 text-xs sm:!px-3"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sair</span>
          </button>
        </div>
      </div>
    </header>
  );
}
