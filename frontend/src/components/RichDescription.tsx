"use client";

import React from "react";

// Matches H:MM:SS, HH:MM:SS, M:SS, MM:SS bounded cleanly (not part of a URL or larger number)
const TIMESTAMP_REGEX = /(?<![\w:/.-])(\d{1,2}:\d{2}(?::\d{2})?)(?![\w:/.-])/g;

function parseTimestampToSeconds(raw: string): number | null {
  const parts = raw.split(":").map(Number);
  if (parts.some((n) => Number.isNaN(n))) return null;

  if (parts.length === 2) {
    const [mins, secs] = parts;
    if (secs >= 60) return null;
    return mins * 60 + secs;
  }
  if (parts.length === 3) {
    const [hrs, mins, secs] = parts;
    if (mins >= 60 || secs >= 60) return null;
    return hrs * 3600 + mins * 60 + secs;
  }
  return null;
}

interface RichDescriptionProps {
  text: string;
  onSeek: (seconds: number) => void;
}

export function RichDescription({ text, onSeek }: RichDescriptionProps) {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(TIMESTAMP_REGEX)) {
    const matchIndex = match.index ?? 0;
    const raw = match[1];
    const seconds = parseTimestampToSeconds(raw);

    if (seconds === null) continue;

    if (matchIndex > lastIndex) {
      nodes.push(text.slice(lastIndex, matchIndex));
    }

    nodes.push(
      <button
        key={`${matchIndex}-${raw}`}
        type="button"
        onClick={() => onSeek(seconds)}
        title={`Pular vídeo para ${raw}`}
        className="font-mono-num inline-flex items-center rounded-[5px] bg-[var(--p-accent)]/12 px-1.5 py-0.5 text-xs font-medium text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/25 cursor-pointer"
      >
        {raw}
      </button>
    );

    lastIndex = matchIndex + raw.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return (
    <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-white/85">
      {nodes}
    </p>
  );
}
