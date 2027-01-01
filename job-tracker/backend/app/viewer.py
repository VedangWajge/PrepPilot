"""What a view-only guest may see (decision C12).

A viewer is an invited Google account (PREPPILOT_VIEWER_EMAILS). The server, not the page, limits
them: only the GET requests in `allowed()` get through (app/security.py), and the answers below are
trimmed so that contacts, message text and the owner's Google details never reach them.
"""

from __future__ import annotations

import re
from typing import Any

from starlette.requests import Request

VIEWER_API = re.compile(r"^/api/(dashboard|applications(/[^/]+)?|system/status)$")


def is_viewer(request: Request) -> bool:
    return getattr(request.state, "role", None) == "viewer"


def allowed(method: str, path: str) -> bool:
    """A viewer may only read the dashboard, the applications and the bare system status."""
    return method in ("GET", "HEAD") and VIEWER_API.match(path) is not None


def system_status(owner_status: dict[str, Any], viewing: str | None = None) -> dict[str, Any]:
    """No Google account, sync history, backups or settings: only what the page needs. When the
    viewer is looking at a tracker someone shared, it also says whose."""
    status = {"app_version": owner_status["app_version"], "hosted": True, "role": "viewer"}
    if viewing is not None:
        status["viewing"] = viewing
    return status


def application_detail(detail: dict[str, Any]) -> dict[str, Any]:
    """An application without its people: no contacts, message text, legacy contact name, or the
    detail inside history entries and follow-ups (which can name a contact)."""
    safe = dict(detail)
    safe["legacy_contact"] = None
    safe["contacts"] = []
    safe["communications"] = []
    safe["followups"] = []
    safe["activity"] = [{**a, "payload": None} for a in detail.get("activity", [])]
    return safe


def dashboard(payload: Any) -> Any:
    """The dashboard with the detail removed from its recent-activity rows."""
    return payload.model_copy(update={
        "recent_activity": [a.model_copy(update={"payload": None}) for a in payload.recent_activity]
    })
