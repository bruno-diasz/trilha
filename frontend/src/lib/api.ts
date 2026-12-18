export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "http://localhost:8000";

const TOKEN_KEY = "trilha_token";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (typeof window === "undefined") return;
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export function mediaUrl(path?: string | null): string | null {
  if (!path) return null;
  if (path.startsWith("http")) return path;
  return `${API_BASE}${path}`;
}

export function lessonStreamUrl(lessonId: string, download = false): string {
  const dl = download ? "?download=true" : "";
  return `${API_BASE}/api/lessons/${lessonId}/stream${dl}`;
}

export function attachmentDownloadUrl(attachmentId: string): string {
  return `${API_BASE}/api/lessons/attachments/${attachmentId}/download`;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(options.body ? { "Content-Type": "application/json" } : {}),
    ...(options.headers as Record<string, string>),
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    credentials: "include",
    headers,
  });

  if (!res.ok) {
    let message = `Erro ${res.status}`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json();
}

// --- Shared Types ---

export interface UserActivity {
  page?: string | null;
  course_id?: string | null;
  course_title?: string | null;
  lesson_id?: string | null;
  lesson_title?: string | null;
  lesson_code?: string | null;
  position_seconds?: number;
  is_playing?: boolean;
}

export interface ImportJobLogEntry {
  ts: string;
  level: "info" | "ok" | "warn" | "error" | string;
  message: string;
}

export interface ImportJobStatus {
  id: string;
  source: "telegram" | "youtube" | string;
  status: "running" | "completed" | "error";
  percent: number;
  stage: string;
  logs: ImportJobLogEntry[];
  result?: {
    course_id: string;
    title: string;
    modules_created: number;
    lessons_added: number;
    attachments_added: number;
    last_synced_message_id: number;
  } | null;
  error?: string | null;
}

export interface User {
  id: string;
  name: string;
  username: string;
  role: "ADMIN" | "MEMBER";
  is_blocked?: boolean;
  must_change_password?: boolean;
  failed_login_attempts?: number;
  created_at: string;
  last_seen_at?: string | null;
  is_online?: boolean;
  current_activity?: UserActivity | null;
  completed_lessons?: number;
  total_lessons?: number;
  progress_percent?: number;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
}

export interface Attachment {
  id: string;
  title: string;
  file_name?: string | null;
  mime_type?: string | null;
  file_size_bytes: number;
  external_url?: string | null;
}

export interface LessonProgress {
  position_seconds: number;
  is_completed: boolean;
  last_watched_at?: string | null;
}

export interface Lesson {
  id: string;
  course_id: string;
  module_id?: string | null;
  telegram_message_id: number;
  youtube_video_id?: string | null;
  lesson_code?: string | null;
  title: string;
  description_caption?: string | null;
  duration_seconds: number;
  file_size_bytes: number;
  mime_type: string;
  file_name?: string | null;
  thumbnail_url?: string | null;
  sort_order: number;
  is_hidden: boolean;
  is_cached_offline: boolean;
  is_browser_playable: boolean;
  attachments: Attachment[];
  progress: LessonProgress;
}

export interface Module {
  id: string;
  course_id: string;
  title: string;
  sort_order: number;
  total_lessons: number;
  completed_lessons: number;
  total_duration_seconds: number;
  lessons: Lesson[];
}

export interface CourseSummary {
  id: string;
  source_type?: "telegram" | "youtube";
  telegram_chat_id: number;
  youtube_playlist_id?: string | null;
  title: string;
  description?: string | null;
  cover_url?: string | null;
  last_synced_at?: string | null;
  is_archived?: boolean;
  is_restricted?: boolean;
  allowed_user_ids?: string[];
  tags: Tag[];
  total_lessons: number;
  completed_lessons: number;
  progress_percent: number;
  total_duration_seconds: number;
  remaining_duration_seconds: number;
  status: "not_started" | "in_progress" | "completed";
  priority?: "high" | "medium" | "low" | null;
  last_lesson_id?: string | null;
  last_lesson_title?: string | null;
  last_watched_at?: string | null;
}

export interface CourseDetail extends CourseSummary {
  modules: Module[];
}

export interface ContinueWatchingItem {
  course_id: string;
  course_title: string;
  cover_url?: string | null;
  lesson_id: string;
  lesson_code?: string | null;
  lesson_title: string;
  position_seconds: number;
  duration_seconds: number;
  progress_percent: number;
  last_watched_at: string;
}

export interface Note {
  id: string;
  lesson_id: string;
  timestamp_seconds: number;
  content: string;
  created_at: string;
  updated_at: string;
}

export interface TelegramStatus {
  configured: boolean;
  connected: boolean;
  api_id_set: boolean;
  phone?: string | null;
  connected_name?: string | null;
  connected_username?: string | null;
}

export interface TelegramDialog {
  chat_id: number;
  title: string;
  chat_type: string;
  username?: string | null;
  already_imported: boolean;
  course_id?: string | null;
}

export interface StorageStats {
  chunk_cache_bytes: number;
  chunk_cache_max_bytes: number;
  offline_bytes: number;
  offline_lessons_count: number;
  thumbs_bytes: number;
}

export interface FlashcardItem {
  id: string;
  course_id: string;
  course_title: string;
  lesson_id?: string | null;
  lesson_title?: string | null;
  lesson_code?: string | null;
  timestamp_seconds?: number | null;
  front: string;
  back: string;
  ease_factor: number;
  interval_days: number;
  repetitions: number;
  due_at: string;
  last_reviewed_at?: string | null;
  created_at: string;
}

export interface FlashcardStats {
  due_count: number;
  total_count: number;
  reviewed_today: number;
  next_due_at?: string | null;
}
