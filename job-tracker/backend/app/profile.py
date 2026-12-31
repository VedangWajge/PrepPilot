"""Your own account on a shared site: your name, a copy of your data, and leaving (decision C13)."""

from __future__ import annotations

import json
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import Session

from app import tenancy
from app.config import Settings
from app.models import Base, Invite, Share, User
from app.problems import problem

CONFIRM_WORD = "delete"
SECRET_TABLES = {"secret"}  # never part of an export; they belong to the app, not the person


class NameChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=60)


class Leave(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: str


def _owned_tables() -> list:
    """Every table of a person's own data, in the order they can be emptied (children first)."""
    return [t for t in reversed(Base.metadata.sorted_tables) if "owner_id" in t.c]


def export_data(session: Session, user_id: str) -> dict[str, Any]:
    """All of one person's rows, as plain data. Nothing of anyone else's, and no secrets."""
    out: dict[str, Any] = {"format": "preppilot-export-1", "tables": {}}
    for table in reversed(_owned_tables()):
        rows = session.execute(select(table).where(table.c.owner_id == user_id)).all()
        out["tables"][table.name] = [dict(r._mapping) for r in rows]
    return out


def _plain(value: Any) -> Any:
    if isinstance(value, datetime | date):
        return value.isoformat()
    raise TypeError(f"{type(value).__name__} is not exportable")


def erase_person(session: Session, user: User) -> None:
    """Removes the person and everything of theirs. The caller commits."""
    for table in _owned_tables():
        session.execute(delete(table).where(table.c.owner_id == user.id))
    session.execute(delete(Share).where(or_(Share.sharer_id == user.id,
                                           Share.email == (user.email or ""))))
    session.execute(delete(Invite).where(Invite.invited_by == user.id))
    session.execute(delete(User).where(User.id == user.id))


def _me(request: Request) -> tuple[User | None, JSONResponse | None]:
    settings: Settings = request.app.state.settings
    if not settings.hosted:
        return None, problem(404, "There is only one person on a local install.")
    user_id = getattr(request.state, "user_id", None)
    if not user_id or getattr(request.state, "role", None) == "viewer":
        return None, problem(403, "Not available here.")
    with request.app.state.sessions() as session:
        return session.get(User, user_id), None


def _view(user: User) -> dict[str, Any]:
    return {"name": user.display_name, "email": user.email, "is_admin": user.is_admin}


def build_router() -> APIRouter:
    router = APIRouter(prefix="/me")

    @router.get("", response_model=None)
    def get_me(request: Request) -> dict | JSONResponse:
        user, refused = _me(request)
        return refused or _view(user)  # type: ignore[arg-type]

    @router.put("", response_model=None)
    def rename(body: NameChange, request: Request) -> dict | JSONResponse:
        user, refused = _me(request)
        if refused or user is None:
            return refused or problem(404, "No such account.")
        name = " ".join(body.name.split())
        if not name:
            return problem(422, "Type a name.")
        with request.app.state.sessions() as session, session.begin():
            mine = session.get(User, user.id)
            mine.display_name = name  # type: ignore[union-attr]
            return _view(mine)  # type: ignore[arg-type]

    @router.get("/export", response_model=None)
    def export(request: Request) -> Response | JSONResponse:
        user, refused = _me(request)
        if refused or user is None:
            return refused or problem(404, "No such account.")
        with request.app.state.sessions() as session:
            body = json.dumps(export_data(session, user.id), default=_plain, indent=2)
        return Response(body, media_type="application/json", headers={
            "Content-Disposition": 'attachment; filename="preppilot-export.json"'})

    @router.post(":delete", response_model=None)
    def leave(body: Leave, request: Request) -> dict | JSONResponse:
        user, refused = _me(request)
        if refused or user is None:
            return refused or problem(404, "No such account.")
        if user.is_admin:
            return problem(409, "The owner's account cannot be deleted from here.")
        if body.confirm.strip().lower() != CONFIRM_WORD:
            return problem(422, f'Type "{CONFIRM_WORD}" to confirm.')
        with tenancy.acting_as(user.id):  # their own Google token and AI key, and nobody else's
            request.app.state.google.disconnect()
            request.app.state.ai_registry.key.clear()
        with request.app.state.sessions() as session, session.begin():
            erase_person(session, user)
        return {"deleted": True}

    return router
