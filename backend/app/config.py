from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Trilha"
    secret_key: str = "dev-secret-key-change-in-production"
    algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 24 * 7  # 7 days

    database_url: str = "sqlite+aiosqlite:///./data/app.db"
    postgres_host: str = ""
    postgres_port: int = 5432
    postgres_user: str = "postgres"
    postgres_password: str = ""
    postgres_db: str = "trilha"
    storage_dir: str = "./data/storage"
    telegram_session_dir: str = "./data/sessions"

    chunk_cache_max_gb: float = 5.0
    completion_threshold_percent: int = 90

    telegram_api_id: str = ""
    telegram_api_hash: str = ""

    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    enable_docs: bool = False

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def storage_path(self) -> Path:
        p = Path(self.storage_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def chunks_cache_path(self) -> Path:
        p = self.storage_path / "chunks"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def offline_path(self) -> Path:
        p = self.storage_path / "offline"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def thumbs_path(self) -> Path:
        p = self.storage_path / "thumbs"
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def session_path(self) -> Path:
        p = Path(self.telegram_session_dir)
        p.mkdir(parents=True, exist_ok=True)
        return p


settings = Settings()
