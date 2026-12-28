"""Follow-up scheduling and history (spec 6.2, 9; FR-19 to FR-22, #43).

A follow-up is a dated reminder to chase one application, optionally through one linked contact.
Completing one logs what was sent as a communication (FR-22) and schedules the next. History is
kept: done and cancelled rows are never deleted. Nothing here sends anything or calls an AI
provider, and the timeline entries hold dates and ids, never message text.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.communications import Channel, Direction, NewCommunication, log_communication
from app.db import get_or_create_owner
from app.followup_rules import (
    CLOSED,
    INTERVAL_SETTING,
    MAX_INTERVAL,
    OPEN_STATES,
    default_interval,
    today_in_india,
)
from app.models import (
    Activity,
    Actor,
    Application,
    ApplicationContact,
    Contact,
    Followup,
    FollowupState,
    new_id,
    utcnow,
)
from app.problems import WriteError, problem
from app.settings_store import set_setting

Interval = Annotated[int, Field(ge=1, le=MAX_INTERVAL)]
State = Literal["due", "upcoming", "paused", "open", "history", "all"]
SCHEDULED = FollowupState.SCHEDULED.value
PAUSED = FollowupState.PAUSED_REPLY_RECEIVED.value
DONE = FollowupState.DONE.value
CANCELLED = FollowupState.CANCELLED.value


def _now() -> datetime:
    return datetime.now(UTC)


class NewFollowup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    due_on: date | None = None
    interval_days: Interval | None = None
    contact_id: str | None = None


class ChangeFollowup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    due_on: date | None = None
    interval_days: Interval | None = None


class CompleteFollowup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channel: Channel
    direction: Direction = "outbound"
    occurred_at: datetime | None = None
    original_text: str
    schedule_next: bool = True
    next_due_on: date | None = None
    interval_days: Interval | None = None


class IntervalBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    interval_days: Interval | None


class FollowupSettings(BaseModel):
    model_config = ConfigDict(extra="forbid")
    default_interval_days: Interval


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _view(f: Followup, app: Application, contact: Contact | None, today: date) -> dict[str, Any]:
    if f.state == SCHEDULED:
        shown = "overdue" if f.due_on < today else "due" if f.due_on == today else "scheduled"
    else:
        shown = f.state
    return {
        "id": f.id, "application_id": f.application_id, "company": app.company, "role": app.role,
        "application_status": app.status, "application_contact_id": f.application_contact_id,
        "contact_id": contact.id if contact else None,
        "contact_name": contact.name if contact else None,
        "due_on": f.due_on.isoformat(), "interval_days": f.interval_days, "state": f.state,
        "display_state": shown,
        "overdue_days": (today - f.due_on).days if f.state == SCHEDULED and f.due_on < today else 0,
        "channel_used": f.channel_used, "completed_at": _iso(f.completed_at),
        "communication_id": f.communication_id, "created_at": _iso(f.created_at),
    }


def list_followups(session: Session, application_id: str | None = None, state: State = "open",
                   limit: int = 500) -> list[dict[str, Any]]:
    today = today_in_india(_now())
    query = (
        select(Followup, Application, Contact)
        .join(Application, Application.id == Followup.application_id)
        .outerjoin(ApplicationContact, ApplicationContact.id == Followup.application_contact_id)
        .outerjoin(Contact, Contact.id == ApplicationContact.contact_id)
    )
    if application_id:
        query = query.where(Followup.application_id == application_id)
    finished = Application.status.in_(CLOSED)  # their dates are not reminders
    if state == "due":
        query = query.where(Followup.state == SCHEDULED, Followup.due_on <= today, ~finished)
    elif state == "upcoming":
        query = query.where(Followup.state == SCHEDULED, Followup.due_on > today, ~finished)
    elif state == "paused":
        query = query.where(Followup.state == PAUSED)
    elif state == "open":
        query = query.where(Followup.state.in_(OPEN_STATES))
    elif state == "history":
        query = query.where(Followup.state.in_((DONE, CANCELLED)))
    if state in ("due", "upcoming", "paused", "open"):
        query = query.order_by(Followup.due_on, Application.company, Followup.id)
    else:
        query = query.order_by(Followup.updated_at.desc(), Followup.id)
    return [_view(f, a, c, today) for f, a, c in session.execute(query.limit(limit)).all()]


def _one(session: Session, followup_id: str) -> dict[str, Any]:
    found = session.execute(
        select(Followup, Application, Contact)
        .join(Application, Application.id == Followup.application_id)
        .outerjoin(ApplicationContact, ApplicationContact.id == Followup.application_contact_id)
        .outerjoin(Contact, Contact.id == ApplicationContact.contact_id)
        .where(Followup.id == followup_id)).one()
    return _view(*found, today_in_india(_now()))


def _log(session: Session, kind: str, f: Followup, contact_id: str | None,
         payload: dict[str, Any]) -> None:
    session.add(Activity(
        owner_id=get_or_create_owner(session).id, application_id=f.application_id,
        contact_id=contact_id, type=kind, actor=Actor.ME, occurred_at=utcnow(),
        payload={"followup_id": f.id, **payload}))


def _followup(session: Session, followup_id: str) -> Followup:
    found = session.get(Followup, followup_id)
    if found is None:
        raise WriteError(404, "No such follow-up.")
    return found


def _open(session: Session, followup_id: str) -> Followup:
    found = _followup(session, followup_id)
    if found.state not in OPEN_STATES:
        raise WriteError(409, "This follow-up is already finished.", state=found.state)
    return found


def _contact_of(session: Session, f: Followup) -> str | None:
    if f.application_contact_id is None:
        return None
    link = session.get(ApplicationContact, f.application_contact_id)
    return link.contact_id if link else None


def schedule(session: Session, app_id: str, body: NewFollowup) -> dict[str, Any]:
    app = session.get(Application, app_id)
    if app is None:
        raise WriteError(404, "No such application.")
    if app.status in CLOSED:
        raise WriteError(422, f"This application is {app.status}, so it has no follow-ups.")
    link = None
    if body.contact_id is not None:
        link = session.scalar(select(ApplicationContact).where(
            ApplicationContact.application_id == app_id,
            ApplicationContact.contact_id == body.contact_id))
        if link is None:
            raise WriteError(422, "That contact is not linked to this application.",
                             field="contact_id")
    same = session.scalar(select(Followup).where(
        Followup.application_id == app_id, Followup.state.in_(OPEN_STATES),
        Followup.application_contact_id == (link.id if link else None)))
    if same is not None:
        raise WriteError(409, "There is already an open follow-up for this. Change it instead.",
                         existing_followup_id=same.id)
    interval = (body.interval_days or (link.followup_interval_days if link else None)
                or app.followup_interval_days or default_interval(session))
    due_on = body.due_on or today_in_india(_now()) + timedelta(days=interval)
    item = Followup(id=new_id(), owner_id=get_or_create_owner(session).id,
                    application_id=app_id, application_contact_id=link.id if link else None,
                    due_on=due_on, interval_days=interval, state=SCHEDULED)
    session.add(item)
    session.flush()
    _log(session, "followup_scheduled", item, body.contact_id,
         {"due_on": due_on.isoformat(), "interval_days": interval})
    return _one(session, item.id)


def change(session: Session, followup_id: str, body: ChangeFollowup) -> dict[str, Any]:
    item = _open(session, followup_id)
    sent = body.model_fields_set
    if not sent or ("due_on" in sent and body.due_on is None):
        raise WriteError(422, "Give a new date or interval.")
    old = item.due_on
    if body.due_on is not None:
        item.due_on = body.due_on
    if body.interval_days is not None:
        item.interval_days = body.interval_days
    if item.due_on != old:
        _log(session, "followup_rescheduled", item, _contact_of(session, item),
             {"from": old.isoformat(), "to": item.due_on.isoformat()})
    item.updated_at = utcnow()
    session.flush()
    return _one(session, followup_id)


def complete(session: Session, followup_id: str, body: CompleteFollowup) -> dict[str, Any]:
    item = _open(session, followup_id)
    now = _now()
    today = today_in_india(now)
    if body.next_due_on is not None and body.next_due_on < today:
        raise WriteError(422, "The next date can't be in the past.", field="next_due_on")
    contact_id = _contact_of(session, item)
    sent = log_communication(session, NewCommunication(
        application_id=item.application_id, contact_id=contact_id, channel=body.channel,
        direction=body.direction, occurred_at=body.occurred_at or now,
        original_text=body.original_text))
    item.state, item.completed_at = DONE, now
    item.channel_used, item.communication_id = body.channel, sent["id"]
    item.updated_at = utcnow()
    following = None
    if body.schedule_next:
        interval = body.interval_days or item.interval_days
        following = Followup(
            id=new_id(), owner_id=item.owner_id, application_id=item.application_id,
            application_contact_id=item.application_contact_id, interval_days=interval,
            due_on=body.next_due_on or today + timedelta(days=interval), state=SCHEDULED)
        session.add(following)
    session.flush()
    _log(session, "followup_completed", item, contact_id, {
        "channel": body.channel,
        "next_due_on": following.due_on.isoformat() if following else None})
    return {"completed": _one(session, item.id), "communication": sent,
            "next": _one(session, following.id) if following else None}


def cancel(session: Session, followup_id: str) -> dict[str, Any]:
    item = _open(session, followup_id)
    item.state = CANCELLED
    item.updated_at = utcnow()
    _log(session, "followup_cancelled", item, _contact_of(session, item), {})
    session.flush()
    return _one(session, followup_id)


def cancel_overdue(session: Session) -> dict[str, Any]:
    """Cancel every reminder that is overdue today, in one step. Nothing is deleted.

    Scheduled follow-ups before today are cancelled, each with its own timeline entry. An
    application with no follow-up rows yet and an overdue Sheet date (column M) gets one cancelled
    row dated that day: the Sheet date is left alone (the app never writes column M) and the
    history keeps it.
    Paused (reply received) follow-ups and finished applications are not touched.
    """
    today = today_in_india(_now())
    owner_id = get_or_create_owner(session).id
    live = Application.status.not_in(CLOSED) | Application.status.is_(None)
    rows = session.scalars(
        select(Followup).join(Application, Application.id == Followup.application_id)
        .where(Followup.state == SCHEDULED, Followup.due_on < today, live)).all()
    for item in rows:
        item.state = CANCELLED
        item.updated_at = utcnow()
        _log(session, "followup_cancelled", item, _contact_of(session, item),
             {"reason": "overdue_cleared", "due_on": item.due_on.isoformat()})
    has_rows = select(Followup.id).where(Followup.application_id == Application.id).exists()
    legacy = session.scalars(select(Application).where(
        Application.next_followup_on < today, ~has_rows, live)).all()
    for app in legacy:
        record = Followup(
            id=new_id(), owner_id=owner_id, application_id=app.id,
            due_on=app.next_followup_on, interval_days=default_interval(session), state=CANCELLED)
        session.add(record)
        session.flush()
        _log(session, "followup_cancelled", record, None,
             {"reason": "overdue_cleared", "due_on": app.next_followup_on.isoformat()})
    session.flush()
    return {"cleared": len(rows) + len(legacy), "followups": len(rows), "sheet_dates": len(legacy)}


def resume(session: Session, followup_id: str) -> dict[str, Any]:
    item = _followup(session, followup_id)
    if item.state != PAUSED:
        raise WriteError(409, "Only a follow-up paused after a reply can be resumed.",
                         state=item.state)
    item.state = SCHEDULED
    item.updated_at = utcnow()
    _log(session, "followup_resumed", item, _contact_of(session, item), {})
    session.flush()
    return _one(session, followup_id)


def set_application_interval(session: Session, app_id: str, value: int | None) -> dict[str, Any]:
    app = session.get(Application, app_id)
    if app is None:
        raise WriteError(404, "No such application.")
    if app.followup_interval_days != value:
        app.followup_interval_days = value
        session.add(Activity(
            owner_id=get_or_create_owner(session).id, application_id=app_id,
            type="followup_interval_changed", actor=Actor.ME, occurred_at=utcnow(),
            payload={"interval_days": value}))
    session.flush()
    return {"application_id": app_id, "followup_interval_days": value}


def cancel_for_unlinked(session: Session, link: ApplicationContact) -> None:
    """A contact was unlinked: their open follow-ups end, and none keeps pointing at the link."""
    for item in session.scalars(select(Followup).where(
            Followup.application_contact_id == link.id)):
        if item.state in OPEN_STATES:
            item.state = CANCELLED
            item.updated_at = utcnow()
            _log(session, "followup_cancelled", item, link.contact_id,
                 {"reason": "contact_unlinked"})
        item.application_contact_id = None


def _transact(request: Request, work: Callable[[Session], dict[str, Any]], ok: int = 200):
    try:
        with request.app.state.sessions() as session, session.begin():
            return JSONResponse(work(session), status_code=ok)
    except WriteError as exc:
        return problem(exc.status, exc.detail, **exc.extra)


def build_router() -> APIRouter:
    router = APIRouter()

    @router.get("/followups", response_model=None)
    def get_followups(
        request: Request,
        state: State = "open",
        application_id: Annotated[str | None, Query(max_length=100)] = None,
    ) -> dict:
        with request.app.state.sessions() as session:
            items = list_followups(session, application_id, state)
        return {"today": today_in_india(_now()).isoformat(), "total": len(items), "items": items}

    @router.post("/applications/{app_id}/followups", response_model=None)
    def post_followup(app_id: str, body: NewFollowup, request: Request):
        return _transact(request, lambda s: schedule(s, app_id, body), 201)

    @router.patch("/followups/{followup_id}", response_model=None)
    def patch_followup(followup_id: str, body: ChangeFollowup, request: Request):
        return _transact(request, lambda s: change(s, followup_id, body))

    @router.post("/followups/{followup_id}:complete", response_model=None)
    def post_complete(followup_id: str, body: CompleteFollowup, request: Request):
        return _transact(request, lambda s: complete(s, followup_id, body))

    @router.post("/followups/{followup_id}:cancel", response_model=None)
    def post_cancel(followup_id: str, request: Request):
        return _transact(request, lambda s: cancel(s, followup_id))

    @router.post("/followups:cancel-overdue", response_model=None)
    def post_cancel_overdue(request: Request):
        return _transact(request, cancel_overdue)

    @router.post("/followups/{followup_id}:resume", response_model=None)
    def post_resume(followup_id: str, request: Request):
        return _transact(request, lambda s: resume(s, followup_id))

    @router.put("/applications/{app_id}/followup-interval", response_model=None)
    def put_application_interval(app_id: str, body: IntervalBody, request: Request):
        return _transact(request, lambda s: set_application_interval(s, app_id, body.interval_days))

    @router.get("/followup-settings")
    def get_followup_settings(request: Request) -> dict:
        with request.app.state.sessions() as session:
            return {"default_interval_days": default_interval(session)}

    @router.put("/followup-settings")
    def put_followup_settings(body: FollowupSettings, request: Request) -> dict:
        with request.app.state.sessions() as session, session.begin():
            set_setting(session, INTERVAL_SETTING, body.default_interval_days)
            return {"default_interval_days": body.default_interval_days}

    return router
