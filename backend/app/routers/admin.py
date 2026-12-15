from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_admin
from app.config import settings
from app.database import get_db
from app.models import Lesson, User
from app.schemas import StorageStatsOut
from app.services.streaming import clear_chunk_cache, dir_size_bytes

router = APIRouter(tags=["admin"])


@router.get("/api/admin/storage", response_model=StorageStatsOut)
async def storage_stats(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    offline_count = (
        await db.execute(select(func.count(Lesson.id)).where(Lesson.is_cached_offline == True))  # noqa: E712
    ).scalar_one()

    return StorageStatsOut(
        chunk_cache_bytes=dir_size_bytes(settings.chunks_cache_path),
        chunk_cache_max_bytes=int(settings.chunk_cache_max_gb * (1024**3)),
        offline_bytes=dir_size_bytes(settings.offline_path),
        offline_lessons_count=offline_count,
        thumbs_bytes=dir_size_bytes(settings.thumbs_path),
    )


@router.post("/api/admin/storage/clear-cache")
async def clear_cache(_: User = Depends(require_admin)):
    freed = clear_chunk_cache()
    return {"ok": True, "freed_bytes": freed}


@router.get("/api/media/thumbs/{filename}")
async def serve_thumbnail(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Nome de arquivo inválido")
    path = settings.thumbs_path / filename
    if not path.exists():
        raise HTTPException(status_code=404, detail="Imagem não encontrada")
    return FileResponse(path)
