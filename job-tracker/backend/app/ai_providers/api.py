"""Settings for the Gemini provider (FR-30). The key is write-only: it is stored in the keyring
and the API says only whether one is set."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.ai_providers.keystore import InvalidKey
from app.ai_providers.registry import ORDER, ORDERS, TERMS, Registry, gemini_status, set_model
from app.followup_rules import today_in_india
from app.models import utcnow
from app.problems import problem
from app.settings_store import set_setting


class NewKey(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: str = Field(max_length=500, repr=False)


class Terms(BaseModel):
    model_config = ConfigDict(extra="forbid")
    checked_on: date
    outcome: Literal["ok", "not_ok"]


class GeminiUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    model: str | None = Field(default=None, max_length=80)
    clear_model: bool = False
    terms: Terms | None = None


class Preferred(BaseModel):
    model_config = ConfigDict(extra="forbid")
    first: Literal["gemini", "claude_handoff"]


def build_router() -> APIRouter:
    router = APIRouter(prefix="/settings")

    def registry(request: Request) -> Registry:
        return request.app.state.ai_registry

    def status(request: Request) -> dict[str, Any]:
        with request.app.state.sessions() as session:
            return gemini_status(session, registry(request).key)

    @router.get("/gemini")
    def get_gemini(request: Request) -> dict:
        return status(request)

    @router.post("/gemini-key", response_model=None)
    def post_key(body: NewKey, request: Request):
        try:
            registry(request).key.set(body.key)
        except InvalidKey as exc:
            return problem(422, str(exc), field="key")
        return status(request)

    @router.delete("/gemini-key")
    def delete_key(request: Request) -> dict:
        registry(request).key.clear()
        return status(request)

    @router.put("/gemini", response_model=None)
    def put_gemini(body: GeminiUpdate, request: Request):
        with request.app.state.sessions() as session, session.begin():
            problem_found = _apply(session, body)
        if problem_found:
            return problem(422, problem_found[0], field=problem_found[1])
        return status(request)

    @router.put("/ai-provider", response_model=None)
    def put_preferred(body: Preferred, request: Request) -> dict | JSONResponse:
        with request.app.state.sessions() as session, session.begin():
            set_setting(session, ORDER, ORDERS[0] if body.first == "gemini" else ORDERS[1])
        return status(request)

    return router


def _apply(session: Session, body: GeminiUpdate) -> tuple[str, str] | None:
    if body.model is not None and body.model.strip():
        try:
            set_model(session, body.model.strip())
        except ValueError as exc:
            return str(exc), "model"
    elif body.clear_model:
        set_model(session, None)
    if body.terms is not None:
        today = today_in_india(utcnow())
        if body.terms.checked_on > today or body.terms.checked_on < today - timedelta(days=366):
            return "Give the day you actually checked, within the last year.", "checked_on"
        set_setting(session, TERMS, {"checked_on": body.terms.checked_on.isoformat(),
                                     "outcome": body.terms.outcome})
    return None
