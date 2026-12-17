"use client";

import { Globe, Lock, ShieldCheck } from "lucide-react";
import { User } from "@/lib/api";

export type AccessMode = "private" | "selected" | "all";

export function accessStateToMode(isRestricted?: boolean, allowedUserIds?: string[]): AccessMode {
  if (!isRestricted) return "all";
  if (allowedUserIds && allowedUserIds.length > 0) return "selected";
  return "private";
}

export function accessModeToPayload(mode: AccessMode, selectedUserIds: string[]) {
  return {
    is_restricted: mode !== "all",
    allowed_user_ids: mode === "selected" ? selectedUserIds : [],
  };
}

interface AccessSelectorProps {
  mode: AccessMode;
  onModeChange: (mode: AccessMode) => void;
  selectedUserIds: string[];
  onToggleUser: (userId: string) => void;
  members: User[];
  disabled?: boolean;
}

export function AccessSelector({
  mode,
  onModeChange,
  selectedUserIds,
  onToggleUser,
  members,
  disabled,
}: AccessSelectorProps) {
  return (
    <div className="space-y-2.5">
      <div className="grid grid-cols-3 gap-1.5">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onModeChange("private")}
          className={`flex items-center justify-center gap-1.5 rounded-[8px] border px-2.5 py-2 text-xs font-medium transition cursor-pointer ${
            mode === "private"
              ? "border-[var(--p-accent)] bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
              : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
          }`}
        >
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Privado</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onModeChange("selected")}
          className={`flex items-center justify-center gap-1.5 rounded-[8px] border px-2.5 py-2 text-xs font-medium transition cursor-pointer ${
            mode === "selected"
              ? "border-[var(--p-accent)] bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
              : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Escolher</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={() => onModeChange("all")}
          className={`flex items-center justify-center gap-1.5 rounded-[8px] border px-2.5 py-2 text-xs font-medium transition cursor-pointer ${
            mode === "all"
              ? "border-[var(--p-accent)] bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
              : "border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)] hover:text-white"
          }`}
        >
          <Globe className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Público</span>
        </button>
      </div>

      {mode === "private" && (
        <p className="text-[11px] text-[var(--p-muted)]">
          Apenas administradores verão este curso até você liberar para membros.
        </p>
      )}

      {mode === "all" && (
        <p className="text-[11px] text-[var(--p-muted)]">
          Todos os usuários cadastrados terão acesso a este curso.
        </p>
      )}

      {mode === "selected" && (
        <div className="rounded-[8px] border border-[var(--p-border)] bg-[var(--p-bg)] p-2.5">
          {members.length === 0 ? (
            <p className="text-[11px] text-[var(--p-muted)]">
              Nenhum membro cadastrado além dos administradores.
            </p>
          ) : (
            <div className="grid max-h-40 grid-cols-1 gap-1.5 overflow-y-auto sm:grid-cols-2">
              {members.map((m) => {
                const checked = selectedUserIds.includes(m.id);
                return (
                  <label
                    key={m.id}
                    className={`flex cursor-pointer items-center gap-2 rounded-[6px] border px-2.5 py-1.5 text-xs transition ${
                      checked
                        ? "border-[var(--p-accent)]/50 bg-[var(--p-accent)]/10 text-white"
                        : "border-[var(--p-border)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:text-white"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => onToggleUser(m.id)}
                      className="h-3.5 w-3.5 accent-[var(--p-accent)]"
                    />
                    <span className="truncate font-medium text-white">{m.name}</span>
                    <span className="font-mono-num ml-auto truncate text-[10px] text-[var(--p-muted)]">
                      @{m.username}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
