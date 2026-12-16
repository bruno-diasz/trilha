"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError, setToken, User } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { TrilhaLogo } from "@/components/TrilhaLogo";

interface TokenResponse {
  access_token: string;
  user: User;
}

export default function LoginPage() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();

  const [needsSetup, setNeedsSetup] = useState(false);
  const [checking, setChecking] = useState(true);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user) {
      router.replace("/");
      return;
    }
    apiFetch<{ needs_setup: boolean }>("/api/auth/setup-status")
      .then((res) => setNeedsSetup(res.needs_setup))
      .catch(() => setError("Não foi possível conectar ao servidor backend."))
      .finally(() => setChecking(false));
  }, [user, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const endpoint = needsSetup ? "/api/auth/setup" : "/api/auth/login";
      const payload = needsSetup
        ? { name, username, password, role: "ADMIN" }
        : { username, password };
      const res = await apiFetch<TokenResponse>(endpoint, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setToken(res.access_token);
      await refreshUser();
      router.replace(needsSetup ? "/admin" : "/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Erro ao autenticar");
    } finally {
      setSubmitting(false);
    }
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[var(--p-accent)] border-t-transparent" />
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-[1360px] items-center justify-center px-5 py-12">
      <div data-enter className="surface-card w-full max-w-[420px] p-8">
        <div className="mb-8 space-y-4">
          <TrilhaLogo size={34} />

          <h1 className="text-[28px] leading-[1.15] text-white">
            {needsSetup ? "Criar conta de administrador" : "Acessar biblioteca de cursos"}
          </h1>
          <p className="text-sm leading-relaxed text-[var(--p-muted)]">
            {needsSetup
              ? "Configure o primeiro acesso para conectar sua conta do Telegram e importar seus grupos."
              : "Entre com sua conta privada para retomar aulas e consultar suas anotações."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {needsSetup && (
            <div>
              <label htmlFor="setup-name" className="mb-1.5 block text-xs font-medium text-white/80">
                Nome
              </label>
              <input
                id="setup-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Seu nome"
                className="field-input"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-username" className="mb-1.5 block text-xs font-medium text-white/80">
              Usuário
            </label>
            <input
              id="auth-username"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="ex: ana.silva"
              className="field-input"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="mb-1.5 block text-xs font-medium text-white/80">
              Senha
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo de 6 caracteres"
              className="field-input"
            />
          </div>

          {error && (
            <p role="alert" className="rounded-[8px] border border-red-400/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </p>
          )}

          <button type="submit" disabled={submitting} className="btn-primary mt-2 w-full">
            {submitting
              ? "Processando..."
              : needsSetup
              ? "Criar conta admin"
              : "Entrar na biblioteca"}
          </button>
        </form>
      </div>
    </div>
  );
}
