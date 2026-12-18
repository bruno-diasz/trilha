import asyncio
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from telethon.tl.types import DocumentAttributeFilename, DocumentAttributeVideo

from app.config import settings
from app.database import AsyncSessionLocal
from app.models import Course, Lesson, LessonAttachment, Module, User
from app.services.import_jobs import ProgressCallback

_bg_thumb_tasks: set[asyncio.Task] = set()


async def _download_lesson_thumbs_bg(
    course_id: str,
    items: list[tuple[str, int, object]],
) -> None:
    """Download lesson thumbnails in the background and persist paths to DB."""
    sem = asyncio.Semaphore(8)
    downloaded_map: dict[str, str] = {}

    async with AsyncSessionLocal() as db:
        try:
            client = await telegram_manager.get_client(db)
        except Exception:
            return

    async def _one(lesson_id: str, msg_id: int, tg_msg: object) -> None:
        doc = getattr(tg_msg, "document", None)
        doc_thumbs = getattr(doc, "thumbs", None) or []
        if not doc_thumbs:
            return
        chosen_thumb = next(
            (t for t in reversed(doc_thumbs) if type(t).__name__ in {"PhotoSize", "PhotoCachedSize"}),
            -1,
        )
        thumb_dest = settings.thumbs_path / f"lesson_{course_id}_{msg_id}.jpg"
        async with sem:
            try:
                dl = await client.download_media(tg_msg, thumb=chosen_thumb, file=str(thumb_dest))
                if dl:
                    downloaded_map[lesson_id] = Path(dl).name
            except Exception:
                pass

    await asyncio.gather(*(_one(lid, mid, msg) for lid, mid, msg in items))
    if not downloaded_map:
        return

    async with AsyncSessionLocal() as db:
        lessons = (
            await db.execute(select(Lesson).where(Lesson.id.in_(list(downloaded_map.keys()))))
        ).scalars().all()
        first_thumb: Optional[str] = None
        for lesson in lessons:
            tname = downloaded_map.get(lesson.id)
            if tname:
                lesson.thumbnail_path = tname
                if first_thumb is None:
                    first_thumb = tname

        if first_thumb:
            course = (await db.execute(select(Course).where(Course.id == course_id))).scalar_one_or_none()
            if course and not course.cover_path:
                course.cover_path = first_thumb

        await db.commit()
from app.services.course_parser import (
    RawTelegramMessage,
    clean_text,
    parse_course_messages,
)
from app.services.telegram_client import telegram_manager


def _extract_raw_message(tg_msg) -> RawTelegramMessage:
    text = tg_msg.message or ""
    has_video = bool(tg_msg.video)
    has_document = bool(tg_msg.document)
    file_name: Optional[str] = None
    mime_type: Optional[str] = None
    file_size = 0
    duration = 0

    if tg_msg.document:
        doc = tg_msg.document
        mime_type = getattr(doc, "mime_type", None)
        file_size = getattr(doc, "size", 0) or 0
        for attr in getattr(doc, "attributes", []) or []:
            if isinstance(attr, DocumentAttributeFilename):
                file_name = attr.file_name
            elif isinstance(attr, DocumentAttributeVideo):
                duration = int(getattr(attr, "duration", 0) or 0)
                has_video = True

    return RawTelegramMessage(
        message_id=tg_msg.id,
        text=text,
        has_video=has_video,
        has_document=has_document,
        file_name=file_name,
        mime_type=mime_type,
        file_size_bytes=file_size,
        duration_seconds=duration,
    )


def _scoped_tg_msg_id(chat_id: int, raw_msg_id: int, is_secondary: bool) -> int:
    if not is_secondary:
        return raw_msg_id
    return -((abs(chat_id) % 1_000_000_000) * 10_000_000 + raw_msg_id)


async def import_or_sync_course(
    db: AsyncSession,
    chat_id: int,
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

    report(4, "Conectando ao Telegram...", "Verificando sessão do Telegram...")
    client = await telegram_manager.get_client(db)
    if not await client.is_user_authorized():
        raise RuntimeError("Conecte sua conta do Telegram antes de importar cursos.")

    report(8, "Localizando grupo/canal...", f"Obtendo informações do chat {chat_id}...")
    entity = await client.get_entity(chat_id)
    chat_title = clean_text(custom_title or getattr(entity, "title", None) or f"Curso {chat_id}")
    report(12, f"Grupo localizado: {chat_title}", f"Grupo encontrado: \"{chat_title}\"")

    linked_module: Optional[Module] = None
    is_secondary = False
    course: Optional[Course] = None

    if target_course_id:
        course = (
            await db.execute(select(Course).where(Course.id == target_course_id))
        ).scalar_one_or_none()
        if course is None:
            raise ValueError("Curso de destino não encontrado.")
        is_new_course = False
        is_secondary = course.telegram_chat_id != chat_id
        linked_module = (
            await db.execute(
                select(Module).where(
                    Module.course_id == course.id,
                    Module.telegram_chat_id == chat_id,
                )
            )
        ).scalar_one_or_none()
    else:
        result = await db.execute(select(Course).where(Course.telegram_chat_id == chat_id))
        course = result.scalar_one_or_none()
        is_new_course = course is None

        if course is None:
            # Also check if this chat_id was already linked as a module of another course
            existing_linked = (
                await db.execute(select(Module).where(Module.telegram_chat_id == chat_id))
            ).scalar_one_or_none()
            if existing_linked is not None:
                course = (
                    await db.execute(select(Course).where(Course.id == existing_linked.course_id))
                ).scalar_one_or_none()
                if course is not None:
                    is_new_course = False
                    is_secondary = course.telegram_chat_id != chat_id
                    linked_module = existing_linked

    min_id = (
        (linked_module.last_synced_message_id or 0)
        if linked_module is not None
        else (0 if (target_course_id or course is None) else (course.last_synced_message_id or 0))
    )

    total_estimate = 0
    try:
        peek = await client.get_messages(entity, limit=0)
        total_estimate = int(getattr(peek, "total", 0) or 0)
    except Exception:
        total_estimate = 0

    if total_estimate > 0:
        report(
            15,
            "Lendo mensagens do grupo...",
            f"Aproximadamente {total_estimate} mensagem(ns) no histórico. Lendo...",
        )
    else:
        report(15, "Lendo mensagens do grupo...", "Lendo histórico de mensagens do Telegram...")

    raw_messages: list[RawTelegramMessage] = []
    tg_msg_map: dict[int, object] = {}
    first_photo_msg = None
    max_seen_id = min_id
    scanned = 0
    videos_found = 0

    async for tg_msg in client.iter_messages(entity, min_id=min_id, reverse=True):
        scanned += 1
        if tg_msg.id > max_seen_id:
            max_seen_id = tg_msg.id
        if first_photo_msg is None and getattr(tg_msg, "photo", None):
            first_photo_msg = tg_msg
        raw = _extract_raw_message(tg_msg)
        raw_messages.append(raw)
        if raw.has_video or (raw.mime_type and raw.mime_type.startswith("video/")):
            tg_msg_map[tg_msg.id] = tg_msg
            videos_found += 1

        if scanned % 40 == 0:
            if total_estimate > 0:
                ratio = min(1.0, scanned / total_estimate)
                pct = 15 + int(ratio * 50)
            else:
                pct = min(64, 15 + (scanned // 40) * 4)
            report(
                pct,
                f"Lendo mensagens ({scanned})...",
                f"{scanned} mensagens lidas até agora ({videos_found} vídeo(s) encontrado(s))",
            )

    report(
        68,
        "Analisando módulos e aulas...",
        f"Leitura concluída: {scanned} mensagem(ns), {videos_found} vídeo(s). Organizando módulos...",
    )
    parsed_modules = parse_course_messages(raw_messages)
    total_parsed_lessons = sum(len(m.lessons) for m in parsed_modules)

    # Validate BEFORE creating a new course or new module so empty courses are never persisted
    if is_new_course and total_parsed_lessons == 0:
        raise ValueError(
            "Nenhuma aula (vídeo) foi detectada neste grupo/canal. O curso não foi adicionado."
        )
    if target_course_id and linked_module is None and total_parsed_lessons == 0:
        raise ValueError(
            "Nenhuma aula (vídeo) foi detectada neste grupo/canal para adicionar como módulo."
        )

    report(
        74,
        "Estruturando curso no banco...",
        f"Estrutura detectada: {len(parsed_modules)} módulo(s) e {total_parsed_lessons} aula(s).",
    )

    if course is None:
        allowed_users: list[User] = []
        if is_restricted and allowed_user_ids:
            users_res = await db.execute(select(User).where(User.id.in_(allowed_user_ids)))
            allowed_users = list(users_res.scalars().all())
        course = Course(
            telegram_chat_id=chat_id,
            title=chat_title,
            description=description,
            is_restricted=is_restricted,
            allowed_users=allowed_users,
            last_synced_message_id=0,
        )
        db.add(course)
        await db.flush()

        try:
            cover_file = settings.thumbs_path / f"course_{course.id}.jpg"
            downloaded = await client.download_profile_photo(entity, file=str(cover_file))
            if downloaded:
                course.cover_path = Path(downloaded).name
                report(78, "Capa do grupo baixada", "Foto do perfil do grupo definida como capa.")
        except Exception:
            pass

    # If group had no profile photo, use the first posted photo message as course cover
    if not course.cover_path and first_photo_msg is not None:
        try:
            cover_file = settings.thumbs_path / f"course_{course.id}.jpg"
            downloaded = await client.download_media(first_photo_msg, file=str(cover_file))
            if downloaded:
                course.cover_path = Path(downloaded).name
                report(80, "Capa extraída do grupo", "Primeira imagem do grupo definida como capa.")
        except Exception:
            pass

    existing_lessons_res = await db.execute(
        select(Lesson.telegram_message_id).where(Lesson.course_id == course.id)
    )
    existing_msg_ids = set(existing_lessons_res.scalars().all())

    existing_modules_res = await db.execute(
        select(Module).where(Module.course_id == course.id).order_by(Module.sort_order.asc())
    )
    existing_modules = list(existing_modules_res.scalars().all())
    next_module_order = len(existing_modules)
    next_lesson_order = len(existing_msg_ids)

    modules_created = 0
    lessons_added = 0
    attachments_added = 0

    pending_thumbs: list[tuple[str, int, object]] = []

    if target_course_id or linked_module is not None:
        if linked_module is None:
            linked_module = Module(
                id=str(uuid.uuid4()),
                course_id=course.id,
                title=clean_text(module_title or chat_title),
                sort_order=next_module_order,
                telegram_chat_id=chat_id,
                last_synced_message_id=0,
            )
            db.add(linked_module)
            existing_modules.append(linked_module)
            next_module_order += 1
            modules_created += 1

        for p_mod in parsed_modules:
            for p_lesson in p_mod.lessons:
                scoped_id = _scoped_tg_msg_id(chat_id, p_lesson.telegram_message_id, is_secondary)
                if scoped_id in existing_msg_ids:
                    continue
                lesson_id = str(uuid.uuid4())
                tg_msg = tg_msg_map.get(p_lesson.telegram_message_id)
                if tg_msg is not None:
                    doc = getattr(tg_msg, "document", None)
                    if getattr(doc, "thumbs", None):
                        pending_thumbs.append((lesson_id, abs(scoped_id), tg_msg))

                lesson = Lesson(
                    id=lesson_id,
                    course_id=course.id,
                    module_id=linked_module.id,
                    telegram_message_id=scoped_id,
                    source_chat_id=chat_id if is_secondary else None,
                    source_message_id=p_lesson.telegram_message_id if is_secondary else None,
                    lesson_code=p_lesson.lesson_code,
                    title=p_lesson.title,
                    description_caption=p_lesson.description_caption,
                    duration_seconds=p_lesson.duration_seconds,
                    file_size_bytes=p_lesson.file_size_bytes,
                    mime_type=p_lesson.mime_type,
                    file_name=p_lesson.file_name,
                    thumbnail_path=None,
                    sort_order=next_lesson_order,
                )
                db.add(lesson)
                existing_msg_ids.add(scoped_id)
                next_lesson_order += 1
                lessons_added += 1

                for p_att in p_lesson.attachments:
                    att = LessonAttachment(
                        lesson_id=lesson_id,
                        telegram_message_id=p_att.telegram_message_id,
                        title=p_att.title,
                        file_name=p_att.file_name,
                        mime_type=p_att.mime_type,
                        file_size_bytes=p_att.file_size_bytes,
                        external_url=p_att.external_url,
                    )
                    db.add(att)
                    attachments_added += 1

        linked_module.last_synced_message_id = max_seen_id
    else:
        for p_mod in parsed_modules:
            new_lessons = [l for l in p_mod.lessons if l.telegram_message_id not in existing_msg_ids]
            if not new_lessons:
                continue

            target_module: Optional[Module] = None
            if not is_new_course and p_mod.source_message_id is None and existing_modules:
                target_module = existing_modules[-1]
            else:
                target_module = Module(
                    id=str(uuid.uuid4()),
                    course_id=course.id,
                    title=p_mod.title,
                    sort_order=next_module_order,
                    source_message_id=p_mod.source_message_id,
                )
                db.add(target_module)
                existing_modules.append(target_module)
                next_module_order += 1
                modules_created += 1

            for p_lesson in new_lessons:
                lesson_id = str(uuid.uuid4())
                tg_msg = tg_msg_map.get(p_lesson.telegram_message_id)
                if tg_msg is not None:
                    doc = getattr(tg_msg, "document", None)
                    if getattr(doc, "thumbs", None):
                        pending_thumbs.append((lesson_id, p_lesson.telegram_message_id, tg_msg))

                lesson = Lesson(
                    id=lesson_id,
                    course_id=course.id,
                    module_id=target_module.id,
                    telegram_message_id=p_lesson.telegram_message_id,
                    lesson_code=p_lesson.lesson_code,
                    title=p_lesson.title,
                    description_caption=p_lesson.description_caption,
                    duration_seconds=p_lesson.duration_seconds,
                    file_size_bytes=p_lesson.file_size_bytes,
                    mime_type=p_lesson.mime_type,
                    file_name=p_lesson.file_name,
                    thumbnail_path=None,
                    sort_order=next_lesson_order,
                )
                db.add(lesson)
                existing_msg_ids.add(p_lesson.telegram_message_id)
                next_lesson_order += 1
                lessons_added += 1

                for p_att in p_lesson.attachments:
                    att = LessonAttachment(
                        lesson_id=lesson_id,
                        telegram_message_id=p_att.telegram_message_id,
                        title=p_att.title,
                        file_name=p_att.file_name,
                        mime_type=p_att.mime_type,
                        file_size_bytes=p_att.file_size_bytes,
                        external_url=p_att.external_url,
                    )
                    db.add(att)
                    attachments_added += 1

        course.last_synced_message_id = max_seen_id

    report(
        95,
        "Salvando no banco de dados...",
        f"Persistindo {modules_created} módulo(s), {lessons_added} aula(s) e {attachments_added} anexo(s)...",
    )
    course.last_synced_at = datetime.now(timezone.utc)
    await db.commit()

    if pending_thumbs:
        report(
            98,
            "Agendando miniaturas...",
            f"Baixando {len(pending_thumbs)} miniatura(s) em segundo plano...",
        )
        task = asyncio.create_task(_download_lesson_thumbs_bg(course.id, pending_thumbs))
        _bg_thumb_tasks.add(task)
        task.add_done_callback(_bg_thumb_tasks.discard)

    return {
        "course_id": course.id,
        "title": course.title,
        "modules_created": modules_created,
        "lessons_added": lessons_added,
        "attachments_added": attachments_added,
        "last_synced_message_id": max_seen_id,
    }
