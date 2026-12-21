from datetime import datetime
from typing import Optional

from pydantic import BaseModel, Field


# --- Auth & Users ---

class SetupStatusResponse(BaseModel):
    needs_setup: bool
    user_count: int


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    username: str = Field(min_length=2, max_length=64, pattern=r"^[a-zA-Z0-9._-]+$")
    password: str = Field(min_length=6, max_length=128)
    role: str = Field(default="MEMBER", pattern="^(ADMIN|MEMBER)$")


class UserUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    username: Optional[str] = Field(default=None, min_length=2, max_length=64, pattern=r"^[a-zA-Z0-9._-]+$")
    role: Optional[str] = Field(default=None, pattern="^(ADMIN|MEMBER)$")
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    is_blocked: Optional[bool] = None


class LoginRequest(BaseModel):
    username: str = Field(min_length=1, max_length=255)
    password: str


class ChangePasswordRequest(BaseModel):
    current_password: Optional[str] = None
    new_password: str = Field(min_length=6, max_length=128)


class UserActivityOut(BaseModel):
    page: Optional[str] = None
    course_id: Optional[str] = None
    course_title: Optional[str] = None
    lesson_id: Optional[str] = None
    lesson_title: Optional[str] = None
    lesson_code: Optional[str] = None
    position_seconds: int = 0
    is_playing: bool = False


class PresenceHeartbeatRequest(BaseModel):
    page: Optional[str] = Field(default=None, max_length=255)
    course_id: Optional[str] = Field(default=None, max_length=64)
    course_title: Optional[str] = Field(default=None, max_length=255)
    lesson_id: Optional[str] = Field(default=None, max_length=64)
    lesson_title: Optional[str] = Field(default=None, max_length=255)
    lesson_code: Optional[str] = Field(default=None, max_length=32)
    position_seconds: int = Field(default=0, ge=0)
    is_playing: bool = False


class UserOut(BaseModel):
    id: str
    name: str
    username: str
    role: str
    is_blocked: bool = False
    must_change_password: bool = False
    failed_login_attempts: int = 0
    created_at: datetime
    last_seen_at: Optional[datetime] = None
    is_online: bool = False
    current_activity: Optional[UserActivityOut] = None
    completed_lessons: int = 0
    total_lessons: int = 0
    progress_percent: float = 0.0

    model_config = {"from_attributes": True}


class UserCourseProgressOut(BaseModel):
    course_id: str
    title: str
    status: str  # completed | in_progress | not_started
    completed_lessons: int
    total_lessons: int
    progress_percent: float
    last_watched_at: Optional[datetime] = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Telegram ---

class TelegramStatusResponse(BaseModel):
    configured: bool
    connected: bool
    api_id_set: bool
    phone: Optional[str] = None
    connected_name: Optional[str] = None
    connected_username: Optional[str] = None


class TelegramConfigRequest(BaseModel):
    api_id: int
    api_hash: str = Field(min_length=10, max_length=128)


class TelegramSendCodeRequest(BaseModel):
    phone: str = Field(min_length=8, max_length=40)


class TelegramVerifyCodeRequest(BaseModel):
    phone: str
    code: str
    password: Optional[str] = None


class TelegramDialogOut(BaseModel):
    chat_id: int
    title: str
    chat_type: str
    username: Optional[str] = None
    already_imported: bool = False
    course_id: Optional[str] = None


class ImportCourseRequest(BaseModel):
    chat_id: int
    custom_title: Optional[str] = None
    description: Optional[str] = None
    is_restricted: bool = True
    allowed_user_ids: list[str] = []
    target_course_id: Optional[str] = None
    module_title: Optional[str] = None


class YouTubeImportRequest(BaseModel):
    playlist_url: str = Field(min_length=8, max_length=2000)
    custom_title: Optional[str] = None
    description: Optional[str] = None
    is_restricted: bool = True
    allowed_user_ids: list[str] = []
    target_course_id: Optional[str] = None
    module_title: Optional[str] = None


class ImportResultResponse(BaseModel):
    course_id: str
    title: str
    modules_created: int
    lessons_added: int
    attachments_added: int
    last_synced_message_id: int


class ImportJobLogEntry(BaseModel):
    ts: str
    level: str
    message: str


class ImportJobStartResponse(BaseModel):
    job_id: str


class ImportJobStatusOut(BaseModel):
    id: str
    source: str
    status: str  # running | completed | error
    percent: int
    stage: str
    logs: list[ImportJobLogEntry] = []
    result: Optional[ImportResultResponse] = None
    error: Optional[str] = None


# --- Tags ---

class TagCreate(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    color: str = Field(default="#6366f1", max_length=20)


class TagOut(BaseModel):
    id: str
    name: str
    color: str

    model_config = {"from_attributes": True}


# --- Courses, Modules, Lessons ---

class AttachmentOut(BaseModel):
    id: str
    title: str
    file_name: Optional[str] = None
    mime_type: Optional[str] = None
    file_size_bytes: int = 0
    external_url: Optional[str] = None

    model_config = {"from_attributes": True}


class ProgressOut(BaseModel):
    position_seconds: int = 0
    is_completed: bool = False
    last_watched_at: Optional[datetime] = None


class LessonOut(BaseModel):
    id: str
    course_id: str
    module_id: Optional[str] = None
    telegram_message_id: int
    youtube_video_id: Optional[str] = None
    lesson_code: Optional[str] = None
    title: str
    description_caption: Optional[str] = None
    duration_seconds: int
    file_size_bytes: int
    mime_type: str
    file_name: Optional[str] = None
    thumbnail_url: Optional[str] = None
    sort_order: int
    is_hidden: bool
    is_cached_offline: bool
    is_browser_playable: bool
    attachments: list[AttachmentOut] = []
    progress: ProgressOut = ProgressOut()


class ModuleOut(BaseModel):
    id: str
    course_id: str
    title: str
    sort_order: int
    total_lessons: int = 0
    completed_lessons: int = 0
    total_duration_seconds: int = 0
    lessons: list[LessonOut] = []


class CourseSummaryOut(BaseModel):
    id: str
    source_type: str = "telegram"
    telegram_chat_id: int
    youtube_playlist_id: Optional[str] = None
    title: str
    description: Optional[str] = None
    cover_url: Optional[str] = None
    last_synced_at: Optional[datetime] = None
    is_archived: bool = False
    is_restricted: bool = False
    allowed_user_ids: list[str] = []
    tags: list[TagOut] = []
    total_lessons: int = 0
    completed_lessons: int = 0
    progress_percent: float = 0.0
    total_duration_seconds: int = 0
    remaining_duration_seconds: int = 0
    status: str = "not_started"  # not_started | in_progress | completed
    priority: Optional[str] = None  # high | medium | low
    last_lesson_id: Optional[str] = None
    last_lesson_title: Optional[str] = None
    last_watched_at: Optional[datetime] = None


class CourseDetailOut(CourseSummaryOut):
    modules: list[ModuleOut] = []


class CourseUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    description: Optional[str] = None
    tag_ids: Optional[list[str]] = None
    is_archived: Optional[bool] = None
    is_restricted: Optional[bool] = None
    allowed_user_ids: Optional[list[str]] = None


class CoursePriorityRequest(BaseModel):
    priority: Optional[str] = Field(default=None, pattern="^(high|medium|low)$")


class CourseCoverUrlRequest(BaseModel):
    url: str = Field(min_length=8, max_length=2000)


class ModuleCreateRequest(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    sort_order: Optional[int] = None


class ModuleUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    sort_order: Optional[int] = None


class LessonUpdateRequest(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    lesson_code: Optional[str] = Field(default=None, max_length=40)
    module_id: Optional[str] = None
    sort_order: Optional[int] = None
    is_hidden: Optional[bool] = None
    description_caption: Optional[str] = None


class BulkRenameLessonsRequest(BaseModel):
    module_id: Optional[str] = None
    mode: str = Field(pattern="^(replace|add_prefix|add_suffix)$")
    find: str = Field(default="", max_length=255)
    replace: str = Field(default="", max_length=255)
    match_position: str = Field(default="anywhere", pattern="^(anywhere|prefix|suffix)$")
    case_sensitive: bool = False
    text: str = Field(default="", max_length=255)


class BulkRenameLessonsResponse(BaseModel):
    updated_count: int
    skipped_empty_count: int = 0


class ProgressUpdateRequest(BaseModel):
    position_seconds: int = Field(ge=0)
    is_completed: Optional[bool] = None


class NoteCreateRequest(BaseModel):
    timestamp_seconds: int = Field(ge=0, default=0)
    content: str = Field(min_length=1, max_length=5000)


class NoteUpdateRequest(BaseModel):
    content: str = Field(min_length=1, max_length=5000)
    timestamp_seconds: Optional[int] = Field(default=None, ge=0)


class NoteOut(BaseModel):
    id: str
    lesson_id: str
    timestamp_seconds: int
    content: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class ContinueWatchingItem(BaseModel):
    course_id: str
    course_title: str
    cover_url: Optional[str] = None
    lesson_id: str
    lesson_code: Optional[str] = None
    lesson_title: str
    position_seconds: int
    duration_seconds: int
    progress_percent: float
    last_watched_at: datetime


class SearchResultOut(BaseModel):
    courses: list[CourseSummaryOut]
    lessons: list[dict]


class StorageStatsOut(BaseModel):
    chunk_cache_bytes: int
    chunk_cache_max_bytes: int
    offline_bytes: int
    offline_lessons_count: int
    thumbs_bytes: int


class AppSettingsOut(BaseModel):
    downloads_enabled: bool

    model_config = {"from_attributes": True}


class AppSettingsUpdateRequest(BaseModel):
    downloads_enabled: Optional[bool] = None


# --- Flashcards (Spaced Repetition SM-2) ---

class FlashcardCreateRequest(BaseModel):
    course_id: str
    lesson_id: Optional[str] = None
    timestamp_seconds: Optional[int] = Field(default=None, ge=0)
    front: str = Field(min_length=1, max_length=4000)
    back: str = Field(min_length=1, max_length=4000)


class FlashcardUpdateRequest(BaseModel):
    front: Optional[str] = Field(default=None, min_length=1, max_length=4000)
    back: Optional[str] = Field(default=None, min_length=1, max_length=4000)


class FlashcardReviewRequest(BaseModel):
    quality: int = Field(ge=1, le=4)  # 1=Again, 2=Hard, 3=Good, 4=Easy


class FlashcardUndoRequest(BaseModel):
    ease_factor: float = Field(ge=1.3, le=3.5)
    interval_days: int = Field(ge=0)
    repetitions: int = Field(ge=0)
    due_at: datetime
    last_reviewed_at: Optional[datetime] = None


class FlashcardOut(BaseModel):
    id: str
    course_id: str
    course_title: str
    lesson_id: Optional[str] = None
    lesson_title: Optional[str] = None
    lesson_code: Optional[str] = None
    timestamp_seconds: Optional[int] = None
    front: str
    back: str
    ease_factor: float
    interval_days: int
    repetitions: int
    due_at: datetime
    last_reviewed_at: Optional[datetime] = None
    created_at: datetime


class FlashcardStatsOut(BaseModel):
    due_count: int
    total_count: int
    reviewed_today: int
    next_due_at: Optional[datetime] = None
