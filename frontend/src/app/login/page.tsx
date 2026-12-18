"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { apiFetch, ApiError, setToken, User } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { TrilhaLogo } from "@/components/TrilhaLogo";
import { BlurText } from "@/components/reactbits/BlurText";
import { DotGrid } from "@/components/reactbits/DotGrid";
import { SpotlightCard } from "@/components/reactbits/SpotlightCard";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";

interface TokenResponse {
  access_token: string;
  user: User;
}

export default function LoginPage() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();

  const [needsSetup, setNeedsSetup] = useState(false);
  const [checking, setChecking] = useState(true);
  const showCheckSpinner = useDelayedLoading(checking, 160);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fieldsRef = useRef<HTMLDivElement>(null);
  const shakeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function triggerErrorShake() {
    const el = fieldsRef.current;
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
    if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    shakeTimerRef.current = setTimeout(() => {
      el.classList.remove("is-shaking");
    }, shakeMs + 20);
  }

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current) clearTimeout(shakeTimerRef.current);
    };
  }, []);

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
      triggerErrorShake();
    } finally {
      setSubmitting(false);
    }
  }

  if (checking) {
    return (
      <div className="flex flex-1 items-center justify-center">
        {showCheckSpinner && (
          <div className="content-reveal h-5 w-5 animate-spin rounded-full border-2 border-[var(--p-accent)] border-t-transparent" />
        )}
      </div>
    );
  }

  return (
    <div className="relative flex w-full flex-1 items-center justify-center overflow-hidden px-5 py-8">
      {/* React Bits — DotGrid interactive background matching Trilha's dot-grid & pale-lime identity */}
      <DotGrid
        dotSize={3}
        gap={26}
        baseColor="#2b2b2b"
        activeColor="#dafa9c"
        proximity={135}
        shockRadius={220}
        shockStrength={4.5}
      />
      {/* Soft radial vignette so the login card remains crisp and focused */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_25%,var(--p-bg)_85%)]"
      />

      <SpotlightCard className="surface-card relative z-10 w-full max-w-[420px] bg-[var(--p-surface)]/92 p-8 shadow-2xl backdrop-blur-md">
        <div data-enter className="relative z-10">
          <div className={needsSetup ? "mb-7 space-y-3" : "mb-7"}>
            <TrilhaLogo size={32} />

            {needsSetup ? (
              <>
                <BlurText
                  text="Criar conta admin"
                  className="text-2xl leading-tight text-white"
                />
                <p className="text-xs text-[var(--p-muted)]">
                  Configure o primeiro acesso da plataforma.
                </p>
              </>
            ) : (
              <h1 className="sr-only">Entrar</h1>
            )}
          </div>

          <form onSubmit={handleSubmit} className={`t-input-wrap space-y-4 ${error ? "is-error" : ""}`}>
            <div ref={fieldsRef} className={`t-input space-y-4 ${error ? "is-error" : ""}`}>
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
                    onChange={(e) => {
                      setName(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Seu nome"
                    className={`field-input ${error ? "!border-red-400/55" : ""}`}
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
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="ex: ana.silva"
                  className={`field-input ${error ? "!border-red-400/55" : ""}`}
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
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Mínimo de 6 caracteres"
                  className={`field-input ${error ? "!border-red-400/55" : ""}`}
                />
              </div>
            </div>

            {error && (
              <p role="alert" className="t-error-msg rounded-[8px] border border-red-400/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
                {error}
              </p>
            )}

            <button type="submit" disabled={submitting} className="btn-primary mt-2 w-full">
              {submitting
                ? "Entrando..."
                : needsSetup
                ? "Criar conta"
                : "Entrar"}
            </button>
          </form>
        </div>
      </SpotlightCard>
    </div>
  );
}
