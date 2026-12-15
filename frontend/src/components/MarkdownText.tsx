"use client";

import React from "react";

interface MarkdownTextProps {
  content: string;
  className?: string;
  onToggleTask?: (lineIndex: number) => void;
}

export function toggleMarkdownTaskLine(content: string, lineIndex: number): string {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  if (lineIndex < 0 || lineIndex >= lines.length) return content;
  lines[lineIndex] = lines[lineIndex].replace(
    /^(\s*[-*+]\s+\[)([ xX])(\])/,
    (_, prefix, state, suffix) => `${prefix}${state === " " ? "x" : " "}${suffix}`
  );
  return lines.join("\n");
}

const INLINE_PATTERN =
  /(`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;

function renderInline(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let key = 0;

  for (const match of Array.from(text.matchAll(INLINE_PATTERN))) {
    const idx = match.index ?? 0;
    if (idx > lastIndex) {
      nodes.push(text.slice(lastIndex, idx));
    }

    const token = match[0];
    if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={key++}
          className="font-mono-num rounded-[4px] border border-[var(--p-border)] bg-white/[0.06] px-1.5 py-0.5 text-[12px] text-[var(--p-accent)]"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (
      (token.startsWith("**") && token.endsWith("**")) ||
      (token.startsWith("__") && token.endsWith("__"))
    ) {
      nodes.push(
        <strong key={key++} className="font-semibold text-white">
          {renderInline(token.slice(2, -2))}
        </strong>
      );
    } else if (token.startsWith("~~") && token.endsWith("~~")) {
      nodes.push(
        <del key={key++} className="text-[var(--p-muted)] line-through">
          {renderInline(token.slice(2, -2))}
        </del>
      );
    } else if (
      (token.startsWith("*") && token.endsWith("*")) ||
      (token.startsWith("_") && token.endsWith("_"))
    ) {
      nodes.push(
        <em key={key++} className="italic text-white/95">
          {renderInline(token.slice(1, -1))}
        </em>
      );
    } else if (token.startsWith("[") && match[2]) {
      const labelEnd = token.indexOf("]");
      const label = token.slice(1, labelEnd);
      const href = match[2];
      nodes.push(
        <a
          key={key++}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[var(--p-accent)] underline underline-offset-2 hover:text-[var(--p-accent-hover)]"
        >
          {label}
        </a>
      );
    } else {
      nodes.push(token);
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

export function MarkdownText({ content, className = "", onToggleTask }: MarkdownTextProps) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block ```
    if (line.trim().startsWith("```")) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // skip closing ```
      blocks.push(
        <pre
          key={key++}
          className="font-mono-num overflow-x-auto rounded-[8px] border border-[var(--p-border)] bg-black/50 px-3.5 py-2.5 text-xs leading-relaxed text-white/90"
        >
          <code>{codeLines.join("\n")}</code>
        </pre>
      );
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = line.match(/^(#{1,3})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const headingClass =
        level === 1
          ? "text-base font-semibold text-white"
          : level === 2
            ? "text-[15px] font-semibold text-white"
            : "text-sm font-semibold text-white/95";
      if (text.trim()) {
        blocks.push(
          <p key={key++} className={headingClass}>
            {renderInline(text)}
          </p>
        );
      }
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push(<hr key={key++} className="border-[var(--p-border)]" />);
      i++;
      continue;
    }

    // Blockquote
    if (line.trim().startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="border-l-2 border-[var(--p-accent)]/50 pl-3 text-sm italic text-white/75"
        >
          {quoteLines.map((ql, idx) => (
            <React.Fragment key={idx}>
              {idx > 0 && <br />}
              {renderInline(ql)}
            </React.Fragment>
          ))}
        </blockquote>
      );
      continue;
    }

    // Task list (- [ ] or - [x])
    if (/^\s*[-*+]\s+\[[ xX]\]\s*/.test(line)) {
      const items: Array<{ lineIdx: number; checked: boolean; text: string }> = [];
      while (i < lines.length && /^\s*[-*+]\s+\[[ xX]\]\s*/.test(lines[i])) {
        const m = lines[i].match(/^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/);
        items.push({
          lineIdx: i,
          checked: (m?.[1] || " ").toLowerCase() === "x",
          text: m?.[2] || "",
        });
        i++;
      }
      blocks.push(
        <ul key={key++} className="space-y-1.5 text-sm leading-relaxed text-white/90">
          {items.map((item) => (
            <li key={item.lineIdx} className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={item.checked}
                readOnly={!onToggleTask}
                onChange={() => onToggleTask?.(item.lineIdx)}
                className={`mt-1 h-3.5 w-3.5 shrink-0 rounded accent-[var(--p-accent)] ${
                  onToggleTask ? "cursor-pointer" : "pointer-events-none"
                }`}
              />
              <span className={item.checked ? "text-[var(--p-muted)] line-through" : ""}>
                {renderInline(item.text)}
              </span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (
        i < lines.length &&
        /^\s*[-*+]\s+/.test(lines[i]) &&
        !/^\s*[-*+]\s+\[[ xX]\]\s*/.test(lines[i])
      ) {
        items.push(lines[i].replace(/^\s*[-*+]\s+/, ""));
        i++;
      }
      blocks.push(
        <ul key={key++} className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-white/90">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ""));
        i++;
      }
      blocks.push(
        <ol key={key++} className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-white/90">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (collect consecutive plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !/^#{1,3}\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith(">") &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length === 0) {
      paraLines.push(lines[i]);
      i++;
    }
    blocks.push(
      <p key={key++} className="text-sm leading-relaxed text-white/90">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return <div className={`space-y-2 break-words ${className}`}>{blocks}</div>;
}
