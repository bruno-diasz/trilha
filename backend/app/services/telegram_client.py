import asyncio
import logging
import time
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from telethon import TelegramClient
from telethon.errors import SessionPasswordNeededError
from telethon.tl.types import Channel, Chat

from app.config import settings
from app.models import TelegramConfig

logger = logging.getLogger(__name__)

# Official Telegram IPv4 DC addresses (with alternates for ISPs where a specific IP times out)
DC_FALLBACK_IPS: dict[int, list[str]] = {
    1: ["149.154.175.50", "149.154.175.51", "149.154.175.55", "149.154.175.53"],
    2: ["149.154.167.51", "149.154.167.50"],
    3: ["149.154.175.100"],
    4: ["149.154.167.91", "149.154.167.92"],
    5: ["91.108.56.130", "91.108.56.149"],
}


async def _can_reach(host: str, port: int, timeout: float = 2.5) -> bool:
    try:
        _, writer = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=timeout)
        writer.close()
        try:
            await writer.wait_closed()
        except Exception:
            pass
        return True
    except Exception:
        return False


class TelegramManager:
    """
    Manages the single Admin MTProto Telethon session with concurrency control
    and a lightweight message cache for fast HTTP Range video streaming.
    """

    def __init__(self) -> None:
        self._client: Optional[TelegramClient] = None
        self._api_id: Optional[int] = None
        self._api_hash: Optional[str] = None
        self._phone_code_hashes: dict[str, str] = {}
        self._lock = asyncio.Lock()
        self.stream_semaphore = asyncio.Semaphore(4)
        # Cache: (chat_id, message_id) -> (expires_at, telethon_message)
        self._message_cache: dict[tuple[int, int], tuple[float, Any]] = {}

    @property
    def session_file(self) -> str:
        return str(settings.session_path / "admin_user")

    async def load_credentials(self, db: AsyncSession) -> tuple[Optional[int], Optional[str]]:
        result = await db.execute(select(TelegramConfig).where(TelegramConfig.id == 1))
        cfg = result.scalar_one_or_none()
        if cfg and cfg.api_id and cfg.api_hash:
            return cfg.api_id, cfg.api_hash
        if settings.telegram_api_id and settings.telegram_api_hash:
            try:
                return int(settings.telegram_api_id), settings.telegram_api_hash
            except ValueError:
                return None, None
        return None, None

    async def _ensure_reachable_dc(self, client: TelegramClient) -> None:
        dc_id = getattr(client.session, "dc_id", None)
        server_address = getattr(client.session, "server_address", None)
        port = getattr(client.session, "port", 443) or 443

        if server_address and await _can_reach(server_address, port):
            return

        candidates = DC_FALLBACK_IPS.get(dc_id or 2, [])
        for ip in candidates:
            if ip == server_address:
                continue
            if await _can_reach(ip, 443):
                logger.warning(
                    "Telegram DC%s IP %s unreachable; switching to %s",
                    dc_id,
                    server_address,
                    ip,
                )
                client.session.set_dc(dc_id or 2, ip, 443)
                client.session.save()
                return

    async def get_client(self, db: AsyncSession) -> TelegramClient:
        async with self._lock:
            api_id, api_hash = await self.load_credentials(db)
            if not api_id or not api_hash:
                raise RuntimeError("API ID e API Hash do Telegram não configurados.")

            if (
                self._client is None
                or self._api_id != api_id
                or self._api_hash != api_hash
            ):
                if self._client is not None:
                    try:
                        await self._client.disconnect()
                    except Exception:
                        pass
                self._api_id = api_id
                self._api_hash = api_hash
                self._client = TelegramClient(
                    self.session_file,
                    api_id,
                    api_hash,
                    use_ipv6=False,
                    connection_retries=3,
                    timeout=10,
                )

            if not self._client.is_connected():
                await self._ensure_reachable_dc(self._client)
                await self._client.connect()

            return self._client

    async def get_status(self, db: AsyncSession) -> dict:
        api_id, api_hash = await self.load_credentials(db)
        configured = bool(api_id and api_hash)
        if not configured:
            return {
                "configured": False,
                "connected": False,
                "api_id_set": False,
                "phone": None,
                "connected_name": None,
                "connected_username": None,
            }

        try:
            client = await self.get_client(db)
            authorized = await client.is_user_authorized()
            if authorized:
                me = await client.get_me()
                full_name = " ".join(filter(None, [me.first_name, me.last_name])).strip()
                return {
                    "configured": True,
                    "connected": True,
                    "api_id_set": True,
                    "phone": getattr(me, "phone", None),
                    "connected_name": full_name or None,
                    "connected_username": getattr(me, "username", None),
                }
        except Exception:
            pass

        result = await db.execute(select(TelegramConfig).where(TelegramConfig.id == 1))
        cfg = result.scalar_one_or_none()
        return {
            "configured": True,
            "connected": False,
            "api_id_set": True,
            "phone": cfg.phone if cfg else None,
            "connected_name": None,
            "connected_username": None,
        }

    async def send_code(self, db: AsyncSession, phone: str) -> None:
        client = await self.get_client(db)
        try:
            sent = await client.send_code_request(phone)
        except (TimeoutError, OSError):
            # A DC migration (e.g. PHONE_MIGRATE_1) may have switched to an unreachable IP
            try:
                await client.disconnect()
            except Exception:
                pass
            await self._ensure_reachable_dc(client)
            await client.connect()
            sent = await client.send_code_request(phone)
        self._phone_code_hashes[phone] = sent.phone_code_hash

    async def verify_code(
        self,
        db: AsyncSession,
        phone: str,
        code: str,
        password: Optional[str] = None,
    ) -> dict:
        client = await self.get_client(db)
        phone_code_hash = self._phone_code_hashes.get(phone)

        try:
            await client.sign_in(phone=phone, code=code, phone_code_hash=phone_code_hash)
        except SessionPasswordNeededError:
            if not password:
                raise ValueError("2FA_REQUIRED")
            await client.sign_in(password=password)

        me = await client.get_me()
        full_name = " ".join(filter(None, [me.first_name, me.last_name])).strip()

        result = await db.execute(select(TelegramConfig).where(TelegramConfig.id == 1))
        cfg = result.scalar_one_or_none()
        if cfg:
            cfg.phone = phone
            cfg.connected_name = full_name
            cfg.connected_username = getattr(me, "username", None)
            await db.commit()

        return {
            "connected_name": full_name,
            "connected_username": getattr(me, "username", None),
        }

    async def logout(self, db: AsyncSession) -> None:
        try:
            client = await self.get_client(db)
            if await client.is_user_authorized():
                await client.log_out()
            await client.disconnect()
        except Exception:
            pass
        self._client = None
        self._message_cache.clear()

    async def list_dialogs(self, db: AsyncSession) -> list[dict]:
        client = await self.get_client(db)
        if not await client.is_user_authorized():
            raise RuntimeError("Conta do Telegram não conectada.")

        dialogs = []
        async for dialog in client.iter_dialogs():
            entity = dialog.entity
            if isinstance(entity, Channel):
                chat_type = "supergroup" if entity.megagroup else "channel"
            elif isinstance(entity, Chat):
                chat_type = "group"
            else:
                continue  # Skip private user DMs

            dialogs.append(
                {
                    "chat_id": dialog.id,
                    "title": dialog.name or "Sem nome",
                    "chat_type": chat_type,
                    "username": getattr(entity, "username", None),
                }
            )
        return dialogs

    async def get_message_cached(self, db: AsyncSession, chat_id: int, message_id: int) -> Any:
        key = (chat_id, message_id)
        now = time.monotonic()
        cached = self._message_cache.get(key)
        if cached and cached[0] > now:
            return cached[1]

        client = await self.get_client(db)
        if not await client.is_user_authorized():
            raise RuntimeError("Conta do Telegram não conectada.")

        msg = await client.get_messages(chat_id, ids=message_id)
        if not msg:
            raise ValueError("Mensagem não encontrada no Telegram.")

        # Cache for 10 minutes (file references expire periodically)
        self._message_cache[key] = (now + 600, msg)
        if len(self._message_cache) > 200:
            # Prune expired entries
            self._message_cache = {k: v for k, v in self._message_cache.items() if v[0] > now}
        return msg

    async def disconnect(self) -> None:
        if self._client is not None:
            try:
                await self._client.disconnect()
            except Exception:
                pass
            self._client = None


telegram_manager = TelegramManager()
