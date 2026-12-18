"use client";

import { apiFetch } from "@/lib/api";

export interface WatchingPayload {
  course_id: string;
  course_title?: string;
  lesson_id: string;
  lesson_title: string;
  lesson_code?: string | null;
  is_playing: boolean;
}

let currentWatching: WatchingPayload | null = null;
let currentPage: string = "/";

export function setPresencePage(page: string) {
  currentPage = page;
}

export function setWatchingActivity(activity: WatchingPayload | null, pushNow = true) {
  currentWatching = activity;
  if (pushNow) {
    void sendPresenceHeartbeat();
  }
}

export async function sendPresenceHeartbeat(): Promise<void> {
  try {
    await apiFetch("/api/auth/presence", {
      method: "POST",
      body: JSON.stringify({
        page: currentPage,
        ...(currentWatching
          ? {
              course_id: currentWatching.course_id,
              course_title: currentWatching.course_title,
              lesson_id: currentWatching.lesson_id,
              lesson_title: currentWatching.lesson_title,
              lesson_code: currentWatching.lesson_code ?? null,
              is_playing: currentWatching.is_playing,
            }
          : {}),
      }),
    });
  } catch {
    // Ignore transient network errors for background presence heartbeats
  }
}

export async function clearPresenceStatus(): Promise<void> {
  currentWatching = null;
  try {
    await apiFetch("/api/auth/presence", { method: "DELETE" });
  } catch {
    // Ignore errors during logout
  }
}
