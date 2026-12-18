import asyncio
import zlib
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import parse_qs, urlparse

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Course, Lesson, Module, User
from app.services.import_jobs import ProgressCallback

ALLOWED_YT_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
}


def _extract_playlist_url(raw_url: str) -> tuple[str, Optional[str]]:
    url = raw_url.strip()
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"} or (parsed.hostname or "").lower() not in ALLOWED_YT_HOSTS:
        raise ValueError("Informe uma URL válida de playlist do YouTube.")

    qs = parse_qs(parsed.query)
    list_ids = qs.get("list")
    if list_ids and list_ids[0].strip():
        playlist_id = list_ids[0].strip()
        return f"https://www.youtube.com/playlist?list={playlist_id}", playlist_id

    raise ValueError("A URL não contém um identificador de playlist (?list=...).")


def _synthetic_chat_id(playlist_id: str) -> int:
    # Deterministic unique negative ID outside Telegram's normal range so SQLite NOT NULL stays satisfied
    return -(zlib.crc32(playlist_id.encode("utf-8")) + 10_000_000_000)


def _fetch_playlist_metadata(canonical_url: str) -> dict:
    try:
        import yt_dlp
    except ImportError as exc:
        raise RuntimeError(
            "yt-dlp não está instalado no servidor. Reconstrua o container com 'docker compose up --build'."
        ) from exc

    opts = {
        "extract_flat": "in_playlist",
        "quiet": True,
        "no_warnings": True,
        "ignoreerrors": True,
        "skip_download": True,
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(canonical_url, download=False)

    if not info:
        raise ValueError("Não foi possível ler a playlist. Verifique se ela é pública ou não listada.")

    entries = info.get("entries") or []
    videos = []
    for entry in entries:
        if not entry or not isinstance(entry, dict):
            continue
        vid = entry.get("id")
        title = (entry.get("title") or "").strip()
        if not vid or title in {"[Deleted video]", "[Private video]", ""}:
            continue
        duration = entry.get("duration")
        duration_sec = int(duration) if isinstance(duration, (int, float)) and duration > 0 else 0
        videos.append(
            {
                "video_id": str(vid),
                "title": title[:255],
                "duration_seconds": duration_sec,
                "thumbnail_url": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg",
            }
        )

    if not videos:
        raise ValueError("Nenhum vídeo disponível encontrado nesta playlist.")

    playlist_title = (info.get("title") or "Playlist do YouTube").strip()[:255]
    playlist_desc = (info.get("description") or "").strip() or None
    playlist_id = str(info.get("id") or "")

    return {
        "playlist_id": playlist_id,
        "title": playlist_title,
        "description": playlist_desc,
        "videos": videos,
    }


async def import_or_sync_youtube_playlist(
    db: AsyncSession,
    playlist_url: str,
    custom_title: Optional[str] = None,
    description: Optional[str] = None,
    is_restricted: bool = True,
    allowed_user_ids: Optional[list[str]] = None,
    target_course_id: Optional[str] = None,
    module_title: Optional[str] = None,
    progress_cb: Optional[ProgressCallback] = None,
) -> dict:
    def report(pct: int, stage: str, msg: Optional[str] = None, level: str = "info") -> None:
        if progress_cb:
            progress_cb(pct, stage, msg, level)

    report(10, "Validando URL da playlist...", f"Validando endereço: {playlist_url.strip()}")
    canonical_url, parsed_playlist_id = _extract_playlist_url(playlist_url)
    report(25, "Consultando YouTube...", "Buscando vídeos e metadados da playlist (yt-dlp)...")
    meta = await asyncio.to_thread(_fetch_playlist_metadata, canonical_url)

    playlist_id = parsed_playlist_id or meta["playlist_id"]
    if not playlist_id:
        raise ValueError("Não foi possível identificar o ID da playlist.")

    videos = meta["videos"]
    report(
        65,
        f"Playlist lida ({len(videos)} vídeos)",
        f"Encontrados {len(videos)} vídeo(s) disponíveis em \"{meta['title']}\".",
    )
    modules_created = 0

    if target_course_id:
        course = (
            await db.execute(select(Course).where(Course.id == target_course_id))
        ).scalar_one_or_none()
        if course is None:
            raise ValueError("Curso de destino não encontrado.")

        existing_lessons = (
            await db.execute(select(Lesson).where(Lesson.course_id == course.id))
        ).scalars().all()
        existing_video_ids = {l.youtube_video_id for l in existing_lessons if l.youtube_video_id}
        next_sort_order = max((l.sort_order for l in existing_lessons), default=-1) + 1
        # Use negative message_id when mixing into another course so it never collides with Telegram msg IDs
        min_msg_id = min((l.telegram_message_id for l in existing_lessons), default=0)
        next_msg_id = min(0, min_msg_id) - 1
        msg_id_step = -1

        linked_mod = (
            await db.execute(
                select(Module).where(
                    Module.course_id == course.id,
                    Module.youtube_playlist_id == playlist_id,
                )
            )
        ).scalar_one_or_none()
        if linked_mod is not None:
            target_module_id = linked_mod.id
        else:
            existing_mods = (
                await db.execute(select(Module).where(Module.course_id == course.id))
            ).scalars().all()
            new_mod = Module(
                course_id=course.id,
                title=(module_title or custom_title or meta["title"]).strip()[:255],
                sort_order=len(existing_mods),
                youtube_playlist_id=playlist_id,
            )
            db.add(new_mod)
            await db.flush()
            modules_created = 1
            target_module_id = new_mod.id
    else:
        course = (
            await db.execute(select(Course).where(Course.youtube_playlist_id == playlist_id))
        ).scalar_one_or_none()
        msg_id_step = 1

        if course is None:
            allowed_users: list[User] = []
            if is_restricted and allowed_user_ids:
                users_res = await db.execute(select(User).where(User.id.in_(allowed_user_ids)))
                allowed_users = list(users_res.scalars().all())
            first_thumb = videos[0]["thumbnail_url"]
            course = Course(
                source_type="youtube",
                telegram_chat_id=_synthetic_chat_id(playlist_id),
                youtube_playlist_id=playlist_id,
                title=(custom_title or meta["title"]).strip()[:255],
                description=description if description is not None else meta["description"],
                cover_path=first_thumb,
                is_restricted=is_restricted,
                allowed_users=allowed_users,
                last_synced_message_id=0,
            )
            db.add(course)
            await db.flush()

            default_module = Module(
                course_id=course.id,
                title="Aulas da Playlist",
                sort_order=0,
            )
            db.add(default_module)
            await db.flush()
            modules_created = 1
            target_module_id = default_module.id
            existing_video_ids = set()
            next_sort_order = 0
            next_msg_id = 1
        else:
            existing_lessons = (
                await db.execute(select(Lesson).where(Lesson.course_id == course.id))
            ).scalars().all()
            existing_video_ids = {l.youtube_video_id for l in existing_lessons if l.youtube_video_id}
            next_sort_order = max((l.sort_order for l in existing_lessons), default=-1) + 1
            next_msg_id = max((l.telegram_message_id for l in existing_lessons), default=0) + 1

            existing_mods = (
                await db.execute(
                    select(Module).where(Module.course_id == course.id).order_by(Module.sort_order.desc())
                )
            ).scalars().all()
            if existing_mods:
                target_module_id = existing_mods[0].id
            else:
                default_module = Module(course_id=course.id, title="Aulas da Playlist", sort_order=0)
                db.add(default_module)
                await db.flush()
                modules_created = 1
                target_module_id = default_module.id

    report(82, "Salvando aulas...", f"Gravando aulas da playlist no banco de dados...")
    lessons_added = 0
    for idx, v in enumerate(videos, start=1):
        if v["video_id"] in existing_video_ids:
            continue
        lesson = Lesson(
            course_id=course.id,
            module_id=target_module_id,
            telegram_message_id=next_msg_id,
            youtube_video_id=v["video_id"],
            lesson_code=f"{next_sort_order + 1:02d}",
            title=v["title"],
            duration_seconds=v["duration_seconds"],
            file_size_bytes=0,
            mime_type="video/youtube",
            thumbnail_path=v["thumbnail_url"],
            sort_order=next_sort_order,
        )
        db.add(lesson)
        existing_video_ids.add(v["video_id"])
        next_sort_order += 1
        next_msg_id += msg_id_step
        lessons_added += 1
        if idx % 20 == 0:
            pct = 82 + int((idx / max(1, len(videos))) * 12)
            report(pct, f"Salvando aulas ({idx}/{len(videos)})...")

    if not target_course_id:
        course.last_synced_message_id = max(course.last_synced_message_id, next_msg_id - 1)
    course.last_synced_at = datetime.now(timezone.utc)
    report(
        96,
        "Finalizando importação...",
        f"Commitando {lessons_added} aula(s) e {modules_created} módulo(s)...",
    )
    await db.commit()

    return {
        "course_id": course.id,
        "title": course.title,
        "modules_created": modules_created,
        "lessons_added": lessons_added,
        "attachments_added": 0,
        "last_synced_message_id": course.last_synced_message_id,
    }
