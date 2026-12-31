"""Accounts on a shared site (decision C13): who may sign in, and the admin's list of people.

A person signs in with Google. The site then finds their account by the Google address, or, if they
are new, makes one. While the site is invite-only (the default) a new account is made only for an
address the admin invited; with PREPPILOT_INVITE_ONLY=false anyone with a Google account may join.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import EMAIL_SHAPE, Settings
from app.models import Invite, Share, User, utcnow
from app.problems import problem

MAX_PEOPLE = 100  # also the number of test users Google allows an unverified app


def normalise(email: str) -> str:
    return email.strip().lower()


def find_by_email(session: Session, email: str) -> User | None:
    return session.scalars(select(User).where(User.email == normalise(email))).first()


@dataclass(frozen=True)
class SignInResult:
    user: User | None
    reason: str | None = None  # why not, in words for the person who was turned away
    viewer: bool = False  # the address is on the older view-only list


def name_from(email: str) -> str:
    local = email.split("@", 1)[0]
    words = [w for w in re.split(r"[._+\-\d]+", local) if w]
    return " ".join(w.capitalize() for w in words)[:60] or "New user"


def may_join(session: Session, settings: Settings, email: str) -> bool:
    """True when this address may make a new account."""
    if not settings.invite_only:
        return True
    email = normalise(email)
    # Someone who has been shared with may come in to see what was shared (decision C13).
    return (session.scalars(select(Invite).where(Invite.email == email)).first() is not None
            or session.scalars(select(Share).where(Share.email == email)).first() is not None)


def sign_in(session: Session, settings: Settings, email: str,
            now: datetime | None = None) -> SignInResult:
    """Finds, or makes, the account for a Google address that Google has verified. The caller
    commits. Someone who is not allowed in gets a reason that never reveals who else is."""
    email = normalise(email)
    now = now or utcnow()
    user = find_by_email(session, email)
    if user is not None:
        if user.disabled_at is not None:
            return SignInResult(None, "This account has been turned off. Ask the owner.")
        user.last_login_at = now
        return SignInResult(user)
    if email in settings.viewer_emails:  # the older view-only list, until sharing replaces it
        return SignInResult(None, viewer=True)
    if not may_join(session, settings, email):
        return SignInResult(None, "This site is invite-only, and that Google account has not "
                                  "been invited. Ask the owner to add it.")
    if (session.scalar(select(func.count()).select_from(User)) or 0) >= MAX_PEOPLE:
        return SignInResult(None, "This site is full right now. Ask the owner.")
    user = User(email=email, display_name=name_from(email), last_login_at=now)
    session.add(user)
    for invite in session.scalars(select(Invite).where(Invite.email == email)):
        session.delete(invite)
    session.flush()
    return SignInResult(user)


def bind_admin_email(session: Session, email: str | None) -> None:
    """Gives the owner's account its Google address, so signing in with Google opens it."""
    if not email:
        return
    first = session.scalars(select(User).order_by(User.created_at, User.id).limit(1)).first()
    if first is not None and first.email is None and find_by_email(session, email) is None:
        first.email = normalise(email)
        first.is_admin = True
        if first.display_name == "Me":
            first.display_name = name_from(email)


def remember_google_account(session: Session, user_id: str, email: str | None) -> None:
    """After the owner connects Google for the Sheet, remember which address it was."""
    if not email:
        return
    user = session.get(User, user_id)
    if user is not None and user.email is None and find_by_email(session, email) is None:
        user.email = normalise(email)
        if user.display_name == "Me":
            user.display_name = name_from(email)


# -- the admin's list of people ---------------------------------------------------------------


class NewInvite(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str


def _person(user: User) -> dict[str, Any]:
    return {
        "id": user.id, "name": user.display_name, "email": user.email, "is_admin": user.is_admin,
        "disabled": user.disabled_at is not None,
        "joined_at": user.created_at.isoformat(),
        "last_login_at": user.last_login_at.isoformat() if user.last_login_at else None,
    }


def _admin(request: Request) -> User | JSONResponse:
    """The signed-in admin, or the reason this is not for them."""
    settings: Settings = request.app.state.settings
    if not settings.hosted:
        return problem(404, "There is only one person on a local install.")
    user_id = getattr(request.state, "user_id", None)
    with request.app.state.sessions() as session:
        user = session.get(User, user_id) if user_id else None
    if user is None or not user.is_admin or getattr(request.state, "role", None) == "viewer":
        return problem(403, "Only the owner can manage people.")
    return user


def build_router() -> APIRouter:
    router = APIRouter(prefix="/people")

    @router.get("", response_model=None)
    def list_people(request: Request) -> dict | JSONResponse:
        admin = _admin(request)
        if isinstance(admin, JSONResponse):
            return admin
        settings: Settings = request.app.state.settings
        with request.app.state.sessions() as session:
            people = session.scalars(select(User).order_by(User.created_at, User.id)).all()
            invites = session.scalars(select(Invite).order_by(Invite.created_at)).all()
            return {
                "invite_only": settings.invite_only,
                "limit": MAX_PEOPLE,
                "people": [_person(u) for u in people],
                "invites": [{"id": i.id, "email": i.email,
                             "invited_at": i.created_at.isoformat()} for i in invites],
            }

    @router.post("/invites", status_code=201, response_model=None)
    def add_invite(body: NewInvite, request: Request) -> dict | JSONResponse:
        admin = _admin(request)
        if isinstance(admin, JSONResponse):
            return admin
        email = normalise(body.email)
        if not EMAIL_SHAPE.match(email) or len(email) > 320:
            return problem(422, "That is not an email address.")
        with request.app.state.sessions() as session, session.begin():
            if find_by_email(session, email) is not None:
                return problem(409, "That person already has an account.")
            if session.scalars(select(Invite).where(Invite.email == email)).first():
                return problem(409, "That address is already invited.")
            invite = Invite(email=email, invited_by=admin.id)
            session.add(invite)
            session.flush()
            return {"id": invite.id, "email": invite.email,
                    "invited_at": invite.created_at.isoformat()}

    @router.delete("/invites/{invite_id}", response_model=None)
    def remove_invite(invite_id: str, request: Request) -> dict | JSONResponse:
        admin = _admin(request)
        if isinstance(admin, JSONResponse):
            return admin
        with request.app.state.sessions() as session, session.begin():
            invite = session.get(Invite, invite_id)
            if invite is None:
                return problem(404, "No such invitation.")
            session.delete(invite)
        return {"removed": True}

    def _switch(request: Request, user_id: str, off: bool) -> dict | JSONResponse:
        admin = _admin(request)
        if isinstance(admin, JSONResponse):
            return admin
        with request.app.state.sessions() as session, session.begin():
            user = session.get(User, user_id)
            if user is None:
                return problem(404, "No such person.")
            if user.id == admin.id or user.is_admin:
                return problem(409, "The owner's account cannot be turned off.")
            user.disabled_at = utcnow() if off else None
            return _person(user)

    @router.post("/{user_id}:disable", response_model=None)
    def disable(user_id: str, request: Request) -> dict | JSONResponse:
        return _switch(request, user_id, True)

    @router.post("/{user_id}:enable", response_model=None)
    def enable(user_id: str, request: Request) -> dict | JSONResponse:
        return _switch(request, user_id, False)

    return router
