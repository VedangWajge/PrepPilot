"""Which providers are on right now (spec 10.1, decision C1).

The Claude hand-off is always on. Gemini is on only when all of these hold: a key is stored, a model
name is set, the owner has recorded that they checked Google's current terms with the outcome "ok",
and Gemini is not paused after a quota limit. Nothing here calls Google.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.ai.provider import Provider
from app.ai_providers.gemini import GeminiProvider, Http, valid_model
from app.ai_providers.keystore import GeminiKey
from app.models import utcnow
from app.settings_store import get_setting, set_setting

MODEL = "gemini_model"
TERMS = "gemini_terms"
PAUSED_UNTIL = "gemini_unavailable_until"
ORDER = "ai_provider_order"
DEFAULT_PAUSE = timedelta(hours=24)  # when Google gives no reset time
ORDERS = (["gemini", "claude_handoff"], ["claude_handoff", "gemini"])


def _until(value: Any) -> datetime | None:
    try:
        parsed = datetime.fromisoformat(value) if isinstance(value, str) else None
    except ValueError:
        return None
    return parsed.replace(tzinfo=UTC) if parsed and parsed.tzinfo is None else parsed


def gemini_status(session: Session, key: GeminiKey, now: datetime | None = None) -> dict[str, Any]:
    now = now or utcnow()
    model = get_setting(session, MODEL)
    terms = get_setting(session, TERMS)
    paused = _until(get_setting(session, PAUSED_UNTIL))
    missing = []
    if not key.is_set():
        missing.append("a key")
    if not model:
        missing.append("a model name")
    if not (isinstance(terms, dict) and terms.get("outcome") == "ok"):
        missing.append("a record that you checked Google's terms and they were acceptable")
    paused_now = paused is not None and paused > now
    return {
        "key_set": key.is_set(), "model": model or None,
        "terms": terms if isinstance(terms, dict) else None,
        "missing": missing, "enabled": not missing,
        "paused_until": paused.isoformat() if paused_now and paused else None,
        "available": not missing and not paused_now,
        "order": get_setting(session, ORDER) or ORDERS[0],
    }


class Registry:
    def __init__(self, base: dict[str, Provider], key: GeminiKey, http: Http | None = None) -> None:
        self._base = base
        self.key = key
        self._http = http

    def providers(self, session: Session) -> dict[str, Provider]:
        found = dict(self._base)
        status = gemini_status(session, self.key)
        if status["available"] and "gemini" not in found:
            found["gemini"] = GeminiProvider(self.key.get, status["model"], http=self._http)
        order = [n for n in status["order"] if n in found]
        first = {n: found[n] for n in order}
        return {**first, **{n: p for n, p in found.items() if n not in first}}

    def paused(self, session: Session) -> dict[str, Any] | None:
        status = gemini_status(session, self.key)
        if status["enabled"] and status["paused_until"]:
            return {"name": "gemini", "label": GeminiProvider.label,
                    "reason": "Google's quota for today is used up.",
                    "until": status["paused_until"]}
        return None

    def pause_gemini(self, session: Session, retry_after: float | None) -> None:
        wait = timedelta(seconds=retry_after) if retry_after else DEFAULT_PAUSE
        set_setting(session, PAUSED_UNTIL, (utcnow() + wait).isoformat())


def set_model(session: Session, model: str | None) -> None:
    if model is not None and model != "" and not valid_model(model):
        raise ValueError("A model name has letters, digits, dots, dashes and underscores only.")
    set_setting(session, MODEL, model or None)
