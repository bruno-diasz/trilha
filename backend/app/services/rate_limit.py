from __future__ import annotations

import math
import time
from collections import deque
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from fastapi import Request


def get_client_ip(request: Request) -> str:
    """Resolve client IP safely behind reverse proxies (e.g. Coolify / Traefik)."""
    x_real_ip = (request.headers.get("x-real-ip") or "").strip()
    if x_real_ip:
        return x_real_ip

    xff = (request.headers.get("x-forwarded-for") or "").strip()
    if xff:
        # Take the rightmost entry appended by the trusted reverse proxy
        candidate = xff.split(",")[-1].strip()
        if candidate:
            return candidate

    if request.client and request.client.host:
        return request.client.host
    return "unknown"


class SlidingWindowRateLimiter:
    """Lightweight in-memory sliding-window rate limiter with bounded memory."""

    def __init__(self, max_requests: int, window_seconds: int, max_keys: int = 10_000):
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._buckets: dict[str, deque[float]] = {}

    def _prune_bucket(self, key: str, now: float) -> deque[float]:
        bucket = self._buckets.get(key)
        if bucket is None:
            return deque()
        cutoff = now - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()
        if not bucket:
            self._buckets.pop(key, None)
        return bucket

    def _evict_if_full(self, now: float) -> None:
        if len(self._buckets) < self.max_keys:
            return
        cutoff = now - self.window_seconds
        stale = [k for k, q in self._buckets.items() if not q or q[-1] <= cutoff]
        for k in stale:
            self._buckets.pop(k, None)
        if len(self._buckets) >= self.max_keys:
            # Drop oldest keys if still at capacity
            overflow = len(self._buckets) - self.max_keys + 1
            for k in list(self._buckets.keys())[:overflow]:
                self._buckets.pop(k, None)

    def check(self, key: str) -> int:
        """Return 0 if allowed, or Retry-After seconds (>= 1) if currently rate-limited."""
        now = time.monotonic()
        bucket = self._prune_bucket(key, now)
        if len(bucket) >= self.max_requests:
            retry_after = math.ceil(self.window_seconds - (now - bucket[0]))
            return max(1, retry_after)
        return 0

    def record(self, key: str) -> int:
        """Record a hit and return 0 if within limit, or Retry-After seconds if exceeded."""
        now = time.monotonic()
        bucket = self._prune_bucket(key, now)
        if len(bucket) >= self.max_requests:
            retry_after = math.ceil(self.window_seconds - (now - bucket[0]))
            return max(1, retry_after)
        if key not in self._buckets:
            self._evict_if_full(now)
            self._buckets[key] = bucket
        bucket.append(now)
        return 0

    def reset(self, key: str) -> None:
        self._buckets.pop(key, None)


# 20 total login attempts/min per IP (protects bcrypt CPU)
login_request_limiter = SlidingWindowRateLimiter(max_requests=20, window_seconds=60)
# 10 failed login attempts / 5 min per IP (protects single-admin brute force)
login_fail_limiter = SlidingWindowRateLimiter(max_requests=10, window_seconds=300)
# 10 initial setup requests/min per IP
setup_request_limiter = SlidingWindowRateLimiter(max_requests=10, window_seconds=60)
