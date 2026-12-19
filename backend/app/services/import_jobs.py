from dataclasses import dataclass, field
from datetime import datetime, timezone
import time
from typing import Any, Callable, Optional
import uuid

JOB_TTL_SECONDS = 1800.0  # 30 minutes

ProgressCallback = Callable[[int, str, Optional[str], str], None]


@dataclass
class ImportJob:
    id: str
    source: str  # "telegram" | "youtube"
    status: str = "running"  # "running" | "completed" | "error"
    percent: int = 0
    stage: str = "Iniciando importação..."
    logs: list[dict[str, str]] = field(default_factory=list)
    result: Optional[dict[str, Any]] = None
    error: Optional[str] = None
    target_key: Optional[str] = None
    created_at: float = field(default_factory=time.time)
    updated_at: float = field(default_factory=time.time)

    def add_log(self, message: str, level: str = "info") -> None:
        self.logs.append(
            {
                "ts": datetime.now(timezone.utc).strftime("%H:%M:%S"),
                "level": level,
                "message": message,
            }
        )
        if len(self.logs) > 200:
            self.logs = self.logs[-200:]
        self.updated_at = time.time()

    def update(
        self,
        percent: int,
        stage: str,
        log_message: Optional[str] = None,
        level: str = "info",
    ) -> None:
        self.percent = max(0, min(100, int(percent)))
        self.stage = stage
        self.updated_at = time.time()
        if log_message:
            self.add_log(log_message, level=level)

    def complete(self, result: dict[str, Any], message: Optional[str] = None) -> None:
        self.status = "completed"
        self.percent = 100
        self.stage = "Importação concluída"
        self.result = result
        if message:
            self.add_log(message, level="ok")
        self.updated_at = time.time()

    def fail(self, error_message: str) -> None:
        self.status = "error"
        self.stage = "Falha na importação"
        self.error = error_message
        self.add_log(error_message, level="error")
        self.updated_at = time.time()

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "source": self.source,
            "status": self.status,
            "percent": self.percent,
            "stage": self.stage,
            "logs": self.logs,
            "result": self.result,
            "error": self.error,
        }


class ImportJobManager:
    def __init__(self) -> None:
        self._jobs: dict[str, ImportJob] = {}

    def _prune(self) -> None:
        now = time.time()
        expired = [
            jid
            for jid, job in self._jobs.items()
            if job.status != "running" and (now - job.updated_at) > JOB_TTL_SECONDS
        ]
        for jid in expired:
            self._jobs.pop(jid, None)

    def create(
        self,
        source: str,
        initial_log: Optional[str] = None,
        target_key: Optional[str] = None,
    ) -> ImportJob:
        self._prune()
        job = ImportJob(id=str(uuid.uuid4()), source=source, target_key=target_key)
        if initial_log:
            job.add_log(initial_log, level="info")
        self._jobs[job.id] = job
        return job

    def get(self, job_id: str) -> Optional[ImportJob]:
        self._prune()
        return self._jobs.get(job_id)

    def list_running(self) -> list[ImportJob]:
        self._prune()
        running = [job for job in self._jobs.values() if job.status == "running"]
        running.sort(key=lambda j: j.created_at, reverse=True)
        return running

    def find_running_by_target(self, target_key: str) -> Optional[ImportJob]:
        self._prune()
        for job in self._jobs.values():
            if job.status == "running" and job.target_key == target_key:
                return job
        return None


import_job_manager = ImportJobManager()
