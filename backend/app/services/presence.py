from dataclasses import dataclass
import time
from typing import Optional

ONLINE_TTL_SECONDS = 45.0


@dataclass
class UserPresence:
    user_id: str
    last_heartbeat: float
    page: Optional[str] = None
    course_id: Optional[str] = None
    course_title: Optional[str] = None
    lesson_id: Optional[str] = None
    lesson_title: Optional[str] = None
    lesson_code: Optional[str] = None
    position_seconds: int = 0
    is_playing: bool = False


class PresenceManager:
    """In-memory live presence & 'now watching' tracker (exposed to admins only)."""

    def __init__(self) -> None:
        self._entries: dict[str, UserPresence] = {}
        self._last_db_touch: dict[str, float] = {}

    def heartbeat(
        self,
        user_id: str,
        *,
        page: Optional[str] = None,
        course_id: Optional[str] = None,
        course_title: Optional[str] = None,
        lesson_id: Optional[str] = None,
        lesson_title: Optional[str] = None,
        lesson_code: Optional[str] = None,
        position_seconds: int = 0,
        is_playing: bool = False,
    ) -> bool:
        """Record a user heartbeat. Returns True if DB last_seen_at should be refreshed."""
        now = time.time()
        self._entries[user_id] = UserPresence(
            user_id=user_id,
            last_heartbeat=now,
            page=page,
            course_id=course_id,
            course_title=course_title,
            lesson_id=lesson_id,
            lesson_title=lesson_title,
            lesson_code=lesson_code,
            position_seconds=max(0, int(position_seconds or 0)),
            is_playing=bool(is_playing),
        )
        last_touch = self._last_db_touch.get(user_id, 0.0)
        if now - last_touch >= 180.0:
            self._last_db_touch[user_id] = now
            return True
        return False

    def clear(self, user_id: str) -> None:
        self._entries.pop(user_id, None)

    def get_active(self, user_id: str) -> Optional[UserPresence]:
        entry = self._entries.get(user_id)
        if not entry:
            return None
        if time.time() - entry.last_heartbeat > ONLINE_TTL_SECONDS:
            self._entries.pop(user_id, None)
            return None
        return entry


presence_manager = PresenceManager()
