"""Helping a new person set up the Gmail reader (the Apps Script that fills their Sheet).

Their copy of the template Sheet already has the script attached. For anyone whose copy did not
bring it along, or who wants the newest version, the site serves the same script text so they can
paste it into Extensions > Apps Script. It is not secret: it is code that runs in their own account.
"""

from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import PlainTextResponse, Response

from app.config import Settings
from app.problems import problem

SCRIPT = Path(__file__).resolve().parents[2] / "apps-script" / "Code.js"


def build_router() -> APIRouter:
    router = APIRouter(prefix="/onboarding")

    @router.get("/script", response_model=None)
    def script(request: Request) -> Response:
        settings: Settings = request.app.state.settings
        if not settings.hosted:
            return problem(404, "On your own computer, use the Code.js file in the repository.")
        if getattr(request.state, "role", None) == "viewer" \
                or not getattr(request.state, "user_id", None):
            return problem(403, "Not available here.")
        try:
            text = SCRIPT.read_text(encoding="utf-8")
        except OSError:
            return problem(404, "The script is not part of this install.")
        return PlainTextResponse(text, headers={"Cache-Control": "no-store"})

    return router
