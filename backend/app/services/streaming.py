import asyncio
import os
from pathlib import Path
from typing import AsyncIterator, Optional

import aiofiles
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import AsyncSessionLocal
from app.models import Course, Lesson
from app.services.telegram_client import telegram_manager

CHUNK_BLOCK_SIZE = 1024 * 1024  # 1 MB aligned cache blocks
TELEGRAM_REQUEST_SIZE = 512 * 1024  # 512 KB (valid MTProto chunk size)

# In-memory tracker for background offline downloads: lesson_id -> status dict
offline_jobs: dict[str, dict] = {}
_block_locks: dict[str, asyncio.Lock] = {}


def _get_block_lock(key: str) -> asyncio.Lock:
    lock = _block_locks.get(key)
    if lock is None:
        lock = asyncio.Lock()
        _block_locks[key] = lock
        if len(_block_locks) > 512:
            # Clean up unlocked entries
            unlocked = [k for k, v in _block_locks.items() if not v.locked()]
            for k in unlocked[:256]:
                _block_locks.pop(k, None)
    return lock


def parse_range_header(range_header: Optional[str], file_size: int) -> tuple[int, int]:
    if file_size <= 0:
        return 0, 0
    if not range_header or not range_header.startswith("bytes="):
        return 0, file_size - 1

    range_spec = range_header.replace("bytes=", "", 1).split(",")[0].strip()
    start_str, _, end_str = range_spec.partition("-")

    if start_str == "":
        # Suffix range: bytes=-500
        suffix = int(end_str)
        start = max(0, file_size - suffix)
        end = file_size - 1
    else:
        start = int(start_str)
        end = int(end_str) if end_str else file_size - 1

    start = max(0, min(start, file_size - 1))
    end = max(start, min(end, file_size - 1))
    return start, end


def evict_chunk_cache_if_needed() -> None:
    max_bytes = int(settings.chunk_cache_max_gb * (1024**3))
    cache_dir = settings.chunks_cache_path
    files = []
    total = 0
    for entry in cache_dir.iterdir():
        if entry.is_file() and entry.suffix == ".bin":
            st = entry.stat()
            total += st.st_size
            files.append((st.st_mtime, st.st_size, entry))

    if total <= max_bytes:
        return

    # Evict least-recently-used (oldest mtime) until under 85% of budget
    target = int(max_bytes * 0.85)
    files.sort(key=lambda x: x[0])
    for _, size, path in files:
        if total <= target:
            break
        try:
            path.unlink(missing_ok=True)
            total -= size
        except OSError:
            pass


async def stream_local_file(path: Path, start: int, end: int) -> AsyncIterator[bytes]:
    remaining = end - start + 1
    async with aiofiles.open(path, "rb") as f:
        await f.seek(start)
        while remaining > 0:
            to_read = min(256 * 1024, remaining)
            data = await f.read(to_read)
            if not data:
                break
            remaining -= len(data)
            yield data


async def _fetch_or_load_block(
    lesson_id: str,
    telegram_message_id: int,
    chat_id: int,
    block_index: int,
    file_size: int,
) -> bytes:
    cache_file = settings.chunks_cache_path / f"{lesson_id}_{block_index}.bin"
    lock_key = f"{lesson_id}:{block_index}"

    async with _get_block_lock(lock_key):
        if cache_file.exists():
            try:
                os.utime(cache_file, None)
            except OSError:
                pass
            async with aiofiles.open(cache_file, "rb") as f:
                return await f.read()

        block_offset = block_index * CHUNK_BLOCK_SIZE
        expected_len = min(CHUNK_BLOCK_SIZE, file_size - block_offset)
        if expected_len <= 0:
            return b""

        async with AsyncSessionLocal() as db:
            msg = await telegram_manager.get_message_cached(db, chat_id, telegram_message_id)
            client = await telegram_manager.get_client(db)

        buf = bytearray()
        async with telegram_manager.stream_semaphore:
            async for chunk in client.iter_download(
                msg.media,
                offset=block_offset,
                request_size=TELEGRAM_REQUEST_SIZE,
                limit=expected_len,
            ):
                buf.extend(chunk)
                if len(buf) >= expected_len:
                    break

        data = bytes(buf[:expected_len])
        tmp_file = cache_file.with_suffix(".tmp")
        async with aiofiles.open(tmp_file, "wb") as f:
            await f.write(data)
        tmp_file.replace(cache_file)
        evict_chunk_cache_if_needed()
        return data


async def stream_telegram_lesson(
    lesson_id: str,
    telegram_message_id: int,
    chat_id: int,
    start: int,
    end: int,
    file_size: int,
) -> AsyncIterator[bytes]:
    current = start
    while current <= end:
        block_index = current // CHUNK_BLOCK_SIZE
        block_start = block_index * CHUNK_BLOCK_SIZE
        block_data = await _fetch_or_load_block(
            lesson_id, telegram_message_id, chat_id, block_index, file_size
        )
        if not block_data:
            break

        slice_start = current - block_start
        slice_end = min(len(block_data), end - block_start + 1)
        if slice_start >= len(block_data):
            break

        chunk = block_data[slice_start:slice_end]
        yield chunk
        current += len(chunk)


async def _run_offline_download(lesson_id: str) -> None:
    offline_jobs[lesson_id] = {
        "lesson_id": lesson_id,
        "status": "downloading",
        "downloaded_bytes": 0,
        "total_bytes": 0,
        "percent": 0.0,
        "error": None,
    }
    try:
        async with AsyncSessionLocal() as db:
            lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
            if not lesson:
                offline_jobs[lesson_id]["status"] = "error"
                offline_jobs[lesson_id]["error"] = "Aula não encontrada"
                return

            course = (await db.execute(select(Course).where(Course.id == lesson.course_id))).scalar_one()
            msg = await telegram_manager.get_message_cached(db, course.telegram_chat_id, lesson.telegram_message_id)
            client = await telegram_manager.get_client(db)

            ext = Path(lesson.file_name).suffix if lesson.file_name else ".mp4"
            dest = settings.offline_path / f"{lesson.id}{ext}"
            tmp = dest.with_suffix(dest.suffix + ".part")

            total = lesson.file_size_bytes or 0
            offline_jobs[lesson_id]["total_bytes"] = total
            downloaded = 0

            async with telegram_manager.stream_semaphore:
                async with aiofiles.open(tmp, "wb") as f:
                    async for chunk in client.iter_download(msg.media, request_size=TELEGRAM_REQUEST_SIZE):
                        await f.write(chunk)
                        downloaded += len(chunk)
                        offline_jobs[lesson_id]["downloaded_bytes"] = downloaded
                        if total > 0:
                            offline_jobs[lesson_id]["percent"] = round(min(100.0, (downloaded / total) * 100), 1)

            tmp.replace(dest)
            lesson.is_cached_offline = True
            lesson.local_file_path = dest.name
            if downloaded > 0 and lesson.file_size_bytes == 0:
                lesson.file_size_bytes = downloaded
            await db.commit()

            offline_jobs[lesson_id]["status"] = "completed"
            offline_jobs[lesson_id]["percent"] = 100.0
    except Exception as exc:
        offline_jobs[lesson_id]["status"] = "error"
        offline_jobs[lesson_id]["error"] = str(exc)


def enqueue_offline_download(lesson_id: str) -> dict:
    existing = offline_jobs.get(lesson_id)
    if existing and existing.get("status") == "downloading":
        return existing
    asyncio.create_task(_run_offline_download(lesson_id))
    return offline_jobs.get(
        lesson_id,
        {"lesson_id": lesson_id, "status": "downloading", "percent": 0.0},
    )


def dir_size_bytes(path: Path) -> int:
    total = 0
    if not path.exists():
        return 0
    for entry in path.iterdir():
        if entry.is_file():
            total += entry.stat().st_size
    return total


def clear_chunk_cache() -> int:
    freed = 0
    for entry in settings.chunks_cache_path.iterdir():
        if entry.is_file():
            freed += entry.stat().st_size
            entry.unlink(missing_ok=True)
    return freed
