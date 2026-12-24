"""JSON logging setup with run ID context for background execution."""

import contextvars
import json
import logging
import sys
from datetime import datetime, timezone
from typing import Any

current_run_id: contextvars.ContextVar[str] = contextvars.ContextVar(
    "bhed_run_id",
    default="-",
)


def set_run_id(run_id: str) -> contextvars.Token[str]:
    """Bind a run ID to logs in the current async context."""

    return current_run_id.set(run_id)


def reset_run_id(token: contextvars.Token[str]) -> None:
    """Restore the previous run ID context after background execution."""

    current_run_id.reset(token)


class RunContextFilter(logging.Filter):
    """Attach the current run ID to every log record."""

    def filter(self, record: logging.LogRecord) -> bool:
        if not hasattr(record, "run_id"):
            record.run_id = current_run_id.get()
        return True


class JsonLogFormatter(logging.Formatter):
    """Render log records as newline-delimited structured JSON."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "timestamp": datetime.fromtimestamp(
                record.created,
                tz=timezone.utc,
            ).isoformat().replace("+00:00", "Z"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "run_id": getattr(record, "run_id", "-"),
        }
        for key in (
            "event",
            "status",
            "provider",
            "model_id",
            "fallback_model_id",
            "reason",
        ):
            if hasattr(record, key):
                payload[key] = getattr(record, key)
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))


def configure_structured_logging() -> None:
    """Install one JSON stream handler without duplicating it on app reload."""

    root_logger = logging.getLogger()
    if any(getattr(handler, "_bhed_json_handler", False) for handler in root_logger.handlers):
        return
    handler = logging.StreamHandler(sys.stdout)
    handler._bhed_json_handler = True  # type: ignore[attr-defined]
    handler.addFilter(RunContextFilter())
    handler.setFormatter(JsonLogFormatter())
    root_logger.addHandler(handler)
    root_logger.setLevel(logging.INFO)
