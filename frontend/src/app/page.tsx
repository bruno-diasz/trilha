"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  Clock,
  Flame,
  Play,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  apiFetch,
  ContinueWatchingItem,
  CourseSummary,
  mediaUrl,
  Tag,
} from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { CourseCard } from "@/components/CourseCard";
import { formatDuration, formatHumanDuration } from "@/lib/format";

interface WeeklyStats {
  streak_days: number;
  lessons_completed_week: number;
  seconds_studied_week: number;
  active_days_week: number;
  heatmap?: Array<{ date: string; count: number }>;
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
  const [activeTab, setActiveTab] = useState<string>("all");
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<number>(() => {
    if (typeof window === "undefined") return 45;
    const saved = Number(localStorage.getItem("trilha_daily_goal"));
    return saved > 0 ? saved : 45;
  });
  const [selectedTag, setSelectedTag] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResponse | null>(null);
  const [fetching, setFetching] = useState(true);
  const [filtering, setFiltering] = useState(false);

  function buildFilterParams() {
    const params = new URLSearchParams();
    if (activeTab === "queued") {
      params.set("priority", "queued");
    } else if (activeTab !== "all") {
      params.set("status", activeTab);
    }
    if (selectedTag) params.set("tag_id", selectedTag);
    return params;
  }

  // Load static/overview dashboard data once when user is ready
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    Promise.all([
      apiFetch<ContinueWatchingItem[]>("/api/courses/continue-watching"),
      apiFetch<Tag[]>("/api/courses/tags"),
      apiFetch<WeeklyStats>("/api/courses/stats/weekly").catch(() => null),
    ]).then(([cw, t, st]) => {
      if (cancelled) return;
      setContinueList(cw);
      setTags(t);
      setWeeklyStats(st);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Load courses when filter changes without wiping the grid with skeletons
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    if (!fetching) {
      setFiltering(true);
    }
    const params = buildFilterParams();

    apiFetch<CourseSummary[]>(`/api/courses?${params.toString()}`)
      .then((c) => {
        if (!cancelled) setCourses(c);
      })
      .finally(() => {
        if (!cancelled) {
          setFetching(false);
          setFiltering(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, activeTab, selectedTag]);

  async function handleToggleQueue(courseId: string, queued: boolean) {
    await apiFetch(`/api/courses/${courseId}/priority`, {
      method: "PUT",
      body: JSON.stringify({ priority: queued ? "high" : null }),
    });
    const params = buildFilterParams();
    const updated = await apiFetch<CourseSummary[]>(`/api/courses?${params.toString()}`);
    setCourses(updated);
  }

  function handleDailyGoalChange(minutes: number) {
    setDailyGoalMinutes(minutes);
    if (typeof window !== "undefined") {
      localStorage.setItem("trilha_daily_goal", String(minutes));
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
                  <CourseCard
                    key={c.id}
                    course={c}
                    dailyMinutesGoal={dailyGoalMinutes}
                    onToggleQueue={handleToggleQueue}
                  />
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
            <div className="surface-card flex flex-col items-center justify-center px-6 py-16 text-center">
              <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)]">
                <Search className="h-4 w-4" />
              </span>
              <p className="text-sm text-[var(--p-muted)]">
                Nenhum curso ou aula encontrado para essa busca.
              </p>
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

              {(() => {
                const weeklyGoalSeconds = dailyGoalMinutes * 7 * 60;
                const weeklyGoalPercent =
                  weeklyGoalSeconds > 0
                    ? Math.min(100, Math.round((weeklyStats.seconds_studied_week / weeklyGoalSeconds) * 100))
                    : 0;
                return (
                  <div className="surface-card flex items-center gap-3.5 px-4 py-3.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-[var(--p-accent)]/12 text-[var(--p-accent)]">
                      <Clock className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[11px] text-[var(--p-muted)]">Tempo na semana</p>
                        <select
                          aria-label="Meta diária de estudo"
                          value={dailyGoalMinutes}
                          onChange={(e) => handleDailyGoalChange(Number(e.target.value))}
                          title="Meta diária usada na barra semanal e na estimativa de dias dos cursos"
                          className="font-mono-num rounded-[5px] border border-[var(--p-border)] bg-[var(--p-bg)] px-1.5 py-0.5 text-[10px] text-[var(--p-muted)] outline-none transition hover:text-white focus:border-[var(--p-accent)] cursor-pointer"
                        >
                          <option value={30}>Meta: 30m/dia</option>
                          <option value={45}>Meta: 45m/dia</option>
                          <option value={60}>Meta: 1h/dia</option>
                          <option value={90}>Meta: 1h30/dia</option>
                          <option value={120}>Meta: 2h/dia</option>
                        </select>
                      </div>
                      <p className="font-mono-num text-base font-medium text-white">
                        {formatHumanDuration(weeklyStats.seconds_studied_week)}{" "}
                        <span className="text-xs font-normal text-[var(--p-muted)]">
                          / {formatHumanDuration(weeklyGoalSeconds)}
                        </span>
                      </p>
                      <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-[var(--p-accent)] transition-all duration-300"
                          style={{ width: `${weeklyGoalPercent}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })()}
            </section>
          )}

          {/* 42-day Study Consistency Heatmap */}
          {weeklyStats?.heatmap && weeklyStats.heatmap.length > 0 && (
            <section className="surface-card flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="shrink-0">
                <p className="text-xs font-medium text-white">Consistência de estudos</p>
                <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
                  Últimos {weeklyStats.heatmap.length} dias ·{" "}
                  {weeklyStats.heatmap.filter((d) => d.count > 0).length} dia(s) ativo(s)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1" aria-label="Mapa de consistência dos últimos 42 dias">
                {weeklyStats.heatmap.map((day) => {
                  const levelClass =
                    day.count === 0
                      ? "bg-white/[0.06]"
                      : day.count === 1
                        ? "bg-[var(--p-accent)]/30"
                        : day.count <= 3
                          ? "bg-[var(--p-accent)]/60"
                          : "bg-[var(--p-accent)]";
                  const [y, m, dd] = day.date.split("-");
                  const label = `${dd}/${m}/${y}: ${
                    day.count === 0
                      ? "sem atividade"
                      : `${day.count} ${day.count === 1 ? "atividade" : "atividades"}`
                  }`;
                  return (
                    <span
                      key={day.date}
                      title={label}
                      className={`h-3 w-3 rounded-[3px] transition-transform hover:scale-125 ${levelClass}`}
                    />
                  );
                })}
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
              <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filtrar cursos">
                {[
                  { key: "all", label: "Todos" },
                  { key: "in_progress", label: "Em andamento" },
                  { key: "not_started", label: "Não iniciados" },
                  { key: "completed", label: "Concluídos" },
                ].map((tab) => (
                  <button
                    key={tab.key}
                    role="tab"
                    aria-selected={activeTab === tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`min-h-[36px] rounded-[8px] px-3.5 text-xs font-medium transition cursor-pointer ${
                      activeTab === tab.key
                        ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
                        : "border border-[var(--p-border)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}

                <span
                  className="mx-1 hidden h-4 w-px bg-[var(--p-border)] sm:inline-block"
                  aria-hidden="true"
                />

                <button
                  role="tab"
                  aria-selected={activeTab === "queued"}
                  onClick={() => setActiveTab("queued")}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] px-3.5 text-xs font-medium transition cursor-pointer ${
                    activeTab === "queued"
                      ? "bg-[var(--p-accent)] text-[var(--p-accent-ink)]"
                      : "border border-[var(--p-border)] bg-[var(--p-surface)] text-[var(--p-muted)] hover:text-white"
                  }`}
                >
                  <Bookmark
                    className={`h-3.5 w-3.5 ${activeTab === "queued" ? "fill-current" : ""}`}
                  />
                  Salvos
                </button>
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
              activeTab !== "all" || selectedTag !== "" ? (
                <div className="surface-card flex flex-col items-center justify-center px-6 py-16 text-center">
                  <span className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)]">
                    {activeTab === "queued" ? (
                      <Bookmark className="h-4 w-4" />
                    ) : (
                      <BookOpen className="h-4 w-4" />
                    )}
                  </span>
                  <h2 className="text-base font-medium text-white">
                    {activeTab === "queued"
                      ? "Nenhum curso salvo ainda"
                      : "Nenhum curso encontrado neste filtro"}
                  </h2>
                  <p className="mt-2 max-w-md text-sm text-[var(--p-muted)]">
                    {activeTab === "queued"
                      ? "Clique no ícone de marcador em qualquer curso para salvá-lo aqui."
                      : "Tente trocar a aba ou limpar os filtros ativos."}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("all");
                      setSelectedTag("");
                    }}
                    className="btn-secondary mt-5"
                  >
                    Ver todos os cursos
                  </button>
                </div>
              ) : (
                <div className="surface-card flex flex-col items-center justify-center px-6 py-20 text-center">
                  <span className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)]">
                    <BookOpen className="h-4 w-4" />
                  </span>
                  <h2 className="text-lg font-medium text-white">Nenhum curso importado ainda</h2>
                  <p className="mt-2 max-w-md text-sm text-[var(--p-muted)]">
                    {user.role === "ADMIN"
                      ? "Conecte sua conta do Telegram em Configurações e importe seu primeiro grupo para montar a playlist."
                      : "Aguarde o administrador importar os cursos do Telegram para esta biblioteca."}
                  </p>
                  {user.role === "ADMIN" && (
                    <Link href="/admin" className="btn-primary mt-6">
                      Abrir Configurações
                      <ArrowUpRight className="h-4 w-4" />
                    </Link>
                  )}
                </div>
              )
            ) : (
              <div
                className={`grid grid-cols-1 gap-5 transition-opacity duration-150 sm:grid-cols-2 lg:grid-cols-3 ${
                  filtering ? "opacity-60" : "opacity-100"
                }`}
              >
                {courses.map((course) => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    dailyMinutesGoal={dailyGoalMinutes}
                    onToggleQueue={handleToggleQueue}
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
