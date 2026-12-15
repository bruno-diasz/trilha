"use client";

import Link from "next/link";
import { Check, Clock, Play } from "lucide-react";
import { CourseSummary, mediaUrl } from "@/lib/api";
import { formatHumanDuration } from "@/lib/format";

export function CourseCard({ course }: { course: CourseSummary }) {
  const cover = mediaUrl(course.cover_url);
  const href = course.last_lesson_id
    ? `/courses/${course.id}?lesson=${course.last_lesson_id}`
    : `/courses/${course.id}`;

  return (
    <Link href={href} className="card-interactive group flex flex-col overflow-hidden">
      <div className="relative aspect-video w-full overflow-hidden bg-[#141414]">
        {cover ? (
          <img
            src={cover}
            alt={course.title}
            className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex h-full w-full flex-col justify-between p-5">
            <span className="font-mono-num text-[11px] uppercase tracking-wider text-[var(--p-muted)]">
              {course.total_lessons} aulas
            </span>
            <span className="line-clamp-2 text-lg font-medium leading-snug text-white/25">
              {course.title}
            </span>
          </div>
        )}

        <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-200 group-hover:bg-black/40">
          <span className="flex h-11 w-11 translate-y-1 items-center justify-center rounded-full bg-[var(--p-accent)] text-[var(--p-accent-ink)] opacity-0 transition duration-200 group-hover:translate-y-0 group-hover:opacity-100">
            <Play className="ml-0.5 h-4 w-4 fill-current" />
          </span>
        </div>

        {course.status === "completed" && (
          <span className="font-mono-num absolute right-3 top-3 inline-flex items-center gap-1 rounded-[6px] bg-[var(--p-accent)] px-2 py-0.5 text-[11px] font-medium text-[var(--p-accent-ink)]">
            <Check className="h-3 w-3" />
            Concluído
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col p-5">
        <h3 className="line-clamp-2 text-[15px] font-medium leading-snug text-white transition-colors group-hover:text-[var(--p-accent)]">
          {course.title}
        </h3>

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

          <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--p-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3 w-3" />
              {course.remaining_duration_seconds > 0
                ? `Restam ${formatHumanDuration(course.remaining_duration_seconds)}`
                : formatHumanDuration(course.total_duration_seconds)}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
