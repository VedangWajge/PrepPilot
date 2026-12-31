"""Letting someone look at your tracker, read-only (decision C13).

You share by typing a Google address in Settings. That person then finds your name under
"Shared with me" and can open your dashboard and applications. Nothing else is visible to them:
the same limits as a view-only guest apply (app/viewer.py), including no contacts, no message text
and no Google details. Taking the share back ends their access on their very next request.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.accounts import normalise
from app.config import EMAIL_SHAPE, Settings
from app.models import Share, User
from app.problems import problem

MAX_SHARES = 20  # people one person may share with
VIEW_AS_HEADER = "X-PrepPilot-View-As"


class NewShare(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str


def sharer_for(sessions: sessionmaker[Session], viewer_id: str, sharer_id: str) -> User | None:
    """The person whose tracker `viewer_id` may look at, or None when it is not shared with them
    (or the sharer's account is off). Checked on every request, never remembered."""
    with sessions() as session:
        me = session.get(User, viewer_id)
        if me is None or me.email is None or sharer_id == viewer_id:
            return None
        sharer = session.get(User, sharer_id)
        if sharer is None or sharer.disabled_at is not None:
            return None
        found = session.scalars(select(Share).where(Share.sharer_id == sharer_id,
                                                    Share.email == me.email)).first()
        return sharer if found is not None else None


def _mine(request: Request) -> tuple[str, JSONResponse | None]:
    """The signed-in person's id, or the reason this is not for them."""
    settings: Settings = request.app.state.settings
    user_id = getattr(request.state, "user_id", None)
    if not settings.hosted:
        return "", problem(404, "Sharing is for a hosted site.")
    if not user_id or getattr(request.state, "role", None) == "viewer":
        return "", problem(403, "Not available here.")
    return user_id, None


def _share(share: Share) -> dict[str, Any]:
    return {"id": share.id, "email": share.email, "shared_at": share.created_at.isoformat()}


def build_router() -> APIRouter:
    router = APIRouter()

    @router.get("/sharing", response_model=None)
    def my_shares(request: Request) -> dict | JSONResponse:
        user_id, refused = _mine(request)
        if refused:
            return refused
        with request.app.state.sessions() as session:
            rows = session.scalars(select(Share).where(Share.sharer_id == user_id)
                                   .order_by(Share.created_at)).all()
            return {"limit": MAX_SHARES, "shares": [_share(s) for s in rows]}

    @router.post("/sharing", status_code=201, response_model=None)
    def share_with(body: NewShare, request: Request) -> dict | JSONResponse:
        user_id, refused = _mine(request)
        if refused:
            return refused
        email = normalise(body.email)
        if not EMAIL_SHAPE.match(email) or len(email) > 320:
            return problem(422, "That is not an email address.")
        with request.app.state.sessions() as session, session.begin():
            me = session.get(User, user_id)
            if me is not None and me.email == email:
                return problem(422, "That is your own address.")
            if session.scalars(select(Share).where(Share.sharer_id == user_id,
                                                   Share.email == email)).first():
                return problem(409, "You have already shared with that address.")
            count = session.scalar(select(func.count()).select_from(Share)
                                   .where(Share.sharer_id == user_id)) or 0
            if count >= MAX_SHARES:
                return problem(409, f"You can share with up to {MAX_SHARES} people.")
            share = Share(sharer_id=user_id, email=email)
            session.add(share)
            session.flush()
            return _share(share)

    @router.delete("/sharing/{share_id}", response_model=None)
    def stop_sharing(share_id: str, request: Request) -> dict | JSONResponse:
        user_id, refused = _mine(request)
        if refused:
            return refused
        with request.app.state.sessions() as session, session.begin():
            share = session.get(Share, share_id)
            if share is None or share.sharer_id != user_id:
                return problem(404, "No such share.")
            session.delete(share)
        return {"removed": True}

    @router.get("/shared", response_model=None)
    def shared_with_me(request: Request) -> dict | JSONResponse:
        user_id, refused = _mine(request)
        if refused:
            return refused
        with request.app.state.sessions() as session:
            me = session.get(User, user_id)
            if me is None or me.email is None:
                return {"trackers": []}
            rows = session.execute(
                select(User.id, User.display_name, User.email, Share.created_at)
                .join(Share, Share.sharer_id == User.id)
                .where(Share.email == me.email, User.disabled_at.is_(None))
                .order_by(Share.created_at)).all()
            return {"trackers": [{"id": r[0], "name": r[1], "email": r[2],
                                  "shared_at": r[3].isoformat()} for r in rows]}

    return router
