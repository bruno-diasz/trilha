from datetime import datetime, timezone
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user, require_admin, user_can_access_course
from app.config import settings
from app.database import get_db
from app.models import AppSettings, Course, Lesson, LessonAttachment, LessonNote, LessonProgress, Module, User
from app.schemas import (
    LessonUpdateRequest,
    NoteCreateRequest,
    NoteOut,
    NoteUpdateRequest,
    ProgressOut,
    ProgressUpdateRequest,
)
from app.services.streaming import (
    enqueue_offline_download,
    offline_jobs,
    parse_range_header,
    stream_local_file,
    stream_telegram_lesson,
)
from app.services.telegram_client import telegram_manager

router = APIRouter(prefix="/api/lessons", tags=["lessons"])


async def _assert_downloads_enabled(db: AsyncSession) -> None:
    cfg = (await db.execute(select(AppSettings).where(AppSettings.id == 1))).scalar_one_or_none()
    if cfg is not None and not cfg.downloads_enabled:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Downloads estão desativados pelo administrador.",
        )


def _is_valid_image_bytes(data: bytes) -> bool:
    if len(data) < 12:
        return False
    # JPEG, PNG, WebP magic bytes
    if data.startswith(b"\xff\xd8\xff"):
        return True
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return True
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return True
    return False


async def _load_course_or_404(db: AsyncSession, course_id: str, user: User) -> Course:
    course = (
        await db.execute(
            select(Course)
            .options(selectinload(Course.allowed_users))
            .where(Course.id == course_id)
        )
    ).scalar_one_or_none()
    if not course or not user_can_access_course(course, user):
        raise HTTPException(status_code=404, detail="Curso não encontrado")
    return course


@router.post("/{lesson_id}/thumbnail")
async def upload_lesson_thumbnail(
    lesson_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    await _load_course_or_404(db, lesson.course_id, current_user)
    if lesson.thumbnail_path and current_user.role != "ADMIN":
        return {"thumbnail_url": f"/api/media/thumbs/{lesson.thumbnail_path}"}

    data = await file.read(512 * 1024 + 1)
    if not data or len(data) > 512 * 1024 or not _is_valid_image_bytes(data):
        raise HTTPException(status_code=400, detail="Miniatura inválida (envie JPG, PNG ou WebP até 512 KB)")

    filename = f"lesson_{lesson.course_id}_{lesson.telegram_message_id}.jpg"
    dest = settings.thumbs_path / filename
    dest.write_bytes(data)

    lesson.thumbnail_path = filename
    await db.commit()
    return {"thumbnail_url": f"/api/media/thumbs/{filename}"}


@router.get("/{lesson_id}/stream")
async def stream_lesson(
    lesson_id: str,
    request: Request,
    download: bool = False,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if download:
        await _assert_downloads_enabled(db)

    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    if lesson.is_hidden and current_user.role != "ADMIN":
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    course = await _load_course_or_404(db, lesson.course_id, current_user)

    # 1) Serve from offline cache if available
    if lesson.is_cached_offline and lesson.local_file_path:
        local_path = settings.offline_path / lesson.local_file_path
        if local_path.exists():
            file_size = local_path.stat().st_size
            range_header = request.headers.get("range")
            start, end = parse_range_header(range_header, file_size)
            content_length = end - start + 1
            headers = {
                "Accept-Ranges": "bytes",
                "Content-Length": str(content_length),
                "Content-Range": f"bytes {start}-{end}/{file_size}",
            }
            if download:
                fname = quote(lesson.file_name or f"{lesson.title}.mp4")
                headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{fname}"
            mime_type = lesson.mime_type or "video/mp4"
            await db.close()
            return StreamingResponse(
                stream_local_file(local_path, start, end),
                status_code=206 if range_header else 200,
                media_type=mime_type,
                headers=headers,
            )

    # 2) Stream on demand from Telegram with 1 MB LRU chunk cache
    chat_id = lesson.source_chat_id or course.telegram_chat_id
    tg_msg_id = lesson.source_message_id or lesson.telegram_message_id
    file_size = lesson.file_size_bytes
    if file_size <= 0:
        msg = await telegram_manager.get_message_cached(db, chat_id, tg_msg_id)
        file_size = getattr(getattr(msg, "document", None), "size", 0) or 0
        if file_size > 0:
            lesson.file_size_bytes = file_size
            await db.commit()

    if file_size <= 0:
        raise HTTPException(status_code=404, detail="Arquivo de vídeo indisponível no Telegram")

    range_header = request.headers.get("range")
    start, end = parse_range_header(range_header, file_size)
    content_length = end - start + 1

    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(content_length),
        "Content-Range": f"bytes {start}-{end}/{file_size}",
    }
    if download:
        fname = quote(lesson.file_name or f"{lesson.title}.mp4")
        headers["Content-Disposition"] = f"attachment; filename*=UTF-8''{fname}"

    # Release DB connection before starting long-lived video stream
    lesson_id_val = lesson.id
    mime_type = lesson.mime_type or "video/mp4"
    await db.close()

    return StreamingResponse(
        stream_telegram_lesson(lesson_id_val, tg_msg_id, chat_id, start, end, file_size),
        status_code=206 if range_header else 200,
        media_type=mime_type,
        headers=headers,
    )


@router.get("/attachments/{attachment_id}/download")
async def download_attachment(
    attachment_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    att = (
        await db.execute(select(LessonAttachment).where(LessonAttachment.id == attachment_id))
    ).scalar_one_or_none()
    if not att or not att.telegram_message_id:
        raise HTTPException(status_code=404, detail="Anexo não encontrado")

    lesson = (
        await db.execute(select(Lesson).where(Lesson.id == att.lesson_id))
    ).scalar_one_or_none()
    if not lesson or (lesson.is_hidden and current_user.role != "ADMIN"):
        raise HTTPException(status_code=404, detail="Anexo não encontrado")
    course = await _load_course_or_404(db, lesson.course_id, current_user)

    chat_id = lesson.source_chat_id or course.telegram_chat_id
    msg = await telegram_manager.get_message_cached(db, chat_id, att.telegram_message_id)
    client = await telegram_manager.get_client(db)
    fname = quote(att.file_name or att.title or "anexo")
    mime_type = att.mime_type or "application/octet-stream"
    await db.close()

    async def file_iter():
        async with telegram_manager.stream_semaphore:
            async for chunk in client.iter_download(msg.media, request_size=256 * 1024):
                yield chunk

    return StreamingResponse(
        file_iter(),
        media_type=mime_type,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{fname}"},
    )


@router.put("/{lesson_id}/progress", response_model=ProgressOut)
async def update_progress(
    lesson_id: str,
    body: ProgressUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    await _load_course_or_404(db, lesson.course_id, current_user)

    res = await db.execute(
        select(LessonProgress).where(
            LessonProgress.user_id == current_user.id,
            LessonProgress.lesson_id == lesson_id,
        )
    )
    prog = res.scalar_one_or_none()
    now = datetime.now(timezone.utc)

    auto_completed = False
    if lesson.duration_seconds > 0:
        pct = (body.position_seconds / lesson.duration_seconds) * 100
        if pct >= settings.completion_threshold_percent:
            auto_completed = True

    if prog is None:
        completed = body.is_completed if body.is_completed is not None else auto_completed
        prog = LessonProgress(
            user_id=current_user.id,
            lesson_id=lesson_id,
            position_seconds=body.position_seconds,
            is_completed=completed,
            last_watched_at=now,
            completed_at=now if completed else None,
        )
        db.add(prog)
    else:
        prog.position_seconds = body.position_seconds
        prog.last_watched_at = now
        if body.is_completed is not None:
            prog.is_completed = body.is_completed
            prog.completed_at = now if body.is_completed else None
        elif auto_completed and not prog.is_completed:
            prog.is_completed = True
            prog.completed_at = now

    await db.commit()
    await db.refresh(prog)
    return ProgressOut(
        position_seconds=prog.position_seconds,
        is_completed=prog.is_completed,
        last_watched_at=prog.last_watched_at,
    )


@router.get("/notes/all")
async def list_all_user_notes(
    course_id: str | None = Query(default=None),
    q: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(LessonNote)
        .options(
            selectinload(LessonNote.lesson)
            .selectinload(Lesson.course)
            .selectinload(Course.allowed_users)
        )
        .where(LessonNote.user_id == current_user.id)
        .order_by(LessonNote.created_at.desc())
    )
    res = await db.execute(stmt)
    notes = res.scalars().all()

    term = q.strip().lower() if q else ""
    items = []
    for n in notes:
        if not n.lesson or not n.lesson.course:
            continue
        if not user_can_access_course(n.lesson.course, current_user):
            continue
        if course_id and n.lesson.course_id != course_id:
            continue
        if term:
            haystack = " ".join(
                filter(None, [n.content, n.lesson.title, n.lesson.lesson_code, n.lesson.course.title])
            ).lower()
            if term not in haystack:
                continue
        items.append(
            {
                "id": n.id,
                "course_id": n.lesson.course_id,
                "course_title": n.lesson.course.title,
                "lesson_id": n.lesson_id,
                "lesson_code": n.lesson.lesson_code,
                "lesson_title": n.lesson.title,
                "timestamp_seconds": n.timestamp_seconds,
                "content": n.content,
                "created_at": n.created_at,
                "updated_at": n.updated_at,
            }
        )
    return items


@router.get("/{lesson_id}/notes", response_model=list[NoteOut])
async def list_notes(
    lesson_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    await _load_course_or_404(db, lesson.course_id, current_user)
    res = await db.execute(
        select(LessonNote)
        .where(LessonNote.lesson_id == lesson_id, LessonNote.user_id == current_user.id)
        .order_by(LessonNote.timestamp_seconds.asc(), LessonNote.created_at.asc())
    )
    return [NoteOut.model_validate(n) for n in res.scalars().all()]


@router.post("/{lesson_id}/notes", response_model=NoteOut, status_code=status.HTTP_201_CREATED)
async def create_note(
    lesson_id: str,
    body: NoteCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    await _load_course_or_404(db, lesson.course_id, current_user)

    note = LessonNote(
        user_id=current_user.id,
        lesson_id=lesson_id,
        timestamp_seconds=body.timestamp_seconds,
        content=body.content.strip(),
    )
    db.add(note)
    await db.commit()
    await db.refresh(note)
    return NoteOut.model_validate(note)


@router.patch("/notes/{note_id}", response_model=NoteOut)
async def update_note(
    note_id: str,
    body: NoteUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    note = (
        await db.execute(
            select(LessonNote).where(LessonNote.id == note_id, LessonNote.user_id == current_user.id)
        )
    ).scalar_one_or_none()
    if not note:
        raise HTTPException(status_code=404, detail="Anotação não encontrada")

    note.content = body.content.strip()
    if body.timestamp_seconds is not None:
        note.timestamp_seconds = body.timestamp_seconds
    await db.commit()
    await db.refresh(note)
    return NoteOut.model_validate(note)


@router.delete("/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_note(
    note_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    note = (
        await db.execute(
            select(LessonNote).where(LessonNote.id == note_id, LessonNote.user_id == current_user.id)
        )
    ).scalar_one_or_none()
    if not note:
        raise HTTPException(status_code=404, detail="Anotação não encontrada")
    await db.delete(note)
    await db.commit()


@router.post("/modules/{module_id}/offline")
async def start_module_offline_cache(
    module_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _assert_downloads_enabled(db)
    mod = (await db.execute(select(Module).where(Module.id == module_id))).scalar_one_or_none()
    if not mod:
        raise HTTPException(status_code=404, detail="Módulo não encontrado")
    await _load_course_or_404(db, mod.course_id, current_user)

    res = await db.execute(
        select(Lesson)
        .where(Lesson.module_id == module_id, Lesson.is_hidden == False)  # noqa: E712
        .order_by(Lesson.sort_order.asc())
    )
    lessons = res.scalars().all()
    if not lessons:
        raise HTTPException(status_code=404, detail="Módulo sem aulas visíveis")

    queued = 0
    already_cached = 0
    for lesson in lessons:
        if lesson.is_cached_offline and lesson.local_file_path:
            if (settings.offline_path / lesson.local_file_path).exists():
                already_cached += 1
                continue
        enqueue_offline_download(lesson.id)
        queued += 1

    return {
        "module_id": module_id,
        "queued": queued,
        "already_cached": already_cached,
        "total": len(lessons),
    }


@router.post("/{lesson_id}/offline")
async def start_offline_cache(
    lesson_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _assert_downloads_enabled(db)
    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson or (lesson.is_hidden and current_user.role != "ADMIN"):
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    await _load_course_or_404(db, lesson.course_id, current_user)
    if lesson.is_cached_offline and lesson.local_file_path:
        if (settings.offline_path / lesson.local_file_path).exists():
            return {"lesson_id": lesson_id, "status": "completed", "percent": 100.0}
    return enqueue_offline_download(lesson_id)


@router.get("/{lesson_id}/offline/status")
async def offline_cache_status(
    lesson_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson or (lesson.is_hidden and current_user.role != "ADMIN"):
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    await _load_course_or_404(db, lesson.course_id, current_user)
    job = offline_jobs.get(lesson_id)
    if job:
        return job
    return {
        "lesson_id": lesson_id,
        "status": "completed" if lesson.is_cached_offline else "idle",
        "percent": 100.0 if lesson.is_cached_offline else 0.0,
    }


@router.delete("/{lesson_id}/offline", status_code=status.HTTP_204_NO_CONTENT)
async def delete_offline_cache(
    lesson_id: str,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=404, detail="Aula não encontrada")
    if lesson.local_file_path:
        (settings.offline_path / lesson.local_file_path).unlink(missing_ok=True)
    lesson.is_cached_offline = False
    lesson.local_file_path = None
    offline_jobs.pop(lesson_id, None)
    await db.commit()


@router.patch("/{lesson_id}")
async def update_lesson(
    lesson_id: str,
    body: LessonUpdateRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    lesson = (await db.execute(select(Lesson).where(Lesson.id == lesson_id))).scalar_one_or_none()
    if not lesson:
        raise HTTPException(status_code=404, detail="Aula não encontrada")

    if body.title is not None:
        lesson.title = body.title.strip()
    if body.lesson_code is not None:
        lesson.lesson_code = body.lesson_code.strip() or None
    if body.module_id is not None:
        lesson.module_id = body.module_id
    if body.sort_order is not None:
        lesson.sort_order = body.sort_order
    if body.is_hidden is not None:
        lesson.is_hidden = body.is_hidden
    if body.description_caption is not None:
        lesson.description_caption = body.description_caption

    await db.commit()
    return {"ok": True, "id": lesson.id}
