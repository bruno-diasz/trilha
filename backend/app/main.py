import asyncio
from contextlib import asynccontextmanager
import gzip
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.database import init_db
from app.routers import admin, auth, courses, flashcards, lessons, telegram
from app.services.telegram_client import telegram_manager

logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.secret_key == "dev-secret-key-change-in-production":
        logger.warning(
            "SECURITY WARNING: Using default dev SECRET_KEY! Set a strong random SECRET_KEY in .env before deploying."
        )
    await init_db()
    yield
    await telegram_manager.disconnect()


app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    lifespan=lifespan,
    docs_url="/docs" if settings.enable_docs else None,
    redoc_url="/redoc" if settings.enable_docs else None,
    openapi_url="/openapi.json" if settings.enable_docs else None,
)

class JsonGZipMiddleware:
    """Compress buffered JSON responses (>= minimum_size) without touching video streams or binary files."""

    def __init__(self, app, minimum_size: int = 1024, compresslevel: int = 5):
        self.app = app
        self.minimum_size = minimum_size
        self.compresslevel = compresslevel

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        accept_encoding = ""
        for k, v in scope.get("headers", []):
            if k == b"accept-encoding":
                accept_encoding = v.decode("latin1").lower()
                break
        if "gzip" not in accept_encoding:
            await self.app(scope, receive, send)
            return

        initial_message = None
        should_compress = False

        async def send_wrapper(message):
            nonlocal initial_message, should_compress
            msg_type = message["type"]
            if msg_type == "http.response.start":
                headers = message.get("headers", [])
                content_type = ""
                has_encoding = False
                has_range = False
                for k, v in headers:
                    kl = k.lower()
                    if kl == b"content-type":
                        content_type = v.decode("latin1").lower()
                    elif kl == b"content-encoding":
                        has_encoding = True
                    elif kl == b"content-range":
                        has_range = True
                if (
                    message.get("status") == 200
                    and content_type.startswith("application/json")
                    and not has_encoding
                    and not has_range
                ):
                    initial_message = message
                    should_compress = True
                    return
                await send(message)
                return

            if msg_type == "http.response.body" and should_compress:
                body = message.get("body", b"")
                more_body = message.get("more_body", False)
                if not more_body and len(body) >= self.minimum_size:
                    if len(body) > 131072:
                        compressed = await asyncio.to_thread(gzip.compress, body, self.compresslevel)
                    else:
                        compressed = gzip.compress(body, compresslevel=self.compresslevel)
                    raw_headers = [
                        (k, v)
                        for k, v in initial_message.get("headers", [])
                        if k.lower() != b"content-length"
                    ]
                    vary_updated = False
                    final_headers = []
                    for k, v in raw_headers:
                        if k.lower() == b"vary":
                            val = v.decode("latin1")
                            if "accept-encoding" not in val.lower():
                                v = f"{val}, Accept-Encoding".encode("latin1")
                            vary_updated = True
                        final_headers.append((k, v))
                    if not vary_updated:
                        final_headers.append((b"vary", b"Accept-Encoding"))
                    final_headers.append((b"content-encoding", b"gzip"))
                    final_headers.append((b"content-length", str(len(compressed)).encode("latin1")))
                    initial_message["headers"] = final_headers
                    await send(initial_message)
                    await send({"type": "http.response.body", "body": compressed, "more_body": False})
                else:
                    should_compress = False
                    await send(initial_message)
                    await send(message)
                return

            await send(message)

        await self.app(scope, receive, send_wrapper)


app.add_middleware(JsonGZipMiddleware, minimum_size=1024, compresslevel=5)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    return response

app.include_router(auth.router)
app.include_router(telegram.router)
app.include_router(courses.router)
app.include_router(lessons.router)
app.include_router(flashcards.router)
app.include_router(admin.router)


@app.get("/api/health")
async def health():
    return {"status": "ok", "app": settings.app_name}
