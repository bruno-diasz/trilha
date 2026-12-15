"use client";

import { useState } from "react";
import { Check, Loader2, Search } from "lucide-react";
import { apiFetch } from "@/lib/api";

interface ImageSearchResult {
  image_url: string;
  thumbnail_url: string;
  title: string;
  source: string;
}

interface CoverImagePickerProps {
  initialQuery?: string;
  selectedUrl: string;
  onSelectUrl: (url: string) => void;
  disabled?: boolean;
  columns?: 2 | 5;
}

export function CoverImagePicker({
  initialQuery = "",
  selectedUrl,
  onSelectUrl,
  disabled = false,
  columns = 2,
}: CoverImagePickerProps) {
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<ImageSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSearch() {
    const q = query.trim();
    if (!q || searching || disabled) return;
    setSearching(true);
    setError(null);
    setSearched(true);
    try {
      const data = await apiFetch<ImageSearchResult[]>(
        `/api/admin/image-search?q=${encodeURIComponent(q)}`
      );
      setResults(data);
    } catch {
      setError("Não foi possível buscar imagens agora.");
      setResults([]);
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--p-muted)]" />
          <input
            type="text"
            value={query}
            disabled={disabled || searching}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSearch();
              }
            }}
            placeholder="Digite um tema (ex: python, design, inglês...)"
            className="field-input !min-h-[36px] !pl-9 text-xs"
          />
        </div>
        <button
          type="button"
          onClick={handleSearch}
          disabled={disabled || searching || !query.trim()}
          className="btn-secondary !min-h-[36px] shrink-0 text-xs"
        >
          {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
          {searching ? "Buscando..." : "Buscar"}
        </button>
      </div>

      {error && <p className="text-[11px] text-red-300">{error}</p>}

      {results.length > 0 && (
        <div
          className={`grid max-h-56 gap-2 overflow-y-auto pr-1 ${
            columns === 5 ? "grid-cols-2 sm:grid-cols-5" : "grid-cols-2"
          }`}
        >
          {results.map((item) => {
            const isSelected = selectedUrl === item.image_url;
            return (
              <button
                key={item.image_url}
                type="button"
                disabled={disabled}
                onClick={() => onSelectUrl(item.image_url)}
                title={`${item.title} (${item.source})`}
                className={`group relative aspect-video overflow-hidden rounded-[7px] border bg-black text-left transition cursor-pointer ${
                  isSelected
                    ? "border-[var(--p-accent)] ring-2 ring-[var(--p-accent)]/60"
                    : "border-[var(--p-border)] hover:border-white/40"
                }`}
              >
                <img
                  src={item.thumbnail_url}
                  alt={item.title}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                />
                {isSelected && (
                  <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--p-accent)] text-[var(--p-accent-ink)] shadow">
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {searched && !searching && results.length === 0 && !error && (
        <p className="py-2 text-center text-[11px] text-[var(--p-muted)]">
          Nenhuma imagem encontrada para &ldquo;{query}&rdquo;. Tente outro termo ou cole uma URL abaixo.
        </p>
      )}

      <input
        type="url"
        value={selectedUrl}
        disabled={disabled}
        onChange={(e) => onSelectUrl(e.target.value)}
        placeholder="Ou cole a URL direta da imagem (https://...)"
        className="field-input !min-h-[34px] text-[11px]"
      />
    </div>
  );
}
