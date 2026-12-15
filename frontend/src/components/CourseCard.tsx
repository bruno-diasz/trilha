"use client";

import Link from "next/link";
import { Check, Clock, Play } from "lucide-react";
import { CourseSummary, mediaUrl } from "@/lib/api";
import { formatHumanDuration } from "@/lib/format";

export type PriorityValue = "high" | "medium" | "low" | null;

const PRIORITY_META: Record<
  Exclude<PriorityValue, null>,
  { label: string; badgeClass: string }
> = {
  high: {
    label: "Foco atual",
    badgeClass: "bg-[var(--p-accent)] text-[var(--p-accent-ink)]",
  },
  medium: {
    label: "Próximo",
    badgeClass: "border border-[var(--p-accent)]/40 bg-black/80 text-[var(--p-accent)]",
  },
  low: {
    label: "Na fila",
    badgeClass: "border border-white/20 bg-black/75 text-white/85",
  },
};

interface CourseCardProps {
  course: CourseSummary;
  dailyMinutesGoal?: number;
  onPriorityChange?: (courseId: string, priority: PriorityValue) => void;
}

export function CourseCard({
  course,
  dailyMinutesGoal = 45,
  onPriorityChange,
}: CourseCardProps) {
  const cover = mediaUrl(course.cover_url);
  const gridHref = `/courses/${course.id}`;
  const playHref = course.last_lesson_id
    ? `/courses/${course.id}?lesson=${course.last_lesson_id}&play=1`
    : `/courses/${course.id}?play=1`;

  const priorityInfo = course.priority ? PRIORITY_META[course.priority] : null;
  const estDays =
    course.remaining_duration_seconds > 0 && dailyMinutesGoal > 0
      ? Math.max(1, Math.ceil(course.remaining_duration_seconds / (dailyMinutesGoal * 60)))
      : 0;

  return (
    <div className="card-interactive group flex flex-col overflow-hidden">
      {/* Thumbnail: Play button goes straight to video playing */}
      <div className="relative aspect-video w-full overflow-hidden bg-[#141414]">
        <Link href={gridHref} className="block h-full w-full" aria-label={`Ver grade de ${course.title}`}>
          {cover ? (
            <img
              src={cover}
              alt={course.title}
              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <div className="relative flex h-full w-full flex-col justify-between bg-[radial-gradient(rgba(218,250,156,0.08)_1px,transparent_1px)] [background-size:16px_16px] p-5">
              <div className="flex items-center justify-between">
                <span className="font-mono-num rounded-[5px] border border-[var(--p-border)] bg-[#0f0f0f]/80 px-2 py-0.5 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                  {course.total_lessons} aulas
                </span>
              </div>
              <span className="line-clamp-2 text-base font-medium leading-snug text-white/55">
                {course.title}
              </span>
            </div>
          )}
        </Link>

        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-200 group-hover:bg-black/40">
          <Link
            href={playHref}
            aria-label={`Assistir ${course.title}`}
            title={course.last_lesson_id ? "Continuar assistindo" : "Assistir primeira aula"}
            className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--p-accent)] text-[var(--p-accent-ink)] opacity-90 shadow-lg transition duration-200 hover:scale-105 sm:translate-y-1 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100"
          >
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </Link>
        </div>

        {priorityInfo && course.status !== "completed" && (
          <span
            className={`font-mono-num pointer-events-none absolute left-3 top-3 rounded-[6px] px-2 py-0.5 text-[10px] font-medium backdrop-blur-sm ${priorityInfo.badgeClass}`}
          >
            {priorityInfo.label}
          </span>
        )}

        {course.status === "completed" && (
          <span className="font-mono-num pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1 rounded-[6px] bg-[var(--p-accent)] px-2 py-0.5 text-[11px] font-medium text-[var(--p-accent-ink)]">
            <Check className="h-3 w-3" />
            Concluído
          </span>
        )}
      </div>

      {/* Card body */}
      <div className="flex flex-1 flex-col p-5">
        <Link href={gridHref} className="block">
          <h3 className="line-clamp-2 text-[15px] font-medium leading-snug text-white transition-colors group-hover:text-[var(--p-accent)]">
            {course.title}
          </h3>
        </Link>

        {course.tags.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {course.tags.map((t) => (
              <span
                key={t.id}
                className="rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2 py-0.5 text-[11px] text-[var(--p-muted)]"
              >
                {t.name}
              </span>
            ))}
          </div>
        )}

        <div className="mt-auto pt-5">
          <div className="font-mono-num mb-2 flex items-center justify-between text-xs text-[var(--p-muted)]">
            <span>
              {course.completed_lessons}/{course.total_lessons} aulas
            </span>
            <span className="text-white">{Math.round(course.progress_percent)}%</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[var(--p-accent)] transition-all duration-300"
              style={{ width: `${Math.min(100, course.progress_percent)}%` }}
            />
          </div>

          <div className="mt-3 flex items-center justify-between gap-2 text-[11px] text-[var(--p-muted)]">
            <span className="inline-flex items-center gap-1.5 truncate">
              <Clock className="h-3 w-3 shrink-0" />
              {course.remaining_duration_seconds > 0
                ? `${formatHumanDuration(course.remaining_duration_seconds)}${estDays > 0 ? ` · ~${estDays}d` : ""}`
                : formatHumanDuration(course.total_duration_seconds)}
            </span>

            {onPriorityChange && course.status !== "completed" && (
              <select
                aria-label={`Prioridade de ${course.title}`}
                value={course.priority || ""}
                onChange={(e) => {
                  const val = e.target.value as "" | "high" | "medium" | "low";
                  onPriorityChange(course.id, val === "" ? null : val);
                }}
                className="rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2 py-0.5 text-[11px] text-white/80 outline-none focus:border-[var(--p-accent)] cursor-pointer"
              >
                <option value="">Sem fila</option>
                <option value="high">Foco atual</option>
                <option value="medium">Próximo</option>
                <option value="low">Na fila</option>
              </select>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
