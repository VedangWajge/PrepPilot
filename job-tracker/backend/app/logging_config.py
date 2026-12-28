"""Logging that never writes secrets (spec 12.2 T8). Logs carry IDs and counts only."""

from __future__ import annotations

import logging
import re

_PATTERNS = [
    re.compile(r"(?i)\b(token|secret|api[_-]?key|password|refresh_token|access_token|code)=[^&\s]+"),
    re.compile(r"(?i)\bBearer\s+[A-Za-z0-9._~+/=-]+"),
]


def redact(text: str, secrets: tuple[str, ...] = ()) -> str:
    for secret in secrets:
        if secret:
            text = text.replace(secret, "[redacted]")
    text = _PATTERNS[0].sub(lambda m: f"{m.group(1)}=[redacted]", text)
    return _PATTERNS[1].sub("Bearer [redacted]", text)


class RedactingFilter(logging.Filter):
    def __init__(self, *secrets: str) -> None:
        super().__init__()
        self._secrets = secrets

    def filter(self, record: logging.LogRecord) -> bool:
        record.msg = redact(record.getMessage(), self._secrets)
        record.args = None
        return True


def configure_logging(*secrets: str | None, level: int = logging.INFO) -> None:
    """Every handler hides each given secret (empty ones are skipped) wherever it appears."""
    logging.basicConfig(level=level, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    flt = RedactingFilter(*(s for s in secrets if s))
    for handler in logging.getLogger().handlers:
        handler.addFilter(flt)
    for name in ("uvicorn", "uvicorn.error", "uvicorn.access"):
        for handler in logging.getLogger(name).handlers:
            handler.addFilter(flt)
