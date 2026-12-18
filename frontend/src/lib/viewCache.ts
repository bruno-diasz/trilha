"use client";

/**
 * Lightweight per-user in-memory SWR cache so switching between
 * Catálogo, Anotações, and Revisão renders immediately with zero blank flash or layout jump,
 * while still refreshing fresh data in the background.
 */
const cache = new Map<string, unknown>();

export function getViewCache<T>(userId: string | undefined, key: string): T | undefined {
  if (!userId) return undefined;
  return cache.get(`${userId}:${key}`) as T | undefined;
}

export function setViewCache<T>(userId: string | undefined, key: string, value: T): void {
  if (!userId) return;
  cache.set(`${userId}:${key}`, value);
}

export function clearViewCache(): void {
  cache.clear();
}
