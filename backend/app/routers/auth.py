from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import (
    SESSION_COOKIE_NAME,
    clear_session_cookie,
    create_access_token,
    get_current_user,
    hash_password,
    require_admin,
    set_session_cookie,
    verify_password,
)
from app.database import get_db
from app.models import Course, Lesson, LessonProgress, User
from app.schemas import (
    ChangePasswordRequest,
    LoginRequest,
    PresenceHeartbeatRequest,
    RegisterRequest,
    SetupStatusResponse,
    TokenResponse,
    UserActivityOut,
    UserCourseProgressOut,
    UserOut,
    UserUpdateRequest,
)
from app.services.presence import presence_manager
from app.services.rate_limit import (
    get_client_ip,
    login_fail_limiter,
    login_request_limiter,
    setup_request_limiter,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.get("/setup-status", response_model=SetupStatusResponse)
async def setup_status(db: AsyncSession = Depends(get_db)):
    count = (await db.execute(select(func.count(User.id)))).scalar_one()
    return SetupStatusResponse(needs_setup=count == 0, user_count=count)


@router.post("/setup", response_model=TokenResponse)
async def initial_setup(
    body: RegisterRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Creates the very first ADMIN user when the database is empty."""
    client_ip = get_client_ip(request)
    retry_after = setup_request_limiter.record(client_ip)
    if retry_after > 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Muitas requisições. Aguarde alguns instantes e tente novamente.",
            headers={"Retry-After": str(retry_after)},
        )

    count = (await db.execute(select(func.count(User.id)))).scalar_one()
    if count > 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="O sistema já foi inicializado. Faça login com uma conta existente.",
        )

    user = User(
        name=body.name.strip(),
        username=body.username.lower().strip(),
        password_hash=hash_password(body.password),
        role="ADMIN",
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    user.last_seen_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user.id, user.role)
    set_session_cookie(response, request, token)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenResponse)
async def login(
    body: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    client_ip = get_client_ip(request)
    req_retry = login_request_limiter.record(client_ip)
    fail_retry = login_fail_limiter.check(client_ip)
    retry_after = max(req_retry, fail_retry)
    if retry_after > 0:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Muitas tentativas de login. Aguarde alguns minutos e tente novamente.",
            headers={"Retry-After": str(retry_after)},
        )

    result = await db.execute(select(User).where(User.username == body.username.lower().strip()))
    user = result.scalar_one_or_none()
    if not user:
        login_fail_limiter.record(client_ip)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário ou senha incorretos",
        )

    if user.is_blocked:
        login_fail_limiter.record(client_ip)
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Conta bloqueada. Peça ao administrador para liberar o acesso.",
        )

    if not verify_password(body.password, user.password_hash):
        login_fail_limiter.record(client_ip)
        can_be_blocked = True
        if user.role == "ADMIN":
            admin_count = (
                await db.execute(
                    select(func.count(User.id)).where(
                        User.role == "ADMIN", User.is_blocked == False  # noqa: E712
                    )
                )
            ).scalar_one()
            can_be_blocked = admin_count > 1

        if can_be_blocked:
            user.failed_login_attempts = (user.failed_login_attempts or 0) + 1
            if user.failed_login_attempts >= 3:
                user.is_blocked = True
                await db.commit()
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Conta bloqueada após 3 tentativas incorretas. Peça ao administrador para liberar.",
                )

            await db.commit()
            remaining = max(0, 3 - user.failed_login_attempts)
            msg = (
                f"Usuário ou senha incorretos ({remaining} tentativa(s) restante(s))"
                if remaining > 0
                else "Usuário ou senha incorretos"
            )
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=msg)

        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuário ou senha incorretos",
        )

    login_fail_limiter.reset(client_ip)
    user.failed_login_attempts = 0
    user.last_seen_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(user.id, user.role)
    set_session_cookie(response, request, token)
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(request: Request, response: Response):
    clear_session_cookie(response, request)


@router.get("/me", response_model=UserOut)
async def me(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
):
    if not request.cookies.get(SESSION_COOKIE_NAME):
        auth_header = request.headers.get("authorization", "")
        if auth_header.lower().startswith("bearer "):
            set_session_cookie(response, request, auth_header.split(" ", 1)[1].strip())
    return UserOut.model_validate(current_user)


@router.post("/change-password", response_model=UserOut)
async def change_own_password(
    body: ChangePasswordRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not current_user.must_change_password:
        if not body.current_password or not verify_password(
            body.current_password, current_user.password_hash
        ):
            raise HTTPException(status_code=400, detail="Senha atual incorreta")

    if verify_password(body.new_password, current_user.password_hash):
        raise HTTPException(
            status_code=400, detail="A nova senha deve ser diferente da senha atual"
        )

    current_user.password_hash = hash_password(body.new_password)
    current_user.must_change_password = False
    current_user.failed_login_attempts = 0
    await db.commit()
    await db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/presence", status_code=status.HTTP_204_NO_CONTENT)
async def update_presence(
    body: PresenceHeartbeatRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    should_touch_db = presence_manager.heartbeat(
        current_user.id,
        page=body.page,
        course_id=body.course_id,
        course_title=body.course_title,
        lesson_id=body.lesson_id,
        lesson_title=body.lesson_title,
        lesson_code=body.lesson_code,
        position_seconds=body.position_seconds,
        is_playing=body.is_playing,
    )
    if should_touch_db:
        current_user.last_seen_at = datetime.now(timezone.utc)
        await db.commit()


@router.delete("/presence", status_code=status.HTTP_204_NO_CONTENT)
async def clear_presence(current_user: User = Depends(get_current_user)):
    presence_manager.clear(current_user.id)


@router.get("/users", response_model=list[UserOut])
async def list_users(
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(User).order_by(User.created_at.asc()))
    users = result.scalars().all()

    total_lessons = (
        await db.execute(
            select(func.count(Lesson.id))
            .join(Course, Lesson.course_id == Course.id)
            .where(Course.is_archived == False, Lesson.is_hidden == False)  # noqa: E712
        )
    ).scalar_one()

    completed_rows = (
        await db.execute(
            select(LessonProgress.user_id, func.count(LessonProgress.id))
            .join(Lesson, LessonProgress.lesson_id == Lesson.id)
            .join(Course, Lesson.course_id == Course.id)
            .where(
                LessonProgress.is_completed == True,  # noqa: E712
                Course.is_archived == False,  # noqa: E712
                Lesson.is_hidden == False,  # noqa: E712
            )
            .group_by(LessonProgress.user_id)
        )
    ).all()
    completed_map = {row[0]: int(row[1]) for row in completed_rows}

    out: list[UserOut] = []
    for u in users:
        completed = completed_map.get(u.id, 0)
        pct = round((completed / total_lessons) * 100, 1) if total_lessons > 0 else 0.0
        active_presence = presence_manager.get_active(u.id)
        activity_out = (
            UserActivityOut(
                page=active_presence.page,
                course_id=active_presence.course_id,
                course_title=active_presence.course_title,
                lesson_id=active_presence.lesson_id,
                lesson_title=active_presence.lesson_title,
                lesson_code=active_presence.lesson_code,
                position_seconds=active_presence.position_seconds,
                is_playing=active_presence.is_playing,
            )
            if active_presence is not None
            else None
        )
        out.append(
            UserOut(
                id=u.id,
                name=u.name,
                username=u.username,
                role=u.role,
                is_blocked=bool(u.is_blocked),
                must_change_password=bool(u.must_change_password),
                failed_login_attempts=int(u.failed_login_attempts or 0),
                created_at=u.created_at,
                last_seen_at=u.last_seen_at,
                is_online=active_presence is not None,
                current_activity=activity_out,
                completed_lessons=completed,
                total_lessons=total_lessons,
                progress_percent=pct,
            )
        )
    return out


@router.get("/users/{user_id}/progress", response_model=list[UserCourseProgressOut])
async def get_user_courses_progress(
    user_id: str,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    target_user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not target_user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")

    rows = (
        await db.execute(
            select(
                Course.id.label("course_id"),
                Course.title.label("title"),
                func.count(Lesson.id).label("total_lessons"),
                func.coalesce(
                    func.sum(case((LessonProgress.is_completed == True, 1), else_=0)),  # noqa: E712
                    0,
                ).label("completed_lessons"),
                func.coalesce(
                    func.sum(
                        case(
                            (
                                or_(
                                    LessonProgress.is_completed == True,  # noqa: E712
                                    LessonProgress.position_seconds > 0,
                                ),
                                1,
                            ),
                            else_=0,
                        )
                    ),
                    0,
                ).label("started_lessons"),
                func.max(
                    func.coalesce(LessonProgress.last_watched_at, LessonProgress.completed_at)
                ).label("last_watched_at"),
            )
            .select_from(Course)
            .join(Lesson, and_(Lesson.course_id == Course.id, Lesson.is_hidden == False))  # noqa: E712
            .outerjoin(
                LessonProgress,
                and_(
                    LessonProgress.lesson_id == Lesson.id,
                    LessonProgress.user_id == user_id,
                ),
            )
            .where(Course.is_archived == False)  # noqa: E712
            .group_by(Course.id, Course.title)
        )
    ).all()

    items: list[UserCourseProgressOut] = []
    for row in rows:
        total = int(row.total_lessons or 0)
        completed = int(row.completed_lessons or 0)
        any_started = int(row.started_lessons or 0) > 0

        pct = round((completed / total) * 100, 1) if total > 0 else 0.0
        if total > 0 and completed == total:
            c_status = "completed"
        elif any_started or completed > 0:
            c_status = "in_progress"
        else:
            continue

        items.append(
            UserCourseProgressOut(
                course_id=row.course_id,
                title=row.title,
                status=c_status,
                completed_lessons=completed,
                total_lessons=total,
                progress_percent=pct,
                last_watched_at=row.last_watched_at,
            )
        )

    status_order = {"in_progress": 0, "completed": 1}
    items.sort(key=lambda x: (status_order.get(x.status, 9), -x.progress_percent, x.title.lower()))
    return items


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user(
    body: RegisterRequest,
    _: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    username = body.username.lower().strip()
    existing = (await db.execute(select(User).where(User.username == username))).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=400, detail="Já existe um usuário com esse nome de usuário")

    user = User(
        name=body.name.strip(),
        username=username,
        password_hash=hash_password(body.password),
        role=body.role,
        must_change_password=True,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return UserOut.model_validate(user)


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(
    user_id: str,
    body: UserUpdateRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")

    if body.username is not None:
        new_username = body.username.lower().strip()
        if new_username != user.username:
            existing = (
                await db.execute(select(User).where(User.username == new_username))
            ).scalar_one_or_none()
            if existing:
                raise HTTPException(
                    status_code=400, detail="Já existe um usuário com esse nome de usuário"
                )
            user.username = new_username

    if body.name is not None:
        user.name = body.name.strip()

    if body.role is not None and body.role != user.role:
        if user.id == admin.id and body.role != "ADMIN":
            admin_count = (
                await db.execute(select(func.count(User.id)).where(User.role == "ADMIN"))
            ).scalar_one()
            if admin_count <= 1:
                raise HTTPException(
                    status_code=400,
                    detail="Não é possível remover o papel de admin da única conta administradora",
                )
        user.role = body.role

    if body.password is not None:
        user.password_hash = hash_password(body.password)
        user.failed_login_attempts = 0
        if user.id != admin.id:
            user.must_change_password = True

    if body.is_blocked is not None:
        if body.is_blocked and user.id == admin.id:
            raise HTTPException(status_code=400, detail="Você não pode bloquear a própria conta")
        user.is_blocked = body.is_blocked
        if not body.is_blocked:
            user.failed_login_attempts = 0

    await db.commit()
    await db.refresh(user)
    return UserOut.model_validate(user)


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user(
    user_id: str,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Você não pode excluir a própria conta")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado")

    await db.delete(user)
    await db.commit()
