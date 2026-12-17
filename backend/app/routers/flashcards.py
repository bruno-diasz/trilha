from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth import get_current_user, user_can_access_course
from app.database import get_db
from app.models import Course, Flashcard, Lesson, User
from app.schemas import (
    FlashcardCreateRequest,
    FlashcardOut,
    FlashcardReviewRequest,
    FlashcardStatsOut,
    FlashcardUndoRequest,
    FlashcardUpdateRequest,
)

router = APIRouter(prefix="/api/flashcards", tags=["flashcards"])


def _to_out(card: Flashcard) -> FlashcardOut:
    return FlashcardOut(
        id=card.id,
        course_id=card.course_id,
        course_title=card.course.title if card.course else "",
        lesson_id=card.lesson_id,
        lesson_title=card.lesson.title if card.lesson else None,
        lesson_code=card.lesson.lesson_code if card.lesson else None,
        timestamp_seconds=card.timestamp_seconds,
        front=card.front,
        back=card.back,
        ease_factor=round(card.ease_factor, 2),
        interval_days=card.interval_days,
        repetitions=card.repetitions,
        due_at=card.due_at,
        last_reviewed_at=card.last_reviewed_at,
        created_at=card.created_at,
    )


def _apply_sm2(card: Flashcard, quality: int, now: datetime) -> None:
    """
    Simplified SM-2 spaced repetition update:
      1 = Errei (Again): reset reps, re-show in 10 minutes
      2 = Difícil (Hard): gentle interval bump, slight ease penalty
      3 = Bom (Good): standard SM-2 progression (1d -> 3d -> interval * ease)
      4 = Fácil (Easy): accelerated interval + ease bonus
    """
    ef = card.ease_factor or 2.5
    reps = card.repetitions or 0
    interval = card.interval_days or 0

    if quality == 1:
        card.repetitions = 0
        card.interval_days = 0
        card.ease_factor = max(1.3, ef - 0.2)
        card.due_at = now + timedelta(minutes=10)
    elif quality == 2:
        next_interval = 1 if interval == 0 else max(1, round(interval * 1.2))
        card.repetitions = max(1, reps)
        card.interval_days = next_interval
        card.ease_factor = max(1.3, ef - 0.15)
        card.due_at = now + timedelta(days=next_interval)
    elif quality == 3:
        if reps == 0:
            next_interval = 1
        elif reps == 1:
            next_interval = 3
        else:
            next_interval = max(1, round(interval * ef))
        card.repetitions = reps + 1
        card.interval_days = next_interval
        card.ease_factor = ef
        card.due_at = now + timedelta(days=next_interval)
    else:  # quality == 4 (Easy)
        if reps == 0:
            next_interval = 4
        else:
            next_interval = max(2, round(interval * ef * 1.3))
        card.repetitions = reps + 1
        card.interval_days = next_interval
        card.ease_factor = min(3.0, ef + 0.15)
        card.due_at = now + timedelta(days=next_interval)

    card.last_reviewed_at = now


@router.get("/stats", response_model=FlashcardStatsOut)
async def flashcard_stats(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    start_of_day = now.replace(hour=0, minute=0, second=0, microsecond=0)

    total = (
        await db.execute(select(func.count(Flashcard.id)).where(Flashcard.user_id == current_user.id))
    ).scalar_one()

    due = (
        await db.execute(
            select(func.count(Flashcard.id)).where(
                Flashcard.user_id == current_user.id,
                Flashcard.due_at <= now,
            )
        )
    ).scalar_one()

    reviewed_today = (
        await db.execute(
            select(func.count(Flashcard.id)).where(
                Flashcard.user_id == current_user.id,
                Flashcard.last_reviewed_at >= start_of_day,
            )
        )
    ).scalar_one()

    return FlashcardStatsOut(
        due_count=int(due),
        total_count=int(total),
        reviewed_today=int(reviewed_today),
    )


@router.get("", response_model=list[FlashcardOut])
async def list_flashcards(
    course_id: Optional[str] = Query(default=None),
    lesson_id: Optional[str] = Query(default=None),
    due_only: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(Flashcard)
        .options(selectinload(Flashcard.course), selectinload(Flashcard.lesson))
        .where(Flashcard.user_id == current_user.id)
    )
    if course_id:
        stmt = stmt.where(Flashcard.course_id == course_id)
    if lesson_id:
        stmt = stmt.where(Flashcard.lesson_id == lesson_id)
    if due_only:
        stmt = stmt.where(Flashcard.due_at <= datetime.now(timezone.utc))

    stmt = stmt.order_by(Flashcard.due_at.asc(), Flashcard.created_at.desc())
    cards = (await db.execute(stmt)).scalars().all()
    return [_to_out(c) for c in cards]


@router.post("", response_model=FlashcardOut, status_code=status.HTTP_201_CREATED)
async def create_flashcard(
    body: FlashcardCreateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    course = (
        await db.execute(
            select(Course)
            .options(selectinload(Course.allowed_users))
            .where(Course.id == body.course_id)
        )
    ).scalar_one_or_none()
    if not course or not user_can_access_course(course, current_user):
        raise HTTPException(status_code=404, detail="Curso não encontrado")

    lesson_id = body.lesson_id
    if lesson_id:
        lesson = (
            await db.execute(
                select(Lesson).where(Lesson.id == lesson_id, Lesson.course_id == body.course_id)
            )
        ).scalar_one_or_none()
        if not lesson:
            raise HTTPException(status_code=404, detail="Aula não encontrada")

    card = Flashcard(
        user_id=current_user.id,
        course_id=body.course_id,
        lesson_id=lesson_id,
        timestamp_seconds=body.timestamp_seconds,
        front=body.front.strip(),
        back=body.back.strip(),
    )
    db.add(card)
    await db.commit()

    loaded = (
        await db.execute(
            select(Flashcard)
            .options(selectinload(Flashcard.course), selectinload(Flashcard.lesson))
            .where(Flashcard.id == card.id)
        )
    ).scalar_one()
    return _to_out(loaded)


@router.patch("/{card_id}", response_model=FlashcardOut)
async def update_flashcard(
    card_id: str,
    body: FlashcardUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    card = (
        await db.execute(
            select(Flashcard)
            .options(selectinload(Flashcard.course), selectinload(Flashcard.lesson))
            .where(Flashcard.id == card_id, Flashcard.user_id == current_user.id)
        )
    ).scalar_one_or_none()
    if not card:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado")

    if body.front is not None:
        card.front = body.front.strip()
    if body.back is not None:
        card.back = body.back.strip()

    await db.commit()
    await db.refresh(card)
    return _to_out(card)


@router.post("/{card_id}/review", response_model=FlashcardOut)
async def review_flashcard(
    card_id: str,
    body: FlashcardReviewRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    card = (
        await db.execute(
            select(Flashcard)
            .options(selectinload(Flashcard.course), selectinload(Flashcard.lesson))
            .where(Flashcard.id == card_id, Flashcard.user_id == current_user.id)
        )
    ).scalar_one_or_none()
    if not card:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado")

    _apply_sm2(card, body.quality, datetime.now(timezone.utc))
    await db.commit()
    await db.refresh(card)
    return _to_out(card)


@router.post("/{card_id}/undo", response_model=FlashcardOut)
async def undo_flashcard_review(
    card_id: str,
    body: FlashcardUndoRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    card = (
        await db.execute(
            select(Flashcard)
            .options(selectinload(Flashcard.course), selectinload(Flashcard.lesson))
            .where(Flashcard.id == card_id, Flashcard.user_id == current_user.id)
        )
    ).scalar_one_or_none()
    if not card:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado")

    card.ease_factor = body.ease_factor
    card.interval_days = body.interval_days
    card.repetitions = body.repetitions
    card.due_at = body.due_at
    card.last_reviewed_at = body.last_reviewed_at
    await db.commit()
    await db.refresh(card)
    return _to_out(card)


@router.delete("/{card_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_flashcard(
    card_id: str,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    card = (
        await db.execute(
            select(Flashcard).where(Flashcard.id == card_id, Flashcard.user_id == current_user.id)
        )
    ).scalar_one_or_none()
    if not card:
        raise HTTPException(status_code=404, detail="Flashcard não encontrado")

    await db.delete(card)
    await db.commit()
