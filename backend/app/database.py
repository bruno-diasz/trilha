import asyncio
from pathlib import Path
from typing import AsyncGenerator

from sqlalchemy import inspect, text
from sqlalchemy.engine import URL
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.config import settings


def _resolve_database_url() -> str | URL:
    if settings.postgres_host:
        return URL.create(
            drivername="postgresql+asyncpg",
            username=settings.postgres_user,
            password=settings.postgres_password,
            host=settings.postgres_host,
            port=settings.postgres_port,
            database=settings.postgres_db,
        )
    return settings.database_url


def _ensure_sqlite_dir(url: str) -> None:
    if url.startswith("sqlite"):
        # Extract file path after sqlite+aiosqlite:///
        raw = url.split(":///", 1)[-1]
        if raw and raw != ":memory:":
            Path(raw).parent.mkdir(parents=True, exist_ok=True)


_db_url = _resolve_database_url()
_is_sqlite = isinstance(_db_url, str) and _db_url.startswith("sqlite")
if _is_sqlite:
    _ensure_sqlite_dir(_db_url)

connect_args = {"check_same_thread": False} if _is_sqlite else {}

engine = create_async_engine(
    _db_url,
    echo=False,
    future=True,
    connect_args=connect_args,
)

AsyncSessionLocal = async_sessionmaker(
    bind=engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
)


class Base(DeclarativeBase):
    pass


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    session = AsyncSessionLocal()
    try:
        yield session
    finally:
        await asyncio.shield(session.close())


def _run_migrations(sync_conn) -> None:
    inspector = inspect(sync_conn)
    if inspector.has_table("users"):
        cols = {c["name"] for c in inspector.get_columns("users")}
        if "email" in cols and "username" not in cols:
            sync_conn.execute(text("ALTER TABLE users RENAME COLUMN email TO username"))
        if "last_seen_at" not in cols:
            sync_conn.execute(text("ALTER TABLE users ADD COLUMN last_seen_at TIMESTAMP"))
        if "is_blocked" not in cols:
            sync_conn.execute(text("ALTER TABLE users ADD COLUMN is_blocked BOOLEAN NOT NULL DEFAULT FALSE"))
        if "must_change_password" not in cols:
            sync_conn.execute(text("ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT FALSE"))
        if "failed_login_attempts" not in cols:
            sync_conn.execute(text("ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0"))
    if inspector.has_table("courses"):
        cols = {c["name"] for c in inspector.get_columns("courses")}
        if "source_type" not in cols:
            sync_conn.execute(text("ALTER TABLE courses ADD COLUMN source_type VARCHAR(20) NOT NULL DEFAULT 'telegram'"))
        if "youtube_playlist_id" not in cols:
            sync_conn.execute(text("ALTER TABLE courses ADD COLUMN youtube_playlist_id VARCHAR(128)"))
        if "is_restricted" not in cols:
            sync_conn.execute(text("ALTER TABLE courses ADD COLUMN is_restricted BOOLEAN NOT NULL DEFAULT FALSE"))
    if inspector.has_table("modules"):
        cols = {c["name"] for c in inspector.get_columns("modules")}
        if "telegram_chat_id" not in cols:
            sync_conn.execute(text("ALTER TABLE modules ADD COLUMN telegram_chat_id BIGINT"))
        if "last_synced_message_id" not in cols:
            sync_conn.execute(text("ALTER TABLE modules ADD COLUMN last_synced_message_id BIGINT NOT NULL DEFAULT 0"))
        if "youtube_playlist_id" not in cols:
            sync_conn.execute(text("ALTER TABLE modules ADD COLUMN youtube_playlist_id VARCHAR(128)"))
    if inspector.has_table("lessons"):
        cols = {c["name"] for c in inspector.get_columns("lessons")}
        if "youtube_video_id" not in cols:
            sync_conn.execute(text("ALTER TABLE lessons ADD COLUMN youtube_video_id VARCHAR(32)"))
        if "source_chat_id" not in cols:
            sync_conn.execute(text("ALTER TABLE lessons ADD COLUMN source_chat_id BIGINT"))
        if "source_message_id" not in cols:
            sync_conn.execute(text("ALTER TABLE lessons ADD COLUMN source_message_id BIGINT"))


async def init_db() -> None:
    from app import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(_run_migrations)
        await conn.run_sync(Base.metadata.create_all)
