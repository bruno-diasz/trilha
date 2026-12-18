"use client";

export function Footer() {
  return (
    <footer className="mt-auto w-full border-t border-[var(--p-border)]/70 py-5">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-2 px-5 text-[11px] text-[var(--p-muted)] sm:px-8">
        <span>
          Trilha · Desenvolvido por{" "}
          <a
            href="https://github.com/bruno-diasz/trilha"
            target="_blank"
            rel="noopener noreferrer"
            className="text-white/75 underline-offset-2 transition hover:text-[var(--p-accent)] hover:underline"
          >
            Bruno Dias
          </a>
        </span>
        <span className="font-mono-num text-[10px] text-[var(--p-muted)]/80">
          © 2026 · Apache-2.0
        </span>
      </div>
    </footer>
  );
}
