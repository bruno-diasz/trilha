import asyncio

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_admin
from app.database import AsyncSessionLocal, get_db
from app.models import Course, Module, TelegramConfig, User
from app.schemas import (
    ImportCourseRequest,
    ImportJobStartResponse,
    ImportResultResponse,
    TelegramConfigRequest,
    TelegramDialogOut,
    TelegramSendCodeRequest,
    TelegramStatusResponse,
    TelegramVerifyCodeRequest,
)
from app.services.import_jobs import import_job_manager
from app.services.importer import import_or_sync_course
from app.services.telegram_client import telegram_manager

router = APIRouter(prefix="/api/telegram", tags=["telegram"])
_bg_import_tasks: set[asyncio.Task] = set()


@router.get("/status", response_model=TelegramStatusResponse)
async def telegram_status(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    data = await telegram_manager.get_status(db)
    return TelegramStatusResponse(**data)


@router.post("/config", response_model=TelegramStatusResponse)
async def save_telegram_config(
    body: TelegramConfigRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(TelegramConfig).where(TelegramConfig.id == 1))
    cfg = result.scalar_one_or_none()
    if cfg is None:
        cfg = TelegramConfig(id=1, api_id=body.api_id, api_hash=body.api_hash.strip())
        db.add(cfg)
    else:
        cfg.api_id = body.api_id
        cfg.api_hash = body.api_hash.strip()
    await db.commit()
    data = await telegram_manager.get_status(db)
    return TelegramStatusResponse(**data)


@router.post("/send-code")
async def send_code(
    body: TelegramSendCodeRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        await telegram_manager.send_code(db, body.phone.strip())
        return {"ok": True, "message": "Código enviado para o seu Telegram."}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/verify")
async def verify_code(
    body: TelegramVerifyCodeRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        info = await telegram_manager.verify_code(
            db,
            phone=body.phone.strip(),
            code=body.code.strip(),
            password=body.password,
        )
        return {"ok": True, **info}
    except ValueError as exc:
        if str(exc) == "2FA_REQUIRED":
            raise HTTPException(
                status_code=428,
                detail="Sua conta possui verificação em duas etapas (2FA). Informe sua senha do Telegram.",
            ) from exc
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/logout")
async def logout_telegram(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    await telegram_manager.logout(db)
    return {"ok": True}


@router.get("/dialogs", response_model=list[TelegramDialogOut])
async def list_dialogs(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        dialogs = await telegram_manager.list_dialogs(db)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    existing_res = await db.execute(select(Course.telegram_chat_id, Course.id))
    imported_map = {row[0]: row[1] for row in existing_res.all()}

    mod_res = await db.execute(
        select(Module.telegram_chat_id, Module.course_id).where(Module.telegram_chat_id.is_not(None))
    )
    for chat_id, course_id in mod_res.all():
        if chat_id is not None and chat_id not in imported_map:
            imported_map[chat_id] = course_id

    return [
        TelegramDialogOut(
            **d,
            already_imported=d["chat_id"] in imported_map,
            course_id=imported_map.get(d["chat_id"]),
        )
        for d in dialogs
    ]


@router.get("/dialogs/{chat_id}/photo")
async def get_dialog_photo(
    chat_id: int,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        client = await telegram_manager.get_client(db)
        entity = await client.get_entity(chat_id)
        data = await client.download_profile_photo(entity, file=bytes)
    except Exception as exc:
        raise HTTPException(status_code=404, detail="Foto do grupo indisponível") from exc

    if not data:
        raise HTTPException(status_code=404, detail="Este grupo não possui foto de perfil")

    return Response(
        content=data,
        media_type="image/jpeg",
        headers={"Cache-Control": "private, max-age=300"},
    )


@router.post("/import/start", response_model=ImportJobStartResponse)
async def start_import_course(
    body: ImportCourseRequest,
    _: User = Depends(require_admin),
):
    target_key = f"telegram:{body.chat_id}"
    if import_job_manager.find_running_by_target(target_key):
        raise HTTPException(
            status_code=409,
            detail="Já existe uma importação em andamento para este grupo.",
        )

    job = import_job_manager.create(
        source="telegram",
        initial_log=f"Iniciando importação do Telegram (chat {body.chat_id})...",
        target_key=target_key,
    )

    async def _run() -> None:
        async with AsyncSessionLocal() as db:
            try:
                res = await import_or_sync_course(
                    db,
                    chat_id=body.chat_id,
                    custom_title=body.custom_title,
                    description=body.description,
                    is_restricted=body.is_restricted,
                    allowed_user_ids=body.allowed_user_ids,
                    target_course_id=body.target_course_id,
                    module_title=body.module_title,
                    progress_cb=job.update,
                )
                job.complete(
                    res,
                    message=(
                        f"Concluído: \"{res['title']}\" — {res['modules_created']} módulo(s), "
                        f"{res['lessons_added']} aula(s) e {res['attachments_added']} anexo(s)."
                    ),
                )
            except Exception as exc:
                await db.rollback()
                job.fail(str(exc))

    task = asyncio.create_task(_run())
    _bg_import_tasks.add(task)
    task.add_done_callback(_bg_import_tasks.discard)
    return ImportJobStartResponse(job_id=job.id)


@router.post("/import", response_model=ImportResultResponse)
async def import_course(
    body: ImportCourseRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        res = await import_or_sync_course(
            db,
            chat_id=body.chat_id,
            custom_title=body.custom_title,
            description=body.description,
            is_restricted=body.is_restricted,
            allowed_user_ids=body.allowed_user_ids,
            target_course_id=body.target_course_id,
            module_title=body.module_title,
        )
        return ImportResultResponse(**res)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.post("/sync/{course_id}", response_model=ImportResultResponse)
async def sync_course(
    course_id: str,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Course).where(Course.id == course_id))
    course = result.scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    try:
        total_modules = 0
        total_lessons = 0
        total_attachments = 0
        last_msg_id = course.last_synced_message_id

        if course.source_type == "telegram":
            res = await import_or_sync_course(db, chat_id=course.telegram_chat_id)
            total_modules += res["modules_created"]
            total_lessons += res["lessons_added"]
            total_attachments += res["attachments_added"]
            last_msg_id = res["last_synced_message_id"]

        linked_mods = (
            await db.execute(
                select(Module).where(
                    Module.course_id == course.id,
                    Module.telegram_chat_id.is_not(None),
                )
            )
        ).scalars().all()
        for mod in linked_mods:
            if mod.telegram_chat_id is None or mod.telegram_chat_id == course.telegram_chat_id:
                continue
            m_res = await import_or_sync_course(
                db,
                chat_id=mod.telegram_chat_id,
                target_course_id=course.id,
                module_title=mod.title,
            )
            total_modules += m_res["modules_created"]
            total_lessons += m_res["lessons_added"]
            total_attachments += m_res["attachments_added"]

        return ImportResultResponse(
            course_id=course.id,
            title=course.title,
            modules_created=total_modules,
            lessons_added=total_lessons,
            attachments_added=total_attachments,
            last_synced_message_id=last_msg_id,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
