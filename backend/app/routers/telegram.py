from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_admin
from app.database import get_db
from app.models import Course, TelegramConfig, User
from app.schemas import (
    ImportCourseRequest,
    ImportResultResponse,
    TelegramConfigRequest,
    TelegramDialogOut,
    TelegramSendCodeRequest,
    TelegramStatusResponse,
    TelegramVerifyCodeRequest,
)
from app.services.importer import import_or_sync_course
from app.services.telegram_client import telegram_manager

router = APIRouter(prefix="/api/telegram", tags=["telegram"])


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

    return [
        TelegramDialogOut(
            **d,
            already_imported=d["chat_id"] in imported_map,
            course_id=imported_map.get(d["chat_id"]),
        )
        for d in dialogs
    ]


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
        res = await import_or_sync_course(db, chat_id=course.telegram_chat_id)
        return ImportResultResponse(**res)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
