from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import init_db
from app.routers import admin, auth, courses, flashcards, lessons, telegram
from app.services.telegram_client import telegram_manager


@asynccontextmanager
async def lifespan(_: FastAPI):
    await init_db()
    yield
    await telegram_manager.disconnect()


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(telegram.router)
app.include_router(courses.router)
app.include_router(lessons.router)
app.include_router(flashcards.router)
app.include_router(admin.router)


@app.get("/api/health")
async def health():
    return {"status": "ok", "app": settings.app_name}
