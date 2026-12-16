"""Local write API for applications (decision C10, spec 14.4 and FR-1, FR-5, FR-6, FR-8).

Everything is saved in SQLite only: nothing here touches the Sheet. Each request is one
transaction, so a change and its activity entry are saved together or not at all.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.applications import application_detail
from app.db import get_or_create_owner
from app.matching import find_matches, possible_duplicate_note
from app.models import (
    Activity,
    Actor,
    Application,
    IntakeSuggestion,
    SuggestionState,
    new_id,
    utcnow,
)
from app.problems import problem
from app.statuses import STATUSES

# field -> (kind, longest allowed, required). "text" and "long" are stripped; "" becomes empty.
FIELD_RULES: dict[str, tuple[str, int | None, bool]] = {
    "company": ("text", 300, True),
    "role": ("text", None, False),
    "location": ("text", None, False),
    "work_mode": ("text", 40, False),
    "source": ("text", 80, False),
    "job_link": ("text", None, False),
    "applied_on": ("date", None, False),
    "resume_label": ("text", 200, False),
    "legacy_contact": ("text", None, False),  # Sheet column K: a suggestion can be accepted
    "last_communication_on": ("date", None, False),
    "next_followup_on": ("date", None, False),
    "salary": ("text", 120, False),
    "notes_long": ("long", None, False),
    "job_description": ("long", None, False),
}
# What PATCH may change. legacy_contact is the old read-only Sheet column; status has its own call.
EDITABLE = tuple(f for f in FIELD_RULES if f != "legacy_contact")
# Moving to one of these asks for confirmation first (Q5).
NEEDS_CONFIRMATION = frozenset({"Accepted", "Rejected", "Withdrawn"})


class WriteError(Exception):
    def __init__(self, status: int, detail: str, **extra: Any) -> None:
        super().__init__(detail)
        self.status, self.detail, self.extra = status, detail, extra


def to_text(value: Any) -> Any:
    return value.isoformat() if isinstance(value, date) else value


def parse_value(field: str, value: Any) -> Any:
    """A request value as the column holds it. Raises WriteError(422) if it can't be."""
    kind, longest, required = FIELD_RULES[field]
    if value is not None and kind == "date":
        if isinstance(value, date):
            return value
        try:
            return date.fromisoformat(value) if isinstance(value, str) else _bad(field, "a date")
        except ValueError:
            return _bad(field, "a date written YYYY-MM-DD")
    if value is not None and not isinstance(value, str):
        return _bad(field, "text")
    text = value.strip() if value is not None else None
    text = text or None
    if text is None and required:
        raise WriteError(422, f"{field} can't be empty.", field=field)
    if text is not None and longest is not None and len(text) > longest:
        raise WriteError(422, f"{field} can be at most {longest} characters.", field=field)
    return text


def _bad(field: str, wanted: str) -> Any:
    raise WriteError(422, f"{field} must be {wanted}.", field=field)


def _same(a: Any, b: Any) -> bool:
    return (to_text(a) or None) == (to_text(b) or None)


def _log(session: Session, owner_id: str, app_id: str, kind: str, payload: dict[str, Any],
         now: datetime) -> None:
    session.add(Activity(owner_id=owner_id, application_id=app_id, type=kind,
                         actor=Actor.ME, payload=payload, occurred_at=now))


def _flag(session: Session, owner_id: str, app: Application, reason: str, now: datetime) -> None:
    app.needs_review, app.review_reason, app.review_set_at = True, reason, now
    _log(session, owner_id, app.id, "review_flagged", {"reason": reason}, now)


def _find(session: Session, app_id: str) -> Application:
    app = session.get(Application, app_id)
    if app is None:
        raise WriteError(404, "No such application.")
    return app


def _set_status(session: Session, owner_id: str, app: Application, new: Any, confirm: bool,
                now: datetime, source: str) -> None:
    if new not in STATUSES:
        raise WriteError(422, f"'{new}' is not one of the {len(STATUSES)} statuses.",
                         field="status")
    old = app.status
    if new == old:
        return
    if new in NEEDS_CONFIRMATION and not confirm:
        raise WriteError(409, f"Moving to {new} needs confirmation.",
                         confirmation_required=True, confirm_status=new)
    app.status, app.status_manual_at = new, now
    _log(session, owner_id, app.id, "status_changed", {"from": old, "to": new, "source": source},
         now)


# -- the operations -----------------------------------------------------------------------------


class NewApplication(BaseModel):
    model_config = ConfigDict(extra="forbid")
    company: str
    role: str
    status: str = "Applied"
    location: str | None = None
    work_mode: str | None = None
    source: str | None = None
    job_link: str | None = None
    applied_on: date | None = None
    resume_label: str | None = None
    last_communication_on: date | None = None
    next_followup_on: date | None = None
    salary: str | None = None
    notes_long: str | None = None
    job_description: str | None = None


def create_application(session: Session, body: NewApplication) -> dict[str, Any]:
    """Quick Add (FR-1): the same duplicate rule as the Sheet intake."""
    owner = get_or_create_owner(session)
    now = utcnow()
    fields = {f: parse_value(f, getattr(body, f)) for f in FIELD_RULES if f != "legacy_contact"}
    if fields["role"] is None:
        raise WriteError(422, "role can't be empty.", field="role")
    if body.status not in STATUSES:
        raise WriteError(422, f"'{body.status}' is not one of the {len(STATUSES)} statuses.",
                         field="status")
    kind, found = find_matches(session.scalars(select(Application)), company=fields["company"],
                               role=fields["role"], job_link=fields["job_link"],
                               applied_on=fields["applied_on"])
    if kind == "duplicate":
        old = found[0]
        raise WriteError(409, f"This job link is already in PrepPilot as {old.company}, "
                              f"{old.role or 'no job title'}.", existing_application_id=old.id)
    app = Application(id=new_id(), owner_id=owner.id, status=body.status, **fields)
    session.add(app)
    session.flush()
    _log(session, owner.id, app.id, "created", {"source": "quick_add"}, now)
    if kind == "possible":
        ids, reason = possible_duplicate_note(found)
        _log(session, owner.id, app.id, "possible_duplicate", {"matches": ids}, now)
        _flag(session, owner.id, app, reason, now)
    return _detail(session, app.id)


class FieldChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected: Any  # the value the screen was showing
    value: Any  # the new value


class EditApplication(BaseModel):
    model_config = ConfigDict(extra="forbid")
    changes: dict[str, FieldChange] = Field(min_length=1)


def edit_application(session: Session, app_id: str, body: EditApplication) -> dict[str, Any]:
    """FR-5: saves every change or none. A field that changed since the screen loaded is a
    conflict (409) listing the current value, so a stale screen never overwrites an edit."""
    app = _find(session, app_id)
    owner = get_or_create_owner(session)
    parsed: dict[str, Any] = {}
    for field, change in body.changes.items():
        if field not in EDITABLE:
            raise WriteError(422, f"{field} can't be edited here.", field=field,
                             editable=list(EDITABLE))
        parsed[field] = parse_value(field, change.value)
    conflicts = [
        {"field": field, "expected": change.expected, "current": to_text(getattr(app, field))}
        for field, change in body.changes.items()
        if not _same(change.expected, getattr(app, field))
    ]
    if conflicts:
        raise WriteError(409, "Some fields changed since you loaded this application.",
                         conflicts=conflicts)
    changed = {f: v for f, v in parsed.items() if not _same(v, getattr(app, f))}
    if changed:
        payload = {f: {"from": to_text(getattr(app, f)), "to": to_text(v)}
                   for f, v in changed.items()}
        for field, value in changed.items():
            setattr(app, field, value)
        _log(session, owner.id, app.id, "edited", {"changes": payload}, utcnow())
    return _detail(session, app.id)


class StatusChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected: str | None  # the status the screen was showing
    value: str
    confirm: bool = False


def change_status(session: Session, app_id: str, body: StatusChange) -> dict[str, Any]:
    """A manual status change: any of the 14 to any other, with confirmation for Accepted,
    Rejected and Withdrawn (C6, Q5)."""
    app = _find(session, app_id)
    if body.value not in STATUSES:
        raise WriteError(422, f"'{body.value}' is not one of the {len(STATUSES)} statuses.",
                         field="status")
    if (body.expected or None) != (app.status or None):
        raise WriteError(409, "The status changed since you loaded this application.",
                         conflicts=[{"field": "status", "expected": body.expected,
                                     "current": app.status}])
    _set_status(session, get_or_create_owner(session).id, app, body.value, body.confirm,
                utcnow(), "app")
    return _detail(session, app.id)


def clear_review(session: Session, app_id: str) -> dict[str, Any]:
    """FR-6: clears the flag and nothing else; the status is never touched."""
    app = _find(session, app_id)
    if app.needs_review:
        owner = get_or_create_owner(session)
        was = app.review_reason
        app.needs_review, app.review_reason, app.review_set_at = False, None, None
        _log(session, owner.id, app.id, "review_cleared", {"reason": was}, utcnow())
    return _detail(session, app.id)


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid")
    confirm: bool = False


def _pending(session: Session, app_id: str, suggestion_id: str) -> IntakeSuggestion:
    found = session.get(IntakeSuggestion, suggestion_id)
    if found is None or found.application_id != app_id:
        raise WriteError(404, "No such suggestion.")
    if found.state != SuggestionState.PENDING:
        raise WriteError(409, f"This suggestion was already {found.state}.")
    return found


def accept_suggestion(session: Session, app_id: str, suggestion_id: str,
                      body: Confirmation) -> dict[str, Any]:
    """Applies the Sheet's value. A status goes through the same rules as a manual change."""
    app = _find(session, app_id)
    suggestion = _pending(session, app_id, suggestion_id)
    owner = get_or_create_owner(session)
    now = utcnow()
    field = suggestion.field
    if field == "status":
        _set_status(session, owner.id, app, suggestion.sheet_value, body.confirm, now,
                    "suggestion")
    elif field in FIELD_RULES:
        value = parse_value(field, suggestion.sheet_value)
        old = getattr(app, field)
        setattr(app, field, value)
        _log(session, owner.id, app.id, "suggestion_accepted",
             {"field": field, "from": to_text(old), "to": to_text(value)}, now)
    else:
        raise WriteError(422, f"A suggestion for {field} can't be applied.", field=field)
    suggestion.state, suggestion.resolved_at = SuggestionState.ACCEPTED, now
    if field == "status":
        _log(session, owner.id, app.id, "suggestion_accepted",
             {"field": field, "to": suggestion.sheet_value}, now)
    return _detail(session, app.id)


def dismiss_suggestion(session: Session, app_id: str, suggestion_id: str) -> dict[str, Any]:
    """Keeps the app's value. The Sheet has to change again before it is suggested again."""
    _find(session, app_id)
    suggestion = _pending(session, app_id, suggestion_id)
    now = utcnow()
    suggestion.state, suggestion.resolved_at = SuggestionState.DISMISSED, now
    _log(session, get_or_create_owner(session).id, app_id, "suggestion_dismissed",
         {"field": suggestion.field, "sheet_value": suggestion.sheet_value}, now)
    return _detail(session, app_id)


def _detail(session: Session, app_id: str) -> dict[str, Any]:
    session.flush()
    found = application_detail(session, app_id)
    assert found is not None
    return found


# -- the routes ---------------------------------------------------------------------------------


def _transact(request: Request, work: Callable[[Session], dict[str, Any]]):
    try:
        with request.app.state.sessions() as session, session.begin():
            return work(session)
    except WriteError as exc:
        return problem(exc.status, exc.detail, **exc.extra)


def build_write_router() -> APIRouter:
    router = APIRouter(prefix="/applications")

    @router.post("", status_code=201, response_model=None)
    def post_application(body: NewApplication, request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: create_application(s, body))

    @router.patch("/{app_id}", response_model=None)
    def patch_application(app_id: str, body: EditApplication,
                          request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: edit_application(s, app_id, body))

    @router.post("/{app_id}/status", response_model=None)
    def post_status(app_id: str, body: StatusChange, request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: change_status(s, app_id, body))

    @router.post("/{app_id}/review:clear", response_model=None)
    def post_clear_review(app_id: str, request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: clear_review(s, app_id))

    @router.post("/{app_id}/suggestions/{suggestion_id}/accept", response_model=None)
    def post_accept(app_id: str, suggestion_id: str, request: Request,
                    body: Confirmation | None = None) -> dict | JSONResponse:
        return _transact(request, lambda s: accept_suggestion(s, app_id, suggestion_id,
                                                              body or Confirmation()))

    @router.post("/{app_id}/suggestions/{suggestion_id}/dismiss", response_model=None)
    def post_dismiss(app_id: str, suggestion_id: str, request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: dismiss_suggestion(s, app_id, suggestion_id))

    return router
