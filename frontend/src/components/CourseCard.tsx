"use client";

import Link from "next/link";
import { Bookmark, Check, Clock, Play } from "lucide-react";
import { CourseSummary, mediaUrl } from "@/lib/api";
import { formatHumanDuration } from "@/lib/format";
import { SpotlightCard } from "@/components/reactbits/SpotlightCard";

interface CourseCardProps {
  course: CourseSummary;
  dailyMinutesGoal?: number;
  onToggleQueue?: (courseId: string, queued: boolean) => void;
}

export function CourseCard({
  course,
  dailyMinutesGoal = 45,
  onToggleQueue,
}: CourseCardProps) {
  const cover = mediaUrl(course.cover_url);
  const gridHref = `/courses/${course.id}`;
  const playHref = course.last_lesson_id
    ? `/courses/${course.id}?lesson=${course.last_lesson_id}&play=1`
    : `/courses/${course.id}?play=1`;

  const isQueued = Boolean(course.priority);
  const estDays =
    course.remaining_duration_seconds > 0 && dailyMinutesGoal > 0
      ? Math.max(1, Math.ceil(course.remaining_duration_seconds / (dailyMinutesGoal * 60)))
      : 0;

  return (
    <SpotlightCard className="card-interactive group flex flex-col">
      {/* Thumbnail: Play button goes straight to video playing */}
      <div className="relative z-10 aspect-video w-full overflow-hidden bg-[#141414]">
        <Link href={gridHref} className="block h-full w-full" aria-label={`Ver grade de ${course.title}`}>
          {cover ? (
            <img
              src={cover}
              alt={course.title}
              loading="lazy"
              decoding="async"
              className="h-full w-full object-cover will-change-transform [backface-visibility:hidden] transition-transform duration-300 ease-out group-hover:scale-[1.03]"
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
            className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-[var(--p-accent)] text-[var(--p-accent-ink)] opacity-90 shadow-lg transition-[opacity,transform] duration-200 hover:scale-105 sm:translate-y-1 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100"
          >
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </Link>
        </div>

        {onToggleQueue && course.status !== "completed" && (
          <button
            type="button"
            onClick={() => onToggleQueue(course.id, !isQueued)}
            aria-label={isQueued ? `Remover ${course.title} dos salvos` : `Salvar ${course.title}`}
            aria-pressed={isQueued}
            title={isQueued ? "Remover dos salvos" : "Salvar curso"}
            className={`absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center rounded-[8px] transition-[opacity,border-color,color,background-color] duration-150 cursor-pointer ${
              isQueued
                ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)] shadow-sm"
                : "border border-white/15 bg-black/80 text-white/80 opacity-90 hover:border-white/30 hover:text-white sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100"
            }`}
          >
            <Bookmark className={`h-3.5 w-3.5 ${isQueued ? "fill-current" : ""}`} />
          </button>
        )}

        {course.status === "completed" && (
          <span className="font-mono-num pointer-events-none absolute right-3 top-3 inline-flex items-center gap-1 rounded-[6px] bg-[var(--p-accent)] px-2 py-0.5 text-[11px] font-medium text-[var(--p-accent-ink)]">
            <Check className="h-3 w-3" />
            Concluído
          </span>
        )}
      </div>

      {/* Card body */}
      <div className="relative z-10 flex flex-1 flex-col p-5">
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
          </div>
        </div>
      </div>
    </SpotlightCard>
  );
}
