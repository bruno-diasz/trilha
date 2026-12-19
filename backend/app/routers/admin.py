import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user, require_admin
from app.config import settings
from app.database import get_db
from app.models import AppSettings, Lesson, User
from app.schemas import (
    AppSettingsOut,
    AppSettingsUpdateRequest,
    ImportJobStatusOut,
    StorageStatsOut,
)
from app.services.import_jobs import import_job_manager
from app.services.streaming import clear_chunk_cache, dir_size_bytes

router = APIRouter(tags=["admin"])


async def get_or_create_app_settings(db: AsyncSession) -> AppSettings:
    cfg = (await db.execute(select(AppSettings).where(AppSettings.id == 1))).scalar_one_or_none()
    if cfg is None:
        cfg = AppSettings(id=1, downloads_enabled=True)
        db.add(cfg)
        await db.commit()
        await db.refresh(cfg)
    return cfg


@router.get("/api/settings", response_model=AppSettingsOut)
async def get_app_settings(
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cfg = await get_or_create_app_settings(db)
    return AppSettingsOut.model_validate(cfg)


@router.put("/api/admin/settings", response_model=AppSettingsOut)
async def update_app_settings(
    body: AppSettingsUpdateRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    cfg = await get_or_create_app_settings(db)
    if body.downloads_enabled is not None:
        cfg.downloads_enabled = body.downloads_enabled
    await db.commit()
    await db.refresh(cfg)
    return AppSettingsOut.model_validate(cfg)


@router.get("/api/admin/import-jobs/active", response_model=list[ImportJobStatusOut])
async def list_active_import_jobs(
    _: User = Depends(require_admin),
):
    return [ImportJobStatusOut(**job.to_dict()) for job in import_job_manager.list_running()]


@router.get("/api/admin/import-jobs/{job_id}", response_model=ImportJobStatusOut)
async def get_import_job_status(
    job_id: str,
    _: User = Depends(require_admin),
):
    job = import_job_manager.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="Job de importação não encontrado")
    return ImportJobStatusOut(**job.to_dict())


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


@router.get("/api/admin/image-search")
async def search_cover_images(
    q: str = Query(min_length=1, max_length=120),
    _: User = Depends(require_admin),
):
    """
    Search up to 10 cover images using free public APIs (no API keys required):
    1) Openverse official public API,
    2) Wikimedia Commons official public API (fallback/fill).
    """
    query = q.strip()
    results: list[dict] = []

    async with httpx.AsyncClient(follow_redirects=True, timeout=10.0) as client:
        # 1) Openverse official public image API (no key required)
        if len(results) < 10:
            try:
                resp = await client.get(
                    "https://api.openverse.org/v1/images/",
                    params={
                        "q": query,
                        "page_size": 12,
                        "aspect_ratio": "wide",
                    },
                    headers={"User-Agent": "TrilhaLMS/1.0"},
                )
                if resp.status_code == 200:
                    data = resp.json()
                    seen = {r["image_url"] for r in results}
                    for item in data.get("results", []):
                        url = item.get("url")
                        thumb = item.get("thumbnail") or url
                        if not url or url in seen:
                            continue
                        # Keep common web image formats
                        lower_url = url.lower().split("?")[0]
                        if lower_url.endswith((".svg", ".tif", ".tiff", ".gif")):
                            continue
                        seen.add(url)
                        results.append(
                            {
                                "image_url": url,
                                "thumbnail_url": thumb,
                                "title": item.get("title") or query,
                                "source": "Openverse",
                            }
                        )
                        if len(results) >= 10:
                            break
            except Exception:
                pass

        # 3) Wikimedia Commons official public API (fill up to 10 if needed)
        if len(results) < 10:
            try:
                resp = await client.get(
                    "https://commons.wikimedia.org/w/api.php",
                    params={
                        "action": "query",
                        "generator": "search",
                        "gsrsearch": query,
                        "gsrnamespace": 6,
                        "gsrlimit": 15,
                        "prop": "imageinfo",
                        "iiprop": "url|mime",
                        "iiurlwidth": 640,
                        "format": "json",
                    },
                    headers={"User-Agent": "TrilhaLMS/1.0"},
                )
                if resp.status_code == 200:
                    pages = resp.json().get("query", {}).get("pages", {})
                    seen = {r["image_url"] for r in results}
                    for page in pages.values():
                        infos = page.get("imageinfo") or []
                        if not infos:
                            continue
                        info = infos[0]
                        mime = (info.get("mime") or "").lower()
                        if mime not in {"image/jpeg", "image/png", "image/webp"}:
                            continue
                        thumb = info.get("thumburl") or info.get("url")
                        url = info.get("thumburl") or info.get("url")
                        if not url or url in seen:
                            continue
                        seen.add(url)
                        results.append(
                            {
                                "image_url": url,
                                "thumbnail_url": thumb,
                                "title": (page.get("title") or query).replace("File:", ""),
                                "source": "Wikimedia",
                            }
                        )
                        if len(results) >= 10:
                            break
            except Exception:
                pass

    return results[:10]


ALLOWED_THUMB_EXTS = {".jpg", ".jpeg", ".png", ".webp"}


@router.get("/api/media/thumbs/{filename}")
async def serve_thumbnail(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Nome de arquivo inválido")
    thumbs_root = settings.thumbs_path.resolve()
    path = (thumbs_root / filename).resolve()
    if path.parent != thumbs_root or path.suffix.lower() not in ALLOWED_THUMB_EXTS or not path.exists():
        raise HTTPException(status_code=404, detail="Imagem não encontrada")
    return FileResponse(path, headers={"Cache-Control": "public, max-age=86400"})
