"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CheckCircle2, Clock, Flame, Play, Plus, Search, X } from "lucide-react";
import {
  apiFetch,
  ContinueWatchingItem,
  CourseSummary,
  mediaUrl,
  Tag,
} from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { CourseCard, PriorityValue } from "@/components/CourseCard";
import { formatDuration, formatHumanDuration } from "@/lib/format";

interface WeeklyStats {
  streak_days: number;
  lessons_completed_week: number;
  seconds_studied_week: number;
  active_days_week: number;
}

interface SearchResponse {
  courses: CourseSummary[];
  lessons: Array<{
    lesson_id: string;
    course_id: string;
    course_title: string;
    lesson_code?: string | null;
    title: string;
    duration_seconds: number;
    is_completed: boolean;
  }>;
}

export default function DashboardPage() {
  const { user, loading } = useAuth();
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [continueList, setContinueList] = useState<ContinueWatchingItem[]>([]);
  const [weeklyStats, setWeeklyStats] = useState<WeeklyStats | null>(null);
  const [tags, setTags] = useState<Tag[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [priorityFilter, setPriorityFilter] = useState<string>("all");
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<number>(() => {
    if (typeof window === "undefined") return 45;
    const saved = Number(localStorage.getItem("tg_cursos_daily_goal"));
    return saved > 0 ? saved : 45;
  });
  const [selectedTag, setSelectedTag] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResponse | null>(null);
  const [fetching, setFetching] = useState(true);

  useEffect(() => {
    if (!user) return;
    setFetching(true);
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (priorityFilter !== "all") params.set("priority", priorityFilter);
    if (selectedTag) params.set("tag_id", selectedTag);

    Promise.all([
      apiFetch<CourseSummary[]>(`/api/courses?${params.toString()}`),
      apiFetch<ContinueWatchingItem[]>("/api/courses/continue-watching"),
      apiFetch<Tag[]>("/api/courses/tags"),
      apiFetch<WeeklyStats>("/api/courses/stats/weekly").catch(() => null),
    ])
      .then(([c, cw, t, st]) => {
        setCourses(c);
        setContinueList(cw);
        setTags(t);
        setWeeklyStats(st);
      })
      .finally(() => setFetching(false));
  }, [user, statusFilter, priorityFilter, selectedTag]);

  async function handlePriorityChange(courseId: string, priority: PriorityValue) {
    await apiFetch(`/api/courses/${courseId}/priority`, {
      method: "PUT",
      body: JSON.stringify({ priority }),
    });
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (priorityFilter !== "all") params.set("priority", priorityFilter);
    if (selectedTag) params.set("tag_id", selectedTag);
    const updated = await apiFetch<CourseSummary[]>(`/api/courses?${params.toString()}`);
    setCourses(updated);
  }

  function handleDailyGoalChange(minutes: number) {
    setDailyGoalMinutes(minutes);
    if (typeof window !== "undefined") {
      localStorage.setItem("tg_cursos_daily_goal", String(minutes));
    }
  }

  useEffect(() => {
    const q = searchQuery.trim();
    if (!q || !user) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<SearchResponse>(`/api/courses/search?q=${encodeURIComponent(q)}`)
        .then(setSearchResults)
        .catch(() => setSearchResults(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, user]);

  if (loading || !user) return null;

  const totalLessonsCount = courses.reduce((acc, c) => acc + c.total_lessons, 0);
  const completedLessonsCount = courses.reduce((acc, c) => acc + c.completed_lessons, 0);

  return (
    <div className="mx-auto max-w-[1360px] space-y-10 px-5 py-10 sm:px-8">
      {/* Header + Global Search */}
      <section data-enter className="flex flex-col gap-6 border-b border-[var(--p-border)] pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <p className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
            {courses.length} {courses.length === 1 ? "curso" : "cursos"} · {completedLessonsCount}/{totalLessonsCount} aulas concluídas
          </p>
          <h1 className="text-3xl tracking-[-0.04em] text-white sm:text-4xl">
            Sua biblioteca de cursos
          </h1>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-80">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--p-muted)]" />
            <input
              type="search"
              aria-label="Buscar cursos e aulas"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar curso, aula ou #01..."
              className="field-input !pl-10 !pr-9"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                aria-label="Limpar busca"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--p-muted)] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {user.role === "ADMIN" && (
            <Link href="/admin" className="btn-primary shrink-0">
              <Plus className="h-4 w-4" />
              Importar curso
            </Link>
          )}
        </div>
      </section>

      {/* Search Results */}
      {searchResults ? (
        <section className="space-y-8">
          <h2 className="text-sm font-medium text-[var(--p-muted)]">
            Resultados para &ldquo;{searchQuery}&rdquo;
          </h2>

          {searchResults.courses.length > 0 && (
            <div className="space-y-4">
              <h3 className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
                Cursos ({searchResults.courses.length})
              </h3>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {searchResults.courses.map((c) => (
                  <CourseCard key={c.id} course={c} />
                ))}
              </div>
            </div>
          )}

          {searchResults.lessons.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
                Aulas ({searchResults.lessons.length})
              </h3>
              <div className="surface-card divide-y divide-[var(--p-border)] overflow-hidden">
                {searchResults.lessons.map((l) => (
                  <Link
                    key={l.lesson_id}
                    href={`/courses/${l.course_id}?lesson=${l.lesson_id}`}
                    className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm transition hover:bg-white/[0.03]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {l.lesson_code && (
                        <span className="font-mono-num shrink-0 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2 py-0.5 text-xs text-[var(--p-accent)]">
                          {l.lesson_code}
                        </span>
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-medium text-white">{l.title}</p>
                        <p className="truncate text-xs text-[var(--p-muted)]">{l.course_title}</p>
                      </div>
                    </div>
                    <span className="font-mono-num shrink-0 text-xs text-[var(--p-muted)]">
                      {formatDuration(l.duration_seconds)}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {searchResults.courses.length === 0 && searchResults.lessons.length === 0 && (
            <div className="surface-card py-16 text-center text-sm text-[var(--p-muted)]">
              Nenhum curso ou aula encontrado para essa busca.
            </div>
          )}
        </section>
      ) : (
        <>
          {/* Weekly Study Summary (Streak) */}
          {weeklyStats && (
            <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="surface-card flex items-center gap-3.5 px-4 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--p-accent)]/12 text-[var(--p-accent)]">
                  <Flame className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[11px] text-[var(--p-muted)]">Sequência de estudos</p>
                  <p className="font-mono-num text-base font-medium text-white">
                    {weeklyStats.streak_days} {weeklyStats.streak_days === 1 ? "dia" : "dias"}
                  </p>
                </div>
              </div>

              <div className="surface-card flex items-center gap-3.5 px-4 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--p-accent)]/12 text-[var(--p-accent)]">
                  <CheckCircle2 className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[11px] text-[var(--p-muted)]">Concluídas (últimos 7 dias)</p>
                  <p className="font-mono-num text-base font-medium text-white">
                    {weeklyStats.lessons_completed_week}{" "}
                    {weeklyStats.lessons_completed_week === 1 ? "aula" : "aulas"}
                  </p>
                </div>
              </div>

              <div className="surface-card flex items-center gap-3.5 px-4 py-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--p-accent)]/12 text-[var(--p-accent)]">
                  <Clock className="h-4 w-4" />
                </span>
                <div>
                  <p className="text-[11px] text-[var(--p-muted)]">Tempo estudado na semana</p>
                  <p className="font-mono-num text-base font-medium text-white">
                    {formatHumanDuration(weeklyStats.seconds_studied_week)}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Continue Watching */}
          {continueList.length > 0 && (
            <section className="space-y-4">
              <h2 className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
                Continuar assistindo
              </h2>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {continueList.map((item) => {
                  const cover = mediaUrl(item.cover_url);
                  return (
                    <Link
                      key={item.lesson_id}
                      href={`/courses/${item.course_id}?lesson=${item.lesson_id}&play=1`}
                      className="card-interactive group flex items-center gap-4 p-3.5"
                    >
                      <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-[6px] bg-[#141414]">
                        {cover ? (
                          <img
                            src={cover}
                            alt={item.course_title}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--p-muted)]">
                            <Play className="h-4 w-4" />
                          </div>
                        )}
                        <div className="absolute inset-0 flex items-center justify-center bg-black/35">
                          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--p-accent)] text-[var(--p-accent-ink)]">
                            <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                          </span>
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[11px] font-medium text-[var(--p-accent)]">
                          {item.course_title}
                        </p>
                        <p className="mt-0.5 truncate text-sm font-medium text-white">
                          {item.lesson_code ? `${item.lesson_code} · ` : ""}
                          {item.lesson_title}
                        </p>
                        <div className="mt-2.5 flex items-center gap-2.5">
                          <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                            <div
                              className="h-full rounded-full bg-[var(--p-accent)]"
                              style={{ width: `${item.progress_percent}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-[11px] text-[var(--p-muted)]">
                            {formatDuration(item.position_seconds)}
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {/* Catalog Filters + Grid */}
          <section className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtrar cursos por status">
                {[
                  { key: "all", label: "Todos" },
                  { key: "in_progress", label: "Em andamento" },
                  { key: "not_started", label: "Não iniciados" },
                  { key: "completed", label: "Concluídos" },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    role="tab"
                    aria-selected={statusFilter === tab.key}
                    onClick={() => setStatusFilter(tab.key)}
                    className={`min-h-[36px] rounded-[8px] px-3.5 text-xs font-medium transition ${
                      statusFilter === tab.key
                        ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
                        : "border border-[var(--p-border)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}

                <span className="mx-1 hidden h-4 w-px bg-[var(--p-border)] sm:inline-block" aria-hidden="true" />

                <select
                  aria-label="Filtrar por prioridade"
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value)}
                  className="min-h-[36px] rounded-[8px] border border-[var(--p-border)] bg-[var(--p-surface)] px-3 text-xs text-white/90 outline-none focus:border-[var(--p-accent)] cursor-pointer"
                >
                  <option value="all">Todas prioridades</option>
                  <option value="queued">Minha fila</option>
                  <option value="high">Foco atual</option>
                  <option value="medium">Próximos</option>
                  <option value="low">Na fila</option>
                </select>

                <select
                  aria-label="Ritmo diário para estimativa de conclusão"
                  value={dailyGoalMinutes}
                  onChange={(e) => handleDailyGoalChange(Number(e.target.value))}
                  title="Ritmo diário usado para calcular os dias restantes de cada curso"
                  className="font-mono-num min-h-[36px] rounded-[8px] border border-[var(--p-border)] bg-[var(--p-surface)] px-3 text-xs text-[var(--p-muted)] outline-none focus:border-[var(--p-accent)] cursor-pointer"
                >
                  <option value={30}>Ritmo: 30m/dia</option>
                  <option value={45}>Ritmo: 45m/dia</option>
                  <option value={60}>Ritmo: 1h/dia</option>
                  <option value={90}>Ritmo: 1h30/dia</option>
                  <option value={120}>Ritmo: 2h/dia</option>
                </select>
              </div>

              {tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => setSelectedTag("")}
                    className={`min-h-[32px] rounded-[6px] px-2.5 text-xs transition ${
                      selectedTag === ""
                        ? "bg-white/10 text-white"
                        : "text-[var(--p-muted)] hover:text-white"
                    }`}
                  >
                    Todas as tags
                  </button>
                  {tags.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setSelectedTag(t.id === selectedTag ? "" : t.id)}
                      className={`min-h-[32px] rounded-[6px] border px-2.5 text-xs transition ${
                        selectedTag === t.id
                          ? "border-[var(--p-accent)] bg-[var(--p-accent)]/15 text-[var(--p-accent)]"
                          : "border-[var(--p-border)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:text-white"
                      }`}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {fetching ? (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="surface-card h-80 animate-pulse" />
                ))}
              </div>
            ) : courses.length === 0 ? (
              <div className="surface-card flex flex-col items-center justify-center px-6 py-20 text-center">
                <h2 className="text-lg font-medium text-white">Nenhum curso importado ainda</h2>
                <p className="mt-2 max-w-md text-sm text-[var(--p-muted)]">
                  {user.role === "ADMIN"
                    ? "Conecte sua conta do Telegram no painel Admin e importe seu primeiro grupo para montar a playlist."
                    : "Aguarde o administrador importar os cursos do Telegram para esta biblioteca."}
                </p>
                {user.role === "ADMIN" && (
                  <Link href="/admin" className="btn-primary mt-6">
                    Abrir painel Admin
                    <ArrowUpRight className="h-4 w-4" />
                  </Link>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {courses.map((course) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    dailyMinutesGoal={dailyGoalMinutes}
                    onPriorityChange={handlePriorityChange}
                  />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
