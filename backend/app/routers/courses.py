import asyncio
import ipaddress
import logging
import socket
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urljoin, urlparse

import httpx
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user, require_admin, user_can_access_course
from app.config import settings
from app.database import AsyncSessionLocal, get_db
from app.models import Course, Flashcard, Lesson, LessonProgress, Module, Tag, User, UserCoursePriority
from app.schemas import (
    AttachmentOut,
    ContinueWatchingItem,
    CourseCoverUrlRequest,
    CourseDetailOut,
    CoursePriorityRequest,
    CourseSummaryOut,
    CourseUpdateRequest,
    ImportJobStartResponse,
    ImportResultResponse,
    LessonOut,
    ModuleCreateRequest,
    ModuleOut,
    ModuleUpdateRequest,
    ProgressOut,
    SearchResultOut,
    TagCreate,
    TagOut,
    YouTubeImportRequest,
)
from app.services.course_parser import is_browser_playable
from app.services.import_jobs import import_job_manager
from app.services.youtube_importer import import_or_sync_youtube_playlist

router = APIRouter(prefix="/api/courses", tags=["courses"])
logger = logging.getLogger(__name__)
_bg_yt_import_tasks: set[asyncio.Task] = set()


def _cover_url(path: Optional[str]) -> Optional[str]:
    if not path:
        return None
    if path.startswith("http://") or path.startswith("https://"):
        return path
    return f"/api/media/thumbs/{path}"


def _build_course_summary(
    course: Course,
    progress_map: dict[str, LessonProgress],
    include_hidden: bool = False,
    priority: Optional[str] = None,
) -> CourseSummaryOut:
    visible_lessons = [l for l in course.lessons if include_hidden or not l.is_hidden]
    total_lessons = len(visible_lessons)
    completed_lessons = 0
    total_duration = 0
    remaining_duration = 0
    last_watched = None
    last_lesson_id = None
    last_lesson_title = None

    for lesson in visible_lessons:
        total_duration += lesson.duration_seconds
        prog = progress_map.get(lesson.id)
        if prog and prog.is_completed:
            completed_lessons += 1
        else:
            watched_pos = prog.position_seconds if prog else 0
            remaining_duration += max(0, lesson.duration_seconds - watched_pos)

        if prog and prog.last_watched_at:
            if last_watched is None or prog.last_watched_at > last_watched:
                last_watched = prog.last_watched_at
                last_lesson_id = lesson.id
                last_lesson_title = lesson.title

    pct = round((completed_lessons / total_lessons) * 100, 1) if total_lessons > 0 else 0.0
    if total_lessons > 0 and completed_lessons == total_lessons:
        course_status = "completed"
    elif completed_lessons > 0 or last_watched is not None:
        course_status = "in_progress"
    else:
        course_status = "not_started"

    return CourseSummaryOut(
        id=course.id,
        source_type=course.source_type or "telegram",
        telegram_chat_id=course.telegram_chat_id,
        youtube_playlist_id=course.youtube_playlist_id,
        title=course.title,
        description=course.description,
        cover_url=_cover_url(course.cover_path),
        last_synced_at=course.last_synced_at,
        is_archived=bool(course.is_archived),
        is_restricted=bool(course.is_restricted),
        allowed_user_ids=[u.id for u in (course.allowed_users or [])],
        tags=[TagOut.model_validate(t) for t in course.tags],
        total_lessons=total_lessons,
        completed_lessons=completed_lessons,
        progress_percent=pct,
        total_duration_seconds=total_duration,
        remaining_duration_seconds=remaining_duration,
        status=course_status,
        priority=priority,
        last_lesson_id=last_lesson_id,
        last_lesson_title=last_lesson_title,
        last_watched_at=last_watched,
    )


async def _load_user_progress_map(db: AsyncSession, user_id: str) -> dict[str, LessonProgress]:
    res = await db.execute(select(LessonProgress).where(LessonProgress.user_id == user_id))
    return {p.lesson_id: p for p in res.scalars().all()}


async def _load_user_priority_map(db: AsyncSession, user_id: str) -> dict[str, str]:
    res = await db.execute(select(UserCoursePriority).where(UserCoursePriority.user_id == user_id))
    return {p.course_id: p.priority for p in res.scalars().all()}


PRIORITY_RANK = {"high": 0, "medium": 1, "low": 2}


@router.get("/tags", response_model=list[TagOut])
async def list_tags(
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Tag).order_by(Tag.name.asc()))
    return [TagOut.model_validate(t) for t in res.scalars().all()]


@router.post("/tags", response_model=TagOut, status_code=status.HTTP_201_CREATED)
async def create_tag(
    body: TagCreate,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    name = body.name.strip()
    existing = (await db.execute(select(Tag).where(Tag.name == name))).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail="Tag já existe")
    tag = Tag(name=name, color=body.color)
    db.add(tag)
    await db.commit()
    await db.refresh(tag)
    return TagOut.model_validate(tag)


@router.delete("/tags/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_tag(
    tag_id: str,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    tag = (await db.execute(select(Tag).where(Tag.id == tag_id))).scalar_one_or_none()
    if not tag:
        raise HTTPException(status_code=404, detail="Tag não encontrada")
    await db.delete(tag)
    await db.commit()


@router.get("/stats/weekly")
async def weekly_study_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(LessonProgress)
        .options(selectinload(LessonProgress.lesson))
        .where(LessonProgress.user_id == current_user.id)
    )
    entries = res.scalars().all()

    now = datetime.now(timezone.utc)
    week_ago = now - timedelta(days=7)

    lessons_completed_week = 0
    seconds_studied_week = 0
    active_dates: set = set()
    day_counts: dict = {}

    for prog in entries:
        watched_dt = prog.last_watched_at
        if watched_dt:
            if watched_dt.tzinfo is None:
                watched_dt = watched_dt.replace(tzinfo=timezone.utc)
            d = watched_dt.date()
            active_dates.add(d)
            day_counts[d] = day_counts.get(d, 0) + 1
            if watched_dt >= week_ago:
                if prog.is_completed and prog.lesson:
                    seconds_studied_week += prog.lesson.duration_seconds or prog.position_seconds
                else:
                    seconds_studied_week += prog.position_seconds

        comp_dt = prog.completed_at
        if prog.is_completed and comp_dt:
            if comp_dt.tzinfo is None:
                comp_dt = comp_dt.replace(tzinfo=timezone.utc)
            d = comp_dt.date()
            active_dates.add(d)
            day_counts[d] = day_counts.get(d, 0) + 1
            if comp_dt >= week_ago:
                lessons_completed_week += 1

    # Also count flashcard reviews in consistency heatmap & streak
    fc_res = await db.execute(
        select(Flashcard.last_reviewed_at).where(
            Flashcard.user_id == current_user.id,
            Flashcard.last_reviewed_at.is_not(None),
        )
    )
    for (rev_dt,) in fc_res.all():
        if rev_dt:
            if rev_dt.tzinfo is None:
                rev_dt = rev_dt.replace(tzinfo=timezone.utc)
            d = rev_dt.date()
            active_dates.add(d)
            day_counts[d] = day_counts.get(d, 0) + 1

    # Compute consecutive study streak up to today (or yesterday if user hasn't studied today yet)
    today = now.date()
    streak_days = 0
    cursor = today if today in active_dates else today - timedelta(days=1)
    while cursor in active_dates:
        streak_days += 1
        cursor -= timedelta(days=1)

    heatmap = [
        {
            "date": (today - timedelta(days=offset)).isoformat(),
            "count": day_counts.get(today - timedelta(days=offset), 0),
        }
        for offset in range(41, -1, -1)
    ]

    return {
        "streak_days": streak_days,
        "lessons_completed_week": lessons_completed_week,
        "seconds_studied_week": seconds_studied_week,
        "active_days_week": sum(1 for d in active_dates if d >= week_ago.date()),
        "heatmap": heatmap,
    }


@router.get("/continue-watching", response_model=list[ContinueWatchingItem])
async def continue_watching(
    limit: int = Query(default=6, ge=1, le=20),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(LessonProgress)
        .options(
            selectinload(LessonProgress.lesson)
            .selectinload(Lesson.course)
            .selectinload(Course.allowed_users)
        )
        .where(LessonProgress.user_id == current_user.id)
        .order_by(LessonProgress.last_watched_at.desc())
    )
    entries = res.scalars().all()

    items: list[ContinueWatchingItem] = []
    seen_courses: set[str] = set()
    for prog in entries:
        lesson = prog.lesson
        if (
            not lesson
            or lesson.is_hidden
            or not lesson.course
            or lesson.course.is_archived
            or not user_can_access_course(lesson.course, current_user)
        ):
            continue
        if lesson.course_id in seen_courses:
            continue
        seen_courses.add(lesson.course_id)
        pct = (
            100.0
            if prog.is_completed
            else round(min(100.0, (prog.position_seconds / lesson.duration_seconds) * 100), 1)
            if lesson.duration_seconds > 0
            else 0.0
        )
        items.append(
            ContinueWatchingItem(
                course_id=lesson.course_id,
                course_title=lesson.course.title,
                cover_url=_cover_url(lesson.course.cover_path),
                lesson_id=lesson.id,
                lesson_code=lesson.lesson_code,
                lesson_title=lesson.title,
                position_seconds=prog.position_seconds,
                duration_seconds=lesson.duration_seconds,
                progress_percent=pct,
                last_watched_at=prog.last_watched_at,
            )
        )
        if len(items) >= limit:
            break
    return items


@router.get("/search", response_model=SearchResultOut)
async def search_catalog(
    q: str = Query(min_length=1, max_length=120),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    term = q.strip().lower()
    progress_map = await _load_user_progress_map(db, current_user.id)

    res = await db.execute(
        select(Course)
        .options(
            selectinload(Course.lessons),
            selectinload(Course.tags),
            selectinload(Course.allowed_users),
        )
        .where(Course.is_archived == False)  # noqa: E712
    )
    all_courses = [c for c in res.scalars().all() if user_can_access_course(c, current_user)]

    matched_courses: list[CourseSummaryOut] = []
    matched_lessons: list[dict] = []

    for course in all_courses:
        if term in course.title.lower() or (course.description and term in course.description.lower()):
            matched_courses.append(_build_course_summary(course, progress_map))

        for lesson in course.lessons:
            if lesson.is_hidden:
                continue
            haystack = " ".join(
                filter(None, [lesson.lesson_code, lesson.title, lesson.description_caption])
            ).lower()
            if term in haystack:
                prog = progress_map.get(lesson.id)
                matched_lessons.append(
                    {
                        "lesson_id": lesson.id,
                        "course_id": course.id,
                        "course_title": course.title,
                        "lesson_code": lesson.lesson_code,
                        "title": lesson.title,
                        "duration_seconds": lesson.duration_seconds,
                        "is_completed": bool(prog and prog.is_completed),
                    }
                )

    return SearchResultOut(courses=matched_courses, lessons=matched_lessons[:40])


@router.post("/import-youtube/start", response_model=ImportJobStartResponse)
async def start_import_youtube_course(
    body: YouTubeImportRequest,
    _: User = Depends(require_admin),
):
    target_key = f"youtube:{body.playlist_url.strip()}"
    if import_job_manager.find_running_by_target(target_key):
        raise HTTPException(
            status_code=409,
            detail="Já existe uma importação em andamento para esta playlist.",
        )

    job = import_job_manager.create(
        source="youtube",
        initial_log="Iniciando importação da playlist do YouTube...",
        target_key=target_key,
    )

    async def _run() -> None:
        async with AsyncSessionLocal() as db:
            try:
                res = await import_or_sync_youtube_playlist(
                    db,
                    playlist_url=body.playlist_url,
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
                        f"Concluído: \"{res['title']}\" — {res['modules_created']} módulo(s) e "
                        f"{res['lessons_added']} aula(s)."
                    ),
                )
            except Exception as exc:
                await db.rollback()
                job.fail(str(exc))

    task = asyncio.create_task(_run())
    _bg_yt_import_tasks.add(task)
    task.add_done_callback(_bg_yt_import_tasks.discard)
    return ImportJobStartResponse(job_id=job.id)


@router.post("/import-youtube", response_model=ImportResultResponse)
async def import_youtube_course(
    body: YouTubeImportRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    try:
        res = await import_or_sync_youtube_playlist(
            db,
            playlist_url=body.playlist_url,
            custom_title=body.custom_title,
            description=body.description,
            is_restricted=body.is_restricted,
            allowed_user_ids=body.allowed_user_ids,
            target_course_id=body.target_course_id,
            module_title=body.module_title,
        )
        return ImportResultResponse(**res)
    except ValueError as exc:
        logger.warning("YouTube import validation error (%s): %s", body.playlist_url, exc)
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        logger.exception("YouTube import failed (%s)", body.playlist_url)
        raise HTTPException(status_code=400, detail=f"Erro ao importar playlist: {exc}") from exc


@router.post("/{course_id}/sync-youtube", response_model=ImportResultResponse)
async def sync_youtube_course(
    course_id: str,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    course = (await db.execute(select(Course).where(Course.id == course_id))).scalar_one_or_none()
    if not course or course.source_type != "youtube" or not course.youtube_playlist_id:
        raise HTTPException(status_code=404, detail="Curso do YouTube não encontrado")
    try:
        res = await import_or_sync_youtube_playlist(
            db,
            playlist_url=f"https://www.youtube.com/playlist?list={course.youtube_playlist_id}",
        )
        total_modules = res["modules_created"]
        total_lessons = res["lessons_added"]

        linked_mods = (
            await db.execute(
                select(Module).where(
                    Module.course_id == course.id,
                    Module.youtube_playlist_id.is_not(None),
                )
            )
        ).scalars().all()
        for mod in linked_mods:
            if not mod.youtube_playlist_id or mod.youtube_playlist_id == course.youtube_playlist_id:
                continue
            m_res = await import_or_sync_youtube_playlist(
                db,
                playlist_url=f"https://www.youtube.com/playlist?list={mod.youtube_playlist_id}",
                target_course_id=course.id,
                module_title=mod.title,
            )
            total_modules += m_res["modules_created"]
            total_lessons += m_res["lessons_added"]

        return ImportResultResponse(
            course_id=course.id,
            title=course.title,
            modules_created=total_modules,
            lessons_added=total_lessons,
            attachments_added=0,
            last_synced_message_id=res["last_synced_message_id"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Erro ao sincronizar playlist: {exc}") from exc


@router.get("", response_model=list[CourseSummaryOut])
async def list_courses(
    status_filter: Optional[str] = Query(default=None, alias="status"),
    priority_filter: Optional[str] = Query(default=None, alias="priority"),
    tag_id: Optional[str] = Query(default=None),
    include_archived: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Course)
        .options(
            selectinload(Course.lessons),
            selectinload(Course.tags),
            selectinload(Course.allowed_users),
        )
        .order_by(Course.created_at.desc())
    )
    if not (include_archived and current_user.role == "ADMIN"):
        stmt = stmt.where(Course.is_archived == False)  # noqa: E712
    res = await db.execute(stmt)
    courses = [c for c in res.scalars().all() if user_can_access_course(c, current_user)]
    progress_map = await _load_user_progress_map(db, current_user.id)
    priority_map = await _load_user_priority_map(db, current_user.id)

    summaries = [
        _build_course_summary(c, progress_map, priority=priority_map.get(c.id))
        for c in courses
    ]
    if status_filter in {"not_started", "in_progress", "completed"}:
        summaries = [s for s in summaries if s.status == status_filter]
    if priority_filter == "queued":
        summaries = [s for s in summaries if s.priority in PRIORITY_RANK]
    elif priority_filter in PRIORITY_RANK:
        summaries = [s for s in summaries if s.priority == priority_filter]
    if tag_id:
        summaries = [s for s in summaries if any(t.id == tag_id for t in s.tags)]

    # Sort prioritized courses first (high -> medium -> low -> unprioritized), preserving relative order
    summaries.sort(key=lambda s: PRIORITY_RANK.get(s.priority or "", 99))
    return summaries


@router.put("/{course_id}/priority")
async def set_course_priority(
    course_id: str,
    body: CoursePriorityRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    course = (
        await db.execute(
            select(Course)
            .options(selectinload(Course.allowed_users))
            .where(Course.id == course_id)
        )
    ).scalar_one_or_none()
    if not course or not user_can_access_course(course, current_user):
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    existing = (
        await db.execute(
            select(UserCoursePriority).where(
                UserCoursePriority.user_id == current_user.id,
                UserCoursePriority.course_id == course_id,
            )
        )
    ).scalar_one_or_none()

    if body.priority is None:
        if existing:
            await db.delete(existing)
    elif existing:
        existing.priority = body.priority
    else:
        db.add(UserCoursePriority(user_id=current_user.id, course_id=course_id, priority=body.priority))

    await db.commit()
    return {"course_id": course_id, "priority": body.priority}


@router.get("/{course_id}", response_model=CourseDetailOut)
async def get_course_detail(
    course_id: str,
    include_hidden: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if include_hidden and current_user.role != "ADMIN":
        include_hidden = False

    res = await db.execute(
        select(Course)
        .options(
            selectinload(Course.tags),
            selectinload(Course.allowed_users),
            selectinload(Course.modules)
            .selectinload(Module.lessons)
            .selectinload(Lesson.attachments),
            selectinload(Course.lessons).selectinload(Lesson.attachments),
        )
        .where(Course.id == course_id)
    )
    course = res.scalar_one_or_none()
    if not course or not user_can_access_course(course, current_user):
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    progress_map = await _load_user_progress_map(db, current_user.id)
    summary = _build_course_summary(course, progress_map, include_hidden=include_hidden)

    modules_out: list[ModuleOut] = []
    for mod in sorted(course.modules, key=lambda m: m.sort_order):
        mod_lessons = [
            l for l in sorted(mod.lessons, key=lambda x: x.sort_order) if include_hidden or not l.is_hidden
        ]
        lessons_out: list[LessonOut] = []
        mod_completed = 0
        mod_duration = 0

        for l in mod_lessons:
            prog = progress_map.get(l.id)
            if prog and prog.is_completed:
                mod_completed += 1
            mod_duration += l.duration_seconds
            lessons_out.append(
                LessonOut(
                    id=l.id,
                    course_id=l.course_id,
                    module_id=l.module_id,
                    telegram_message_id=l.telegram_message_id,
                    youtube_video_id=l.youtube_video_id,
                    lesson_code=l.lesson_code,
                    title=l.title,
                    description_caption=l.description_caption,
                    duration_seconds=l.duration_seconds,
                    file_size_bytes=l.file_size_bytes,
                    mime_type=l.mime_type,
                    file_name=l.file_name,
                    thumbnail_url=_cover_url(l.thumbnail_path),
                    sort_order=l.sort_order,
                    is_hidden=l.is_hidden,
                    is_cached_offline=l.is_cached_offline,
                    is_browser_playable=True if l.youtube_video_id else is_browser_playable(l.mime_type, l.file_name),
                    attachments=[AttachmentOut.model_validate(a) for a in l.attachments],
                    progress=ProgressOut(
                        position_seconds=prog.position_seconds if prog else 0,
                        is_completed=prog.is_completed if prog else False,
                        last_watched_at=prog.last_watched_at if prog else None,
                    ),
                )
            )

        modules_out.append(
            ModuleOut(
                id=mod.id,
                course_id=mod.course_id,
                title=mod.title,
                sort_order=mod.sort_order,
                total_lessons=len(lessons_out),
                completed_lessons=mod_completed,
                total_duration_seconds=mod_duration,
                lessons=lessons_out,
            )
        )

    return CourseDetailOut(**summary.model_dump(), modules=modules_out)


@router.patch("/{course_id}", response_model=CourseSummaryOut)
async def update_course(
    course_id: str,
    body: CourseUpdateRequest,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Course)
        .options(
            selectinload(Course.lessons),
            selectinload(Course.tags),
            selectinload(Course.allowed_users),
        )
        .where(Course.id == course_id)
    )
    course = res.scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    if body.title is not None:
        course.title = body.title.strip()
    if body.description is not None:
        course.description = body.description
    if body.is_archived is not None:
        course.is_archived = body.is_archived
    if body.is_restricted is not None:
        course.is_restricted = body.is_restricted
    if body.allowed_user_ids is not None:
        if body.allowed_user_ids:
            users_res = await db.execute(select(User).where(User.id.in_(body.allowed_user_ids)))
            course.allowed_users = list(users_res.scalars().all())
        else:
            course.allowed_users = []
    if body.tag_ids is not None:
        tags_res = await db.execute(select(Tag).where(Tag.id.in_(body.tag_ids)))
        course.tags = list(tags_res.scalars().all())

    await db.commit()
    await db.refresh(course)
    progress_map = await _load_user_progress_map(db, current_user.id)
    return _build_course_summary(course, progress_map)


ALLOWED_COVER_MIMES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}


@router.post("/{course_id}/cover", response_model=CourseSummaryOut)
async def upload_course_cover(
    course_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Course)
        .options(
            selectinload(Course.lessons),
            selectinload(Course.tags),
            selectinload(Course.allowed_users),
        )
        .where(Course.id == course_id)
    )
    course = res.scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    if (file.content_type or "").lower() not in ALLOWED_COVER_MIMES:
        raise HTTPException(
            status_code=400,
            detail="Formato inválido. Envie uma imagem JPG, PNG ou WebP.",
        )

    max_cover_bytes = 10 * 1024 * 1024
    data = await file.read(max_cover_bytes + 1)
    if not data or len(data) > max_cover_bytes:
        raise HTTPException(status_code=400, detail="A imagem deve ter no máximo 10 MB.")

    ext = _detect_image_ext(data)
    if not ext:
        raise HTTPException(
            status_code=400,
            detail="Arquivo inválido. Envie uma imagem JPG, PNG ou WebP válida.",
        )

    # Remove old cover file if it was a dedicated course cover
    if course.cover_path and course.cover_path.startswith(f"course_{course.id}"):
        (settings.thumbs_path / course.cover_path).unlink(missing_ok=True)

    filename = f"course_{course.id}_{uuid.uuid4().hex[:8]}{ext}"
    (settings.thumbs_path / filename).write_bytes(data)

    course.cover_path = filename
    await db.commit()
    await db.refresh(course)
    progress_map = await _load_user_progress_map(db, current_user.id)
    return _build_course_summary(course, progress_map)


def _validate_public_http_url(raw_url: str) -> str:
    parsed = urlparse(raw_url.strip())
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise HTTPException(status_code=400, detail="Informe uma URL válida (http:// ou https://).")
    try:
        infos = socket.getaddrinfo(parsed.hostname, None)
        for info in infos:
            ip = ipaddress.ip_address(info[4][0])
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_reserved
                or ip.is_multicast
            ):
                raise HTTPException(status_code=400, detail="URL não permitida.")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=400, detail="Não foi possível resolver o endereço da imagem.")
    return raw_url.strip()


def _detect_image_ext(data: bytes) -> Optional[str]:
    if len(data) < 12:
        return None
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return None


@router.post("/{course_id}/cover-url", response_model=CourseSummaryOut)
async def upload_course_cover_from_url(
    course_id: str,
    body: CourseCoverUrlRequest,
    current_user: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    course = (
        await db.execute(
            select(Course)
            .options(
                selectinload(Course.lessons),
                selectinload(Course.tags),
                selectinload(Course.allowed_users),
            )
            .where(Course.id == course_id)
        )
    ).scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    target_url = _validate_public_http_url(body.url)

    # Manually follow up to 3 redirects, re-validating every hop against SSRF and capping body size
    max_cover_bytes = 10 * 1024 * 1024
    data_chunks = bytearray()
    final_status: Optional[int] = None
    try:
        async with httpx.AsyncClient(follow_redirects=False, timeout=10.0) as client:
            for _ in range(4):
                async with client.stream(
                    "GET",
                    target_url,
                    headers={"User-Agent": "Mozilla/5.0 (compatible; Trilha/1.0)"},
                ) as resp:
                    final_status = resp.status_code
                    if resp.status_code in {301, 302, 303, 307, 308} and resp.headers.get("location"):
                        target_url = _validate_public_http_url(
                            urljoin(target_url, resp.headers["location"])
                        )
                        continue
                    if resp.status_code != 200:
                        break
                    data_chunks.clear()
                    async for chunk in resp.aiter_bytes(64 * 1024):
                        data_chunks.extend(chunk)
                        if len(data_chunks) > max_cover_bytes:
                            raise HTTPException(
                                status_code=400,
                                detail="A imagem deve ter no máximo 10 MB.",
                            )
                    break
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=400, detail="Não foi possível baixar a imagem desta URL.")

    if final_status != 200:
        code = final_status if final_status is not None else "erro"
        raise HTTPException(status_code=400, detail=f"A URL respondeu com status {code}.")

    data = bytes(data_chunks)
    if not data:
        raise HTTPException(status_code=400, detail="A URL retornou uma resposta vazia.")

    ext = _detect_image_ext(data)
    if not ext:
        raise HTTPException(
            status_code=400,
            detail="A URL não retornou uma imagem JPG, PNG ou WebP válida.",
        )

    if course.cover_path and course.cover_path.startswith(f"course_{course.id}"):
        (settings.thumbs_path / course.cover_path).unlink(missing_ok=True)

    filename = f"course_{course.id}_{uuid.uuid4().hex[:8]}{ext}"
    (settings.thumbs_path / filename).write_bytes(data)

    course.cover_path = filename
    await db.commit()
    await db.refresh(course)
    progress_map = await _load_user_progress_map(db, current_user.id)
    return _build_course_summary(course, progress_map)


@router.delete("/{course_id}/progress", status_code=status.HTTP_204_NO_CONTENT)
async def reset_course_progress(
    course_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    lesson_ids = (
        await db.execute(select(Lesson.id).where(Lesson.course_id == course_id))
    ).scalars().all()
    if lesson_ids:
        await db.execute(
            delete(LessonProgress).where(
                LessonProgress.user_id == current_user.id,
                LessonProgress.lesson_id.in_(lesson_ids),
            )
        )
        await db.commit()


@router.delete("/{course_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_course(
    course_id: str,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    course = (await db.execute(select(Course).where(Course.id == course_id))).scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=404, detail="Curso não encontrado")
    await db.delete(course)
    await db.commit()


@router.post("/{course_id}/modules", response_model=ModuleOut, status_code=status.HTTP_201_CREATED)
async def create_module(
    course_id: str,
    body: ModuleCreateRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    course = (await db.execute(select(Course).where(Course.id == course_id))).scalar_one_or_none()
    if not course:
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    existing_mods = (
        await db.execute(select(Module).where(Module.course_id == course_id))
    ).scalars().all()
    sort_order = body.sort_order if body.sort_order is not None else len(existing_mods)

    mod = Module(course_id=course_id, title=body.title.strip(), sort_order=sort_order)
    db.add(mod)
    await db.commit()
    await db.refresh(mod)
    return ModuleOut(id=mod.id, course_id=mod.course_id, title=mod.title, sort_order=mod.sort_order)


@router.patch("/modules/{module_id}", response_model=ModuleOut)
async def update_module(
    module_id: str,
    body: ModuleUpdateRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    mod = (await db.execute(select(Module).where(Module.id == module_id))).scalar_one_or_none()
    if not mod:
        raise HTTPException(status_code=404, detail="Módulo não encontrado")

    if body.title is not None:
        mod.title = body.title.strip()
    if body.sort_order is not None:
        mod.sort_order = body.sort_order

    await db.commit()
    await db.refresh(mod)
    return ModuleOut(id=mod.id, course_id=mod.course_id, title=mod.title, sort_order=mod.sort_order)


@router.delete("/modules/{module_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_module(
    module_id: str,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    mod = (await db.execute(select(Module).where(Module.id == module_id))).scalar_one_or_none()
    if not mod:
        raise HTTPException(status_code=404, detail="Módulo não encontrado")
    await db.execute(delete(Module).where(Module.id == module_id))
    await db.commit()
