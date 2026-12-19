"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  EyeOff,
  Layers,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { apiFetch, CourseSummary, FlashcardItem, FlashcardStats } from "@/lib/api";
import { AnimatedModal } from "@/components/AnimatedModal";
import { useAuth } from "@/components/AuthProvider";
import { MarkdownText } from "@/components/MarkdownText";
import { SlidingTabs } from "@/components/SlidingTabs";
import { ClickSpark } from "@/components/reactbits/ClickSpark";
import { CountUp } from "@/components/reactbits/CountUp";
import { SpotlightCard } from "@/components/reactbits/SpotlightCard";
import { useDelayedLoading } from "@/hooks/useDelayedLoading";
import { formatDuration } from "@/lib/format";
import { getViewCache, setViewCache } from "@/lib/viewCache";

function previewNextInterval(card: FlashcardItem, quality: 1 | 2 | 3 | 4): string {
  const ef = card.ease_factor || 2.5;
  const reps = card.repetitions || 0;
  const interval = card.interval_days || 0;

  if (quality === 1) return "Nesta sessão";
  if (reps === 0) {
    if (quality === 2) return "1d";
    if (quality === 3) return "2d";
    return "4d";
  }

  const good =
    reps === 1
      ? Math.max(3, Math.round(Math.max(interval, 1) * ef))
      : Math.max(interval + 1, Math.round(Math.max(interval, 1) * ef));

  if (quality === 3) return `${good}d`;

  if (quality === 2) {
    let hard = Math.max(interval >= 1 ? interval + 1 : 1, Math.round(Math.max(interval, 1) * 1.2));
    if (hard >= good) hard = Math.max(1, good - 1);
    return `${hard}d`;
  }

  const easy = Math.max(good + 1, Math.round(Math.max(interval, 1) * ef * 1.3));
  return `${easy}d`;
}

function isSameLocalDay(iso?: string | null): boolean {
  if (!iso) return false;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

function formatNextDueLabel(iso?: string | null): string | null {
  if (!iso) return null;
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const diffMs = target.getTime() - now.getTime();
  if (diffMs <= 0) return "disponível agora";

  const diffHours = Math.round(diffMs / (1000 * 60 * 60));
  if (diffHours < 1) return "em menos de 1 hora";
  if (diffHours < 20) return `em ${diffHours}h`;

  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetMidnight = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const dayDiff = Math.round((targetMidnight - todayMidnight) / (1000 * 60 * 60 * 24));
  const dateStr = target.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  if (dayDiff === 1) return `amanhã (${dateStr})`;
  if (dayDiff > 1 && dayDiff <= 7) return `em ${dayDiff} dias (${dateStr})`;
  return `em ${dateStr}`;
}

function escapeCsvCell(val: string): string {
  const clean = val.replace(/\r\n/g, "\n");
  if (/[",\n]/.test(clean)) {
    return `"${clean.replace(/"/g, '""')}"`;
  }
  return clean;
}

interface ReviewCache {
  courses: CourseSummary[];
  stats: FlashcardStats | null;
  dueCards: FlashcardItem[];
  allCards: FlashcardItem[];
}

export default function ReviewPage() {
  const { user, loading } = useAuth();
  const cached = getViewCache<ReviewCache>(user?.id, "review");
  const [hadInitialCache] = useState<boolean>(() => Boolean(cached));

  const [mode, setMode] = useState<"study" | "all">("study");
  const [courseFilter, setCourseFilter] = useState("");
  const [courses, setCourses] = useState<CourseSummary[]>(() => cached?.courses ?? []);
  const [stats, setStats] = useState<FlashcardStats | null>(() => cached?.stats ?? null);
  const [dueCards, setDueCards] = useState<FlashcardItem[]>(() => cached?.dueCards ?? []);
  const [allCards, setAllCards] = useState<FlashcardItem[]>(() => cached?.allCards ?? []);
  const [fetching, setFetching] = useState(!cached);
  const [filtering, setFiltering] = useState(false);
  const hasLoadedOnceRef = useRef(Boolean(cached));
  const loadSeqRef = useRef(0);
  const showSkeleton = useDelayedLoading(fetching, 160);

  const [sessionStarted, setSessionStarted] = useState(false);
  const [sessionTotal, setSessionTotal] = useState(0);
  const [sessionCompleted, setSessionCompleted] = useState(0);
  const [sessionHits, setSessionHits] = useState(0);
  const [sessionMisses, setSessionMisses] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [undoStack, setUndoStack] = useState<
    Array<{
      card: FlashcardItem;
      quality: 1 | 2 | 3 | 4;
      wasReviewedTodayBefore: boolean;
    }>
  >([]);
  const [undoing, setUndoing] = useState(false);

  // Free practice mode (study any cards without altering SM-2 schedule)
  const [practiceQueue, setPracticeQueue] = useState<FlashcardItem[] | null>(null);
  const [practiceUndoStack, setPracticeUndoStack] = useState<
    Array<{ queue: FlashcardItem[]; done: number }>
  >([]);
  const [practiceTotal, setPracticeTotal] = useState(0);
  const [practiceDone, setPracticeDone] = useState(0);

  // Hidden-by-default answers, search & safe 2-click delete in "Todos os cards"
  const [revealedCardIds, setRevealedCardIds] = useState<Record<string, boolean>>({});
  const [cardSearch, setCardSearch] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const deleteConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Edit modal
  const [editingCard, setEditingCard] = useState<FlashcardItem | null>(null);
  const [editFront, setEditFront] = useState("");
  const [editBack, setEditBack] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Create modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newCourseId, setNewCourseId] = useState("");
  const [newFront, setNewFront] = useState("");
  const [newBack, setNewBack] = useState("");
  const [creating, setCreating] = useState(false);
  const [cardAnim, setCardAnim] = useState<"next" | "prev" | "requeue">("next");
  const [cardExit, setCardExit] = useState<"next" | "prev" | "requeue" | null>(null);
  const [cardStep, setCardStep] = useState(0);
  const practiceTransitionRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stageContentRef = useRef<HTMLDivElement | null>(null);
  const [stageMinHeight, setStageMinHeight] = useState(0);

  const loadData = useCallback(
    async (cId: string, silent = false) => {
      const seq = ++loadSeqRef.current;
      if (hasLoadedOnceRef.current && !silent) {
        setFiltering(true);
      }
      const qs = cId ? `&course_id=${cId}` : "";
      const tzOffset = new Date().getTimezoneOffset();
      try {
        const [due, all, st] = await Promise.all([
          apiFetch<FlashcardItem[]>(`/api/flashcards?due_only=true${qs}`),
          apiFetch<FlashcardItem[]>(`/api/flashcards?due_only=false${qs}`),
          apiFetch<FlashcardStats>(`/api/flashcards/stats?tz_offset_minutes=${tzOffset}`),
        ]);
        if (seq !== loadSeqRef.current) return;
        setDueCards(due);
        setAllCards(all);
        setStats(st);
        if (!cId && user?.id) {
          const prev = getViewCache<ReviewCache>(user.id, "review");
          setViewCache<ReviewCache>(user.id, "review", {
            courses: prev?.courses ?? [],
            stats: st,
            dueCards: due,
            allCards: all,
          });
        }
      } finally {
        if (seq === loadSeqRef.current) {
          hasLoadedOnceRef.current = true;
          setFetching(false);
          setFiltering(false);
        }
      }
    },
    [user?.id]
  );

  useEffect(() => {
    if (!user) return;
    apiFetch<CourseSummary[]>("/api/courses")
      .then((list) => {
        setCourses(list);
        if (list.length > 0) {
          setNewCourseId((prev) => prev || list[0].id);
        }
        const prev = getViewCache<ReviewCache>(user.id, "review");
        setViewCache<ReviewCache>(user.id, "review", {
          courses: list,
          stats: prev?.stats ?? null,
          dueCards: prev?.dueCards ?? [],
          allCards: prev?.allCards ?? [],
        });
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const isSilentRefresh = !courseFilter && hasLoadedOnceRef.current;
    loadData(courseFilter, isSilentRefresh);
  }, [user, courseFilter, loadData]);

  useEffect(() => {
    if (!user || fetching || courseFilter) return;
    setViewCache<ReviewCache>(user.id, "review", {
      courses,
      stats,
      dueCards,
      allCards,
    });
  }, [user, fetching, courseFilter, courses, stats, dueCards, allCards]);

  useEffect(() => {
    return () => {
      if (deleteConfirmTimerRef.current) clearTimeout(deleteConfirmTimerRef.current);
      if (practiceTransitionRef.current) clearTimeout(practiceTransitionRef.current);
    };
  }, []);

  const isPracticeMode = practiceQueue !== null;
  const activeCard = isPracticeMode ? practiceQueue[0] || null : dueCards[0] || null;
  const currentCard = dueCards[0] || null;
  const canUndo = isPracticeMode ? practiceUndoStack.length > 0 : undoStack.length > 0;
  const undoCount = isPracticeMode ? practiceUndoStack.length : undoStack.length;

  // Keep session stage height non-shrinking while studying so browser never clamps scrollY upward
  useEffect(() => {
    const activeStudy = mode === "study" && (sessionStarted || isPracticeMode) && Boolean(activeCard);
    if (!activeStudy) {
      setStageMinHeight(0);
      return;
    }
    const el = stageContentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const sync = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        setStageMinHeight((prev) => (h > prev ? h : prev));
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, sessionStarted, isPracticeMode, activeCard]);

  const filteredAllCards = useMemo(() => {
    const term = cardSearch.trim().toLowerCase();
    if (!term) return allCards;
    return allCards.filter(
      (c) =>
        c.front.toLowerCase().includes(term) ||
        c.back.toLowerCase().includes(term) ||
        c.course_title.toLowerCase().includes(term) ||
        (c.lesson_title || "").toLowerCase().includes(term)
    );
  }, [allCards, cardSearch]);

  const nextDueLabel = useMemo(() => {
    if (courseFilter) {
      const nowMs = Date.now();
      const future = allCards
        .map((c) => c.due_at)
        .filter((d) => new Date(d).getTime() > nowMs)
        .sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
      return formatNextDueLabel(future[0] ?? null);
    }
    return formatNextDueLabel(stats?.next_due_at ?? null);
  }, [courseFilter, allCards, stats?.next_due_at]);

  function startScheduledSession() {
    setPracticeQueue(null);
    setSessionTotal(dueCards.length);
    setSessionCompleted(0);
    setSessionHits(0);
    setSessionMisses(0);
    setCardAnim("next");
    setCardStep((s) => s + 1);
    setRevealed(false);
    setSessionStarted(true);
  }

  function startFreePractice() {
    if (allCards.length === 0) return;
    setPracticeQueue([...allCards]);
    setPracticeUndoStack([]);
    setPracticeTotal(allCards.length);
    setPracticeDone(0);
    setCardAnim("next");
    setCardStep((s) => s + 1);
    setRevealed(false);
    setSessionStarted(true);
    setMode("study");
  }

  const getExitDelayMs = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 150;

  const handlePracticeNext = useCallback(
    (requeue: boolean) => {
      if (practiceTransitionRef.current || !practiceQueue || practiceQueue.length === 0) return;
      const dir = requeue ? "requeue" : "next";
      const delay = getExitDelayMs();
      const snapshotQueue = [...practiceQueue];
      const snapshotDone = practiceDone;
      const finish = () => {
        practiceTransitionRef.current = null;
        setCardExit(null);
        setCardAnim(dir);
        setCardStep((s) => s + 1);
        setRevealed(false);
        setPracticeUndoStack((stack) => [...stack, { queue: snapshotQueue, done: snapshotDone }]);
        setPracticeQueue((prev) => {
          if (!prev || prev.length === 0) return prev;
          const [head, ...rest] = prev;
          if (requeue) return [...rest, head];
          setPracticeDone((d) => d + 1);
          return rest;
        });
      };
      if (delay === 0) {
        finish();
        return;
      }
      setCardExit(dir);
      practiceTransitionRef.current = setTimeout(finish, delay);
    },
    [practiceQueue, practiceDone]
  );

  const handlePracticeUndo = useCallback(() => {
    if (practiceTransitionRef.current || practiceUndoStack.length === 0) return;
    const prevState = practiceUndoStack[practiceUndoStack.length - 1];
    const delay = getExitDelayMs();
    const finish = () => {
      practiceTransitionRef.current = null;
      setCardExit(null);
      setPracticeUndoStack((stack) => stack.slice(0, -1));
      setPracticeQueue(prevState.queue);
      setPracticeDone(prevState.done);
      setCardAnim("prev");
      setCardStep((s) => s + 1);
      setRevealed(true);
      setSessionStarted(true);
    };
    if (delay === 0 || !activeCard) {
      finish();
      return;
    }
    setCardExit("prev");
    practiceTransitionRef.current = setTimeout(finish, delay);
  }, [practiceUndoStack, activeCard]);

  const handleReview = useCallback(
    async (quality: 1 | 2 | 3 | 4) => {
      if (!currentCard || submittingReview) return;
      setSubmittingReview(true);
      const dir = quality === 1 ? "requeue" : "next";
      const delay = getExitDelayMs();
      if (delay > 0) setCardExit(dir);
      try {
        const previousSnapshot = currentCard;
        const wasReviewedTodayBefore = isSameLocalDay(previousSnapshot.last_reviewed_at);
        const [updated] = await Promise.all([
          apiFetch<FlashcardItem>(`/api/flashcards/${currentCard.id}/review`, {
            method: "POST",
            body: JSON.stringify({ quality }),
          }),
          delay > 0 ? new Promise((resolve) => setTimeout(resolve, delay)) : Promise.resolve(),
        ]);
        setCardExit(null);
        setUndoStack((stack) => [
          ...stack,
          { card: previousSnapshot, quality, wasReviewedTodayBefore },
        ]);
        setCardAnim(dir);
        setCardStep((s) => s + 1);
        setRevealed(false);
        if (quality === 1) {
          setSessionMisses((m) => m + 1);
        } else {
          setSessionHits((h) => h + 1);
          setSessionCompleted((c) => c + 1);
        }
        window.dispatchEvent(new Event("trilha-flashcards-changed"));
        setDueCards((prev) => {
          const rest = prev.slice(1);
          // If user missed it (quality=1), re-queue at the end of this session
          return quality === 1 ? [...rest, updated] : rest;
        });
        setAllCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setStats((prev) =>
          prev
            ? {
                ...prev,
                due_count: quality === 1 ? prev.due_count : Math.max(0, prev.due_count - 1),
                reviewed_today: wasReviewedTodayBefore
                  ? prev.reviewed_today
                  : prev.reviewed_today + 1,
                next_due_at:
                  quality > 1 &&
                  (!prev.next_due_at ||
                    new Date(updated.due_at).getTime() < new Date(prev.next_due_at).getTime())
                    ? updated.due_at
                    : prev.next_due_at,
              }
            : prev
        );
      } catch (err) {
        setCardExit(null);
        throw err;
      } finally {
        setSubmittingReview(false);
      }
    },
    [currentCard, submittingReview]
  );

  const handleUndoReview = useCallback(async () => {
    if (undoStack.length === 0 || undoing) return;
    const entry = undoStack[undoStack.length - 1];
    setUndoing(true);
    const delay = getExitDelayMs();
    if (delay > 0 && activeCard) setCardExit("prev");
    try {
      const prev = entry.card;
      const [restored] = await Promise.all([
        apiFetch<FlashcardItem>(`/api/flashcards/${prev.id}/undo`, {
          method: "POST",
          body: JSON.stringify({
            ease_factor: prev.ease_factor,
            interval_days: prev.interval_days,
            repetitions: prev.repetitions,
            due_at: prev.due_at,
            last_reviewed_at: prev.last_reviewed_at ?? null,
          }),
        }),
        delay > 0 && activeCard
          ? new Promise((resolve) => setTimeout(resolve, delay))
          : Promise.resolve(),
      ]);
      setCardExit(null);
      setDueCards((list) => [restored, ...list.filter((c) => c.id !== restored.id)]);
      setAllCards((list) => list.map((c) => (c.id === restored.id ? restored : c)));
      if (entry.quality === 1) {
        setSessionMisses((m) => Math.max(0, m - 1));
      } else {
        setSessionHits((h) => Math.max(0, h - 1));
        setSessionCompleted((c) => Math.max(0, c - 1));
      }
      setStats((st) =>
        st
          ? {
              ...st,
              due_count: entry.quality === 1 ? st.due_count : st.due_count + 1,
              reviewed_today: entry.wasReviewedTodayBefore
                ? st.reviewed_today
                : Math.max(0, st.reviewed_today - 1),
            }
          : st
      );
      setUndoStack((stack) => stack.slice(0, -1));
      setCardAnim("prev");
      setCardStep((s) => s + 1);
      setRevealed(true);
      setSessionStarted(true);
      window.dispatchEvent(new Event("trilha-flashcards-changed"));
    } catch (err) {
      setCardExit(null);
      throw err;
    } finally {
      setUndoing(false);
    }
  }, [undoStack, undoing, activeCard]);

  function openEditModal(card: FlashcardItem) {
    setEditingCard(card);
    setEditFront(card.front);
    setEditBack(card.back);
  }

  async function handleSaveEdit(e?: React.FormEvent) {
    e?.preventDefault();
    if (!editingCard || !editFront.trim() || !editBack.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const updated = await apiFetch<FlashcardItem>(`/api/flashcards/${editingCard.id}`, {
        method: "PATCH",
        body: JSON.stringify({ front: editFront.trim(), back: editBack.trim() }),
      });
      setDueCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setAllCards((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setPracticeQueue((prev) =>
        prev ? prev.map((c) => (c.id === updated.id ? updated : c)) : null
      );
      setEditingCard(null);
    } finally {
      setSavingEdit(false);
    }
  }

  const openCreateModal = useCallback(() => {
    if (courses.length === 0) return;
    if (courseFilter && courses.some((c) => c.id === courseFilter)) {
      setNewCourseId(courseFilter);
    } else if (!newCourseId || !courses.some((c) => c.id === newCourseId)) {
      setNewCourseId(courses[0].id);
    }
    setShowCreateModal(true);
  }, [courses, courseFilter, newCourseId]);

  // Keyboard shortcuts: N = new card (any tab); study mode: Enter/Space = start or reveal, 1/2/3/4 = rate, Esc = exit, Ctrl+Z = undo
  useEffect(() => {
    if (showCreateModal || editingCard) return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && e.key.toLowerCase() === "n") {
        if (courses.length > 0) {
          e.preventDefault();
          openCreateModal();
        }
        return;
      }
      if (mode !== "study") return;
      if (isPracticeMode) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && practiceUndoStack.length > 0) {
          e.preventDefault();
          handlePracticeUndo();
        } else if (e.key === "Escape") {
          e.preventDefault();
          setPracticeQueue(null);
          setPracticeUndoStack([]);
          setSessionStarted(false);
          setRevealed(false);
        } else if (activeCard && e.code === "Space" && !revealed) {
          e.preventDefault();
          setRevealed(true);
        } else if (activeCard && revealed && (e.key === "1" || e.key === "ArrowLeft")) {
          e.preventDefault();
          handlePracticeNext(true);
        } else if (
          activeCard &&
          revealed &&
          (e.key === "2" || e.key === "Enter" || e.key === "ArrowRight")
        ) {
          e.preventDefault();
          handlePracticeNext(false);
        }
        return;
      }
      if (!sessionStarted) {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && undoStack.length > 0) {
          e.preventDefault();
          handleUndoReview();
        } else if (currentCard && (e.code === "Space" || e.key === "Enter")) {
          e.preventDefault();
          setSessionTotal(dueCards.length);
          setSessionCompleted(0);
          setSessionHits(0);
          setSessionMisses(0);
          setRevealed(false);
          setSessionStarted(true);
        }
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setSessionStarted(false);
        setRevealed(false);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && undoStack.length > 0) {
        e.preventDefault();
        handleUndoReview();
      } else if (currentCard && e.code === "Space" && !revealed) {
        e.preventDefault();
        setRevealed(true);
      } else if (currentCard && revealed && ["1", "2", "3", "4"].includes(e.key)) {
        e.preventDefault();
        handleReview(Number(e.key) as 1 | 2 | 3 | 4);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    mode,
    courses.length,
    openCreateModal,
    isPracticeMode,
    activeCard,
    sessionStarted,
    currentCard,
    dueCards.length,
    revealed,
    showCreateModal,
    editingCard,
    undoStack.length,
    practiceUndoStack.length,
    handleReview,
    handleUndoReview,
    handlePracticeNext,
    handlePracticeUndo,
  ]);

  async function handleCreateCard(e: React.FormEvent) {
    e.preventDefault();
    if (!newCourseId || !newFront.trim() || !newBack.trim()) return;
    setCreating(true);
    try {
      await apiFetch("/api/flashcards", {
        method: "POST",
        body: JSON.stringify({
          course_id: newCourseId,
          front: newFront.trim(),
          back: newBack.trim(),
        }),
      });
      setNewFront("");
      setNewBack("");
      setShowCreateModal(false);
      await loadData(courseFilter);
      window.dispatchEvent(new Event("trilha-flashcards-changed"));
    } finally {
      setCreating(false);
    }
  }

  async function handleDeleteCard(cardId: string) {
    if (confirmDeleteId !== cardId) {
      setConfirmDeleteId(cardId);
      if (deleteConfirmTimerRef.current) clearTimeout(deleteConfirmTimerRef.current);
      deleteConfirmTimerRef.current = setTimeout(() => setConfirmDeleteId(null), 3500);
      return;
    }
    setConfirmDeleteId(null);
    if (deleteConfirmTimerRef.current) clearTimeout(deleteConfirmTimerRef.current);
    const wasDue = dueCards.some((c) => c.id === cardId);
    await apiFetch(`/api/flashcards/${cardId}`, { method: "DELETE" });
    setDueCards((prev) => prev.filter((c) => c.id !== cardId));
    setAllCards((prev) => prev.filter((c) => c.id !== cardId));
    setPracticeQueue((prev) => (prev ? prev.filter((c) => c.id !== cardId) : null));
    setUndoStack((prev) => prev.filter((item) => item.card.id !== cardId));
    setStats((prev) =>
      prev
        ? {
            ...prev,
            total_count: Math.max(0, prev.total_count - 1),
            due_count: wasDue ? Math.max(0, prev.due_count - 1) : prev.due_count,
          }
        : prev
    );
    window.dispatchEvent(new Event("trilha-flashcards-changed"));
  }

  function handleExportAnkiCsv() {
    if (allCards.length === 0) return;
    const rows = allCards.map((c) => {
      const tag = c.course_title.replace(/\s+/g, "_");
      return `${escapeCsvCell(c.front)},${escapeCsvCell(c.back)},${escapeCsvCell(tag)}`;
    });
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trilha-flashcards-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading || !user) return null;

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-6 px-4 py-6 sm:space-y-8 sm:px-8 sm:py-10">
      {/* Header */}
      <section className="flex flex-col gap-5 border-b border-[var(--p-border)] pb-6 sm:pb-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="shrink-0 space-y-1.5">
          <p className="font-mono-num text-xs uppercase tracking-wider text-[var(--p-muted)]">
            {stats
              ? `${stats.due_count} pendentes · ${stats.reviewed_today} hoje · ${stats.total_count} total`
              : "Repetição espaçada"}
          </p>
          <h1 className="text-3xl tracking-[-0.04em] text-white sm:text-4xl">
            Revisão ativa
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 lg:flex-nowrap">
          <select
            aria-label="Filtrar flashcards por curso"
            value={courseFilter}
            onChange={(e) => {
              setCourseFilter(e.target.value);
              setPracticeQueue(null);
              setPracticeUndoStack([]);
              setUndoStack([]);
              setRevealed(false);
              setSessionStarted(false);
            }}
            className="field-input !w-full sm:!w-56"
          >
            <option value="">Todos os cursos</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportAnkiCsv}
            disabled={allCards.length === 0}
            title="Exportar CSV compatível com o Anki"
            className="btn-secondary flex-1 shrink-0 sm:flex-none"
          >
            <Download className="h-4 w-4" />
            Exportar Anki
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            disabled={courses.length === 0}
            title="Criar novo flashcard (N)"
            className="btn-primary flex-1 shrink-0 sm:flex-none"
          >
            <Plus className="h-4 w-4" />
            Novo card
            <kbd className="font-mono-num hidden rounded border border-black/20 bg-black/10 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-black/75 sm:inline-block">
              N
            </kbd>
          </button>
        </div>
      </section>

      {fetching ? (
        showSkeleton ? (
          <div className="content-reveal space-y-6">
            <div className="h-10 w-64 animate-pulse rounded-[10px] border border-[var(--p-border)] bg-[var(--p-surface)]" />
            <div className="surface-card h-72 animate-pulse" />
          </div>
        ) : (
          <div className="min-h-[340px]" aria-hidden="true" />
        )
      ) : (
        <div
          className={`${hadInitialCache ? "" : "content-reveal "}space-y-8 transition-opacity duration-150 ${
            filtering ? "opacity-60" : "opacity-100"
          }`}
        >
        {/* Mode tabs (mounted alongside loaded counts so pill width never jumps) */}
        <SlidingTabs
          ariaLabel="Modo de revisão"
          value={mode}
          onChange={setMode}
          items={[
            { key: "study", label: `Revisar agora (${dueCards.length})` },
            { key: "all", label: `Todos os cards (${allCards.length})` },
          ]}
        />

        {mode === "study" ? (
        activeCard ? (
          !sessionStarted && !isPracticeMode ? (
            <SpotlightCard className="surface-card mx-auto flex max-w-xl flex-col items-center justify-center px-6 py-16 text-center">
              <span className="relative z-10 mb-4 flex h-12 w-12 items-center justify-center rounded-[12px] border border-[var(--p-accent)]/35 bg-[var(--p-accent)]/12 text-[var(--p-accent)]">
                <Layers className="h-5 w-5" />
              </span>
              <h2 className="relative z-10 text-xl font-medium text-white">
                <CountUp
                  to={dueCards.length}
                  animateOnMount={!hadInitialCache}
                  className="font-mono-num"
                />{" "}
                {dueCards.length === 1 ? "card pronto" : "cards prontos"} para revisão
              </h2>
              <p className="relative z-10 mt-2 max-w-md text-sm text-[var(--p-muted)]">
                Use <span className="font-mono-num text-white/85">Espaço</span> para virar o card e{" "}
                <span className="font-mono-num text-white/85">1–4</span> para avaliar sua memória.
              </p>
              <div className="relative z-10 mt-6 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={startScheduledSession}
                  className="btn-primary px-6"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Iniciar revisão
                </button>
                {allCards.length > dueCards.length && (
                  <button
                    type="button"
                    onClick={startFreePractice}
                    title="Pratique todos os cards sem alterar o agendamento SM-2"
                    className="btn-secondary text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[var(--p-accent)]" />
                    Prática livre ({allCards.length})
                  </button>
                )}
              </div>
            </SpotlightCard>
          ) : (
          <div
            className="mx-auto max-w-2xl"
            style={stageMinHeight > 0 ? { minHeight: `${stageMinHeight}px` } : undefined}
          >
          <div ref={stageContentRef} className="space-y-5">
            {/* Session progress bar */}
            {(() => {
              const total = isPracticeMode ? practiceTotal : Math.max(sessionTotal, dueCards.length + sessionCompleted);
              const done = isPracticeMode ? practiceDone : sessionCompleted;
              const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
              return (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-2">
                      {isPracticeMode ? (
                        <span className="inline-flex items-center gap-1 rounded-[5px] border border-sky-400/35 bg-sky-500/12 px-2 py-0.5 text-[10px] font-medium text-sky-300">
                          <Sparkles className="h-3 w-3" />
                          Modo livre · não altera o SM-2
                        </span>
                      ) : (
                        <span className="font-mono-num text-[var(--p-muted)]">
                          Progresso da sessão
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono-num text-[var(--p-muted)]">
                        <span className="text-white">{done}</span>/{total} ({pct}%)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (isPracticeMode) {
                            setPracticeQueue(null);
                            setPracticeUndoStack([]);
                          }
                          setSessionStarted(false);
                          setRevealed(false);
                        }}
                        title="Voltar à tela inicial da revisão (Esc)"
                        className="text-[11px] text-[var(--p-muted)] transition hover:text-white cursor-pointer"
                      >
                        {isPracticeMode ? "Sair do modo livre" : "Sair"}
                      </button>
                    </div>
                  </div>
                  <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ease-out ${
                        isPracticeMode ? "bg-sky-400" : "bg-[var(--p-accent)]"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()}

            {(() => {
              const remainingCount = isPracticeMode ? practiceQueue.length : dueCards.length;
              const cardMotionClass = cardExit
                ? cardExit === "prev"
                  ? "t-card-out-prev"
                  : cardExit === "requeue"
                    ? "t-card-out-requeue"
                    : "t-card-out-next"
                : cardAnim === "prev"
                  ? "t-card-in-prev"
                  : cardAnim === "requeue"
                    ? "t-card-in-requeue"
                    : "t-card-in-next";
              return (
              <ClickSpark sparkColor="#dafa9c" sparkSize={8} sparkRadius={16} sparkCount={8}>
              <div className="relative pb-2.5">
                {/* Subtle deck stack behind active flashcard */}
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-6 bottom-0 h-5 rounded-b-[10px] border border-t-0 border-[var(--p-border)]/50 bg-[var(--p-surface)]/45 transition-[opacity,transform] duration-200 ease-out ${
                    remainingCount >= 3 ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-1.5"
                  }`}
                />
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-x-3 bottom-1 h-5 rounded-b-[10px] border border-t-0 border-[var(--p-border)]/80 bg-[var(--p-surface)]/75 transition-[opacity,transform] duration-200 ease-out ${
                    remainingCount >= 2 ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-1.5"
                  }`}
                />

                <div
                  key={`${activeCard.id}-${cardStep}`}
                  className={`surface-card relative z-10 overflow-hidden ${cardMotionClass}`}
                >
                    {/* Card metadata header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--p-border)] bg-white/[0.015] px-5 py-3 text-xs">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium text-[var(--p-accent)]">
                          {activeCard.course_title}
                        </span>
                        {activeCard.lesson_title && (
                          <>
                            <span className="text-[var(--p-muted)]">/</span>
                            <span className="truncate text-white/75">{activeCard.lesson_title}</span>
                          </>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {activeCard.lesson_id && (
                          <Link
                            href={`/courses/${activeCard.course_id}?lesson=${activeCard.lesson_id}${
                              activeCard.timestamp_seconds ? `&t=${activeCard.timestamp_seconds}` : ""
                            }&play=1`}
                            className="font-mono-num inline-flex shrink-0 items-center gap-1 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2 py-0.5 text-[11px] text-white/80 transition hover:border-[var(--p-accent)]/50 hover:text-[var(--p-accent)]"
                          >
                            <Clock className="h-3 w-3" />
                            {activeCard.timestamp_seconds
                              ? `Ver na aula (${formatDuration(activeCard.timestamp_seconds)})`
                              : "Ver na aula"}
                            <ArrowUpRight className="h-3 w-3" />
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(activeCard)}
                          aria-label="Editar este flashcard"
                          title="Editar card"
                          className="rounded-[6px] p-1 text-[var(--p-muted)] transition hover:bg-white/[0.06] hover:text-white cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Front */}
                    <div className="min-h-[160px] p-6 sm:p-8">
                      <p className="font-mono-num mb-3 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                        Frente
                      </p>
                      <div className="text-base">
                        <MarkdownText content={activeCard.front} />
                      </div>
                    </div>

                    {/* Back (smooth grid expand when revealed) */}
                    <div
                      className="t-card-answer"
                      data-open={revealed ? "true" : "false"}
                      aria-hidden={!revealed}
                    >
                      <div className="t-card-answer-inner">
                        <div className="border-t border-dashed border-[var(--p-border)] bg-white/[0.02] p-6 sm:p-8">
                          <p className="font-mono-num mb-3 text-[10px] uppercase tracking-wider text-[var(--p-accent)]">
                            Resposta
                          </p>
                          <MarkdownText content={activeCard.back} />
                        </div>
                      </div>
                    </div>

                  {/* Action Footer */}
                  <div className="border-t border-[var(--p-border)] bg-[var(--p-bg)] p-4">
                  {!revealed ? (
                    <button
                      type="button"
                      onClick={() => setRevealed(true)}
                      className="btn-primary w-full"
                    >
                      Mostrar resposta
                      <span className="font-mono-num ml-1 hidden rounded bg-black/15 px-1.5 py-0.5 text-[10px] sm:inline">
                        Espaço
                      </span>
                    </button>
                  ) : isPracticeMode ? (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handlePracticeNext(true)}
                        className="flex flex-col items-center justify-center rounded-[8px] border border-amber-400/35 bg-amber-500/10 py-2.5 text-amber-200 transition hover:bg-amber-500/20 cursor-pointer"
                      >
                        <span className="text-xs font-semibold">
                          Rever depois <span className="font-mono-num hidden opacity-60 sm:inline">(1)</span>
                        </span>
                        <span className="font-mono-num mt-0.5 text-[10px] opacity-75">
                          Volta no fim da fila
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handlePracticeNext(false)}
                        className="flex flex-col items-center justify-center rounded-[8px] border border-[var(--p-accent)]/40 bg-[var(--p-accent)]/12 py-2.5 text-[var(--p-accent)] transition hover:bg-[var(--p-accent)]/22 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1 text-xs font-semibold">
                          Próximo card <ArrowRight className="h-3.5 w-3.5" />
                        </span>
                        <span className="font-mono-num mt-0.5 text-[10px] opacity-75">
                          Enter / 2
                        </span>
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {(
                        [
                          { q: 1 as const, label: "Errei", key: "1", cls: "border-red-400/35 bg-red-500/10 text-red-300 hover:bg-red-500/20" },
                          { q: 2 as const, label: "Difícil", key: "2", cls: "border-amber-400/35 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20" },
                          { q: 3 as const, label: "Bom", key: "3", cls: "border-[var(--p-accent)]/40 bg-[var(--p-accent)]/12 text-[var(--p-accent)] hover:bg-[var(--p-accent)]/22" },
                          { q: 4 as const, label: "Fácil", key: "4", cls: "border-sky-400/35 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20" },
                        ]
                      ).map((opt) => (
                        <button
                          key={opt.q}
                          type="button"
                          disabled={submittingReview}
                          onClick={() => handleReview(opt.q)}
                          className={`flex flex-col items-center justify-center rounded-[8px] border py-2.5 transition cursor-pointer disabled:opacity-50 ${opt.cls}`}
                        >
                          <span className="text-xs font-semibold">
                            {opt.label}{" "}
                            <span className="font-mono-num hidden opacity-60 sm:inline">({opt.key})</span>
                          </span>
                          <span className="font-mono-num mt-0.5 text-[10px] opacity-75">
                            {previewNextInterval(activeCard, opt.q)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  </div>
                </div>
              </div>
              </ClickSpark>
              );
            })()}

            <div className="flex items-center justify-between gap-3">
              <p className="font-mono-num text-[11px] text-[var(--p-muted)]">
                {isPracticeMode
                  ? `Restam ${practiceQueue.length} ${practiceQueue.length === 1 ? "card" : "cards"} na prática livre`
                  : `Restam ${dueCards.length} ${dueCards.length === 1 ? "card" : "cards"} nesta fila`}
              </p>
              {canUndo && (
                <button
                  type="button"
                  onClick={isPracticeMode ? handlePracticeUndo : handleUndoReview}
                  disabled={undoing}
                  title="Desfazer última resposta (Ctrl+Z)"
                  className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-surface)] px-2.5 py-1 text-[11px] text-[var(--p-muted)] transition hover:text-white cursor-pointer disabled:opacity-50"
                >
                  <Undo2 className="h-3 w-3" />
                  Desfazer
                  {undoCount > 1 && <span className="font-mono-num opacity-70">({undoCount})</span>}
                  <span className="hidden opacity-60 sm:inline">· Ctrl+Z</span>
                </button>
              )}
            </div>
          </div>
          </div>
          )
        ) : (
          <div className="surface-card flex flex-col items-center justify-center px-6 py-20 text-center">
            <span className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-[10px] border border-[var(--p-accent)]/30 bg-[var(--p-accent)]/10 text-[var(--p-accent)]">
              {allCards.length > 0 ? (
                <CheckCircle2 className="h-5 w-5" />
              ) : (
                <Layers className="h-5 w-5" />
              )}
            </span>
            <h2 className="text-base font-medium text-white">
              {isPracticeMode
                ? "Prática livre concluída!"
                : allCards.length > 0
                  ? "Tudo revisado por hoje!"
                  : "Nenhum flashcard criado ainda"}
            </h2>
            <p className="mt-1.5 max-w-md text-sm text-[var(--p-muted)]">
              {isPracticeMode
                ? `Você passou por ${practiceDone} ${practiceDone === 1 ? "card" : "cards"} sem alterar o agendamento SM-2.`
                : allCards.length > 0
                  ? nextDueLabel
                    ? `Próxima revisão prevista ${nextDueLabel}.`
                    : "Seus cards voltarão automaticamente na data ideal pela repetição espaçada."
                  : "Crie flashcards enquanto assiste às aulas (na aba Flashcards) ou clique em Novo card acima."}
            </p>

            {!isPracticeMode && sessionCompleted > 0 && (
              <div className="font-mono-num mt-4 inline-flex flex-wrap items-center justify-center gap-2 rounded-[8px] border border-[var(--p-accent)]/25 bg-[var(--p-accent)]/[0.08] px-3.5 py-1.5 text-xs text-[var(--p-accent)]">
                <span>
                  {sessionCompleted} {sessionCompleted === 1 ? "card concluído" : "cards concluídos"}
                </span>
                <span>·</span>
                <span>
                  {Math.round(
                    (sessionHits / Math.max(1, sessionHits + sessionMisses)) * 100
                  )}
                  % de acerto
                </span>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
              {isPracticeMode && (
                <button
                  type="button"
                  onClick={() => {
                    setPracticeQueue(null);
                    setPracticeUndoStack([]);
                    setSessionStarted(false);
                  }}
                  className="btn-secondary text-xs"
                >
                  Voltar à revisão
                </button>
              )}
              {canUndo && (
                <button
                  type="button"
                  onClick={isPracticeMode ? handlePracticeUndo : handleUndoReview}
                  disabled={undoing}
                  className="btn-secondary text-xs"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Desfazer último card
                </button>
              )}
              {allCards.length > 0 && (
                <button
                  type="button"
                  onClick={startFreePractice}
                  className="btn-primary text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isPracticeMode ? "Praticar novamente" : `Prática livre (${allCards.length})`}
                </button>
              )}
              {allCards.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPracticeQueue(null);
                    setMode("all");
                  }}
                  className="btn-secondary text-xs"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Ver todos os cards ({allCards.length})
                </button>
              )}
            </div>
          </div>
        )
      ) : allCards.length === 0 ? (
        <div className="surface-card flex flex-col items-center justify-center px-6 py-20 text-center">
          <span className="mb-3.5 flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--p-border)] bg-[var(--p-bg)] text-[var(--p-muted)]">
            <Layers className="h-4 w-4" />
          </span>
          <h2 className="text-base font-medium text-white">Nenhum flashcard encontrado</h2>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--p-muted)]" />
            <input
              type="search"
              aria-label="Buscar nos flashcards"
              value={cardSearch}
              onChange={(e) => setCardSearch(e.target.value)}
              placeholder="Buscar na frente, verso ou aula..."
              className="field-input !pl-10 !pr-9"
            />
            {cardSearch && (
              <button
                type="button"
                onClick={() => setCardSearch("")}
                aria-label="Limpar busca"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--p-muted)] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {filteredAllCards.length === 0 ? (
            <div className="surface-card flex flex-col items-center justify-center px-6 py-16 text-center">
              <p className="text-sm text-[var(--p-muted)]">
                Nenhum flashcard corresponde a &ldquo;{cardSearch}&rdquo;.
              </p>
            </div>
          ) : (
          <div className="space-y-3">
          {filteredAllCards.map((card) => {
            const isDue = new Date(card.due_at).getTime() <= Date.now();
            const isAnswerOpen = Boolean(revealedCardIds[card.id]);
            const isConfirmingDelete = confirmDeleteId === card.id;
            return (
              <article key={card.id} className="surface-card group p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--p-border)] pb-3 text-xs">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-medium text-[var(--p-accent)]">{card.course_title}</span>
                    {card.lesson_title && (
                      <>
                        <span className="text-[var(--p-muted)]">/</span>
                        <span className="truncate text-white/75">{card.lesson_title}</span>
                      </>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-mono-num rounded-[5px] border px-2 py-0.5 text-[10px] ${
                        isDue
                          ? "border-[var(--p-accent)]/35 bg-[var(--p-accent)]/12 text-[var(--p-accent)]"
                          : "border-[var(--p-border)] text-[var(--p-muted)]"
                      }`}
                    >
                      {isDue
                        ? "Vencido"
                        : `Próxima: ${new Date(card.due_at).toLocaleDateString("pt-BR")}`}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRevealedCardIds((prev) => ({ ...prev, [card.id]: !prev[card.id] }))
                      }
                      aria-label={isAnswerOpen ? "Ocultar resposta" : "Ver resposta"}
                      title={isAnswerOpen ? "Ocultar resposta" : "Ver resposta"}
                      className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--p-border)] bg-[var(--p-bg)] px-2 py-1 text-[11px] text-[var(--p-muted)] transition hover:text-white cursor-pointer"
                    >
                      {isAnswerOpen ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span className="hidden sm:inline">
                        {isAnswerOpen ? "Ocultar" : "Ver resposta"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(card)}
                      aria-label="Editar flashcard"
                      title="Editar"
                      className="flex h-8 w-8 items-center justify-center rounded-[6px] text-[var(--p-muted)] transition hover:text-white sm:h-auto sm:w-auto sm:p-1 cursor-pointer"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCard(card.id)}
                      aria-label={isConfirmingDelete ? "Confirmar exclusão do flashcard" : "Excluir flashcard"}
                      title={isConfirmingDelete ? "Clique novamente para excluir" : "Excluir"}
                      className={`inline-flex min-h-[32px] items-center justify-center gap-1 rounded-[6px] px-2 py-1 text-[11px] transition sm:min-h-0 sm:px-1.5 cursor-pointer ${
                        isConfirmingDelete
                          ? "border border-red-400/40 bg-red-500/15 font-medium text-red-300"
                          : "text-[var(--p-muted)] hover:text-red-400"
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {isConfirmingDelete && <span>Confirmar?</span>}
                    </button>
                  </div>
                </div>
                <div className="mt-3.5 space-y-3">
                  <div>
                    <p className="font-mono-num mb-1 text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                      Frente
                    </p>
                    <MarkdownText content={card.front} />
                  </div>
                  {isAnswerOpen && (
                    <div className="content-reveal border-t border-dashed border-[var(--p-border)] pt-3">
                      <p className="font-mono-num mb-1 text-[10px] uppercase tracking-wider text-[var(--p-accent)]">
                        Resposta
                      </p>
                      <MarkdownText content={card.back} />
                    </div>
                  )}
                </div>
              </article>
            );
          })}
          </div>
          )}
        </div>
      )}
        </div>
      )}

      {/* Edit Flashcard Modal */}
      <AnimatedModal
        open={Boolean(editingCard)}
        canClose={!savingEdit}
        onClose={() => setEditingCard(null)}
        ariaLabel="Editar flashcard"
      >
        <form
          onSubmit={handleSaveEdit}
          className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
        >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-medium text-white">Editar flashcard</h2>
              <button
                type="button"
                onClick={() => setEditingCard(null)}
                className="text-[var(--p-muted)] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Frente</label>
                <textarea
                  rows={3}
                  required
                  autoFocus
                  value={editFront}
                  onChange={(e) => setEditFront(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && editFront.trim() && editBack.trim()) {
                      e.preventDefault();
                      handleSaveEdit();
                    }
                  }}
                  className="field-input !min-h-[80px] py-2"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Verso</label>
                <textarea
                  rows={3}
                  required
                  value={editBack}
                  onChange={(e) => setEditBack(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && editFront.trim() && editBack.trim()) {
                      e.preventDefault();
                      handleSaveEdit();
                    }
                  }}
                  className="field-input !min-h-[80px] py-2"
                />
              </div>

              {(editFront.trim() || editBack.trim()) && (
                <div className="max-h-32 space-y-2 overflow-y-auto rounded-[8px] border border-dashed border-[var(--p-border)] bg-white/[0.02] px-3 py-2 text-xs">
                  <p className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                    Pré-visualização
                  </p>
                  {editFront.trim() && <MarkdownText content={editFront} />}
                  {editBack.trim() && (
                    <div className="border-t border-[var(--p-border)] pt-2">
                      <MarkdownText content={editBack} />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--p-border)] pt-4">
              <span className="font-mono-num text-[10px] text-[var(--p-muted)]">
                Ctrl+Enter para salvar
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingCard(null)}
                  className="btn-secondary !min-h-[36px] text-xs"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={savingEdit} className="btn-primary !min-h-[36px] text-xs">
                  <Check className="h-3.5 w-3.5" />
                  {savingEdit ? "Salvando..." : "Salvar"}
                </button>
              </div>
            </div>
          </form>
      </AnimatedModal>

      {/* Create Flashcard Modal */}
      <AnimatedModal
        open={showCreateModal}
        canClose={!creating}
        onClose={() => setShowCreateModal(false)}
        ariaLabel="Criar flashcard"
      >
        <form
          onSubmit={handleCreateCard}
          className="surface-card w-full max-w-md space-y-4 p-6 shadow-2xl"
        >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-medium text-white">Novo flashcard</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-[var(--p-muted)] hover:text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Curso</label>
                <select
                  required
                  value={newCourseId}
                  onChange={(e) => setNewCourseId(e.target.value)}
                  className="field-input"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Frente</label>
                <textarea
                  rows={3}
                  required
                  autoFocus
                  value={newFront}
                  onChange={(e) => setNewFront(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && newFront.trim() && newBack.trim()) {
                      e.preventDefault();
                      handleCreateCard(e as unknown as React.FormEvent);
                    }
                  }}
                  placeholder="Pergunta ou conceito (suporta Markdown)..."
                  className="field-input !min-h-[80px] py-2"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/80">Verso</label>
                <textarea
                  rows={3}
                  required
                  value={newBack}
                  onChange={(e) => setNewBack(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && newFront.trim() && newBack.trim()) {
                      e.preventDefault();
                      handleCreateCard(e as unknown as React.FormEvent);
                    }
                  }}
                  placeholder="Resposta..."
                  className="field-input !min-h-[80px] py-2"
                />
              </div>

              {(newFront.trim() || newBack.trim()) && (
                <div className="max-h-32 space-y-2 overflow-y-auto rounded-[8px] border border-dashed border-[var(--p-border)] bg-white/[0.02] px-3 py-2 text-xs">
                  <p className="font-mono-num text-[10px] uppercase tracking-wider text-[var(--p-muted)]">
                    Pré-visualização
                  </p>
                  {newFront.trim() && <MarkdownText content={newFront} />}
                  {newBack.trim() && (
                    <div className="border-t border-[var(--p-border)] pt-2">
                      <MarkdownText content={newBack} />
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--p-border)] pt-4">
              <span className="font-mono-num text-[10px] text-[var(--p-muted)]">
                Ctrl+Enter para criar
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="btn-secondary !min-h-[36px] text-xs"
                >
                  Cancelar
                </button>
                <button type="submit" disabled={creating} className="btn-primary !min-h-[36px] text-xs">
                  <Check className="h-3.5 w-3.5" />
                  {creating ? "Salvando..." : "Criar card"}
                </button>
              </div>
            </div>
          </form>
      </AnimatedModal>
    </div>
  );
}
