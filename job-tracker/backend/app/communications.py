"""The communication log (spec 6.2, 9; FR-15 to FR-18, #42).

One row per message or call. It can belong to an application, a contact or both, and it shows once
wherever it is listed (FR-18). `original_text` is stored word for word and never changes: there is
no update or delete route, and the model refuses an update (FR-16). A correction is a new entry
that points at the one it corrects.

Privacy (Q10, C1): nothing here calls an AI provider, and the timeline entry names the channel and
direction only, never the text. Summaries arrive in a later change; until then every entry has none.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.db import get_or_create_owner
from app.followup_rules import pause_on_reply
from app.models import (
    Activity,
    Actor,
    Application,
    ApplicationContact,
    Communication,
    CommunicationSummary,
    Contact,
    new_id,
    utcnow,
)
from app.problems import WriteError, problem

TEXT_LIMIT = 20_000
CLOCK_SKEW = timedelta(minutes=5)  # a clock a few minutes fast is not "the future"
Channel = Literal["email", "linkedin", "whatsapp", "phone", "in_person", "other"]
Direction = Literal["inbound", "outbound", "unknown"]


class NewCommunication(BaseModel):
    model_config = ConfigDict(extra="forbid")
    application_id: str | None = None
    contact_id: str | None = None
    channel: Channel
    direction: Direction = "unknown"
    occurred_at: datetime
    original_text: str
    corrects_id: str | None = None


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _entries(session: Session, rows: list[Communication]) -> list[dict[str, Any]]:
    contact_ids = {r.contact_id for r in rows if r.contact_id}
    names = dict(session.execute(
        select(Contact.id, Contact.name).where(Contact.id.in_(contact_ids))
    ).all()) if contact_ids else {}
    summaries: dict[str, list[CommunicationSummary]] = {}
    for s in session.scalars(select(CommunicationSummary).where(
            CommunicationSummary.communication_id.in_([r.id for r in rows]))
            .order_by(CommunicationSummary.created_at, CommunicationSummary.id)) if rows else []:
        summaries.setdefault(s.communication_id, []).append(s)
    return [
        {"id": m.id, "application_id": m.application_id, "contact_id": m.contact_id,
         "contact_name": names.get(m.contact_id), "channel": m.channel, "direction": m.direction,
         "source": m.source, "occurred_at": _iso(m.occurred_at),
         "original_text": m.original_text, "corrects_id": m.corrects_id,
         "summaries": [{"id": s.id, "text": s.text, "provider": s.provider, "state": s.state,
                        "approved_at": _iso(s.approved_at)} for s in summaries.get(m.id, [])]}
        for m in rows
    ]


def list_communications(session: Session, application_id: str | None = None,
                        contact_id: str | None = None) -> list[dict[str, Any]]:
    """Newest first. With both filters, an entry that matches either appears once (FR-18)."""
    where = []
    if application_id:
        where.append(Communication.application_id == application_id)
    if contact_id:
        where.append(Communication.contact_id == contact_id)
    rows = session.scalars(
        select(Communication).where(or_(*where))
        .order_by(Communication.occurred_at.desc(), Communication.id)
    ).all() if where else []
    return _entries(session, list(rows))


def log_communication(session: Session, body: NewCommunication) -> dict[str, Any]:
    application_id, contact_id = body.application_id, body.contact_id
    original = None
    if body.corrects_id:
        original = session.get(Communication, body.corrects_id)
        if original is None:
            raise WriteError(404, "The entry to correct was not found.", field="corrects_id")
        if application_id is None and contact_id is None:
            application_id, contact_id = original.application_id, original.contact_id
    if application_id is None and contact_id is None:
        raise WriteError(422, "Choose an application, a contact or both.", field="application_id")
    if application_id is not None and session.get(Application, application_id) is None:
        raise WriteError(404, "No such application.")
    if contact_id is not None and session.get(Contact, contact_id) is None:
        raise WriteError(404, "No such contact.")
    link = None
    if application_id is not None and contact_id is not None:
        link = session.scalar(select(ApplicationContact).where(
            ApplicationContact.application_id == application_id,
            ApplicationContact.contact_id == contact_id))
        if link is None:
            raise WriteError(
                422, "That contact is not linked to this application. Link them first.",
                field="contact_id")

    # Word for word: a blank entry is refused, but nothing is trimmed from a real one.
    if not body.original_text.strip():
        raise WriteError(422, "Write what was said, or paste the message.", field="original_text")
    if len(body.original_text) > TEXT_LIMIT:
        raise WriteError(422, f"The text can be at most {TEXT_LIMIT:,} characters.",
                         field="original_text")
    when = _as_utc(body.occurred_at)
    now = utcnow()
    if when > now + CLOCK_SKEW:
        raise WriteError(422, "The date can't be in the future.", field="occurred_at")

    owner = get_or_create_owner(session)
    entry = Communication(
        id=new_id(), owner_id=owner.id, application_id=application_id, contact_id=contact_id,
        channel=body.channel, direction=body.direction, occurred_at=when,
        original_text=body.original_text, source="manual",
        corrects_id=original.id if original else None)
    session.add(entry)
    if link is not None and (link.last_communication_at or datetime.min.replace(tzinfo=UTC)) < when:
        link.last_communication_at = when
    session.add(Activity(
        owner_id=owner.id, application_id=application_id, contact_id=contact_id,
        type="communication_logged", actor=Actor.ME, occurred_at=now,
        payload={"channel": body.channel, "direction": body.direction,
                 "correction": original is not None}))
    session.flush()
    pause_on_reply(session, entry, owner.id)  # FR-21: a reply pauses that contact's follow-up
    return _entries(session, [entry])[0]


def _transact(request: Request, work: Callable[[Session], dict[str, Any]]):
    try:
        with request.app.state.sessions() as session, session.begin():
            return work(session)
    except WriteError as exc:
        return problem(exc.status, exc.detail, **exc.extra)


def build_router() -> APIRouter:
    router = APIRouter()

    @router.post("/communications", status_code=201, response_model=None)
    def post_communication(body: NewCommunication, request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: log_communication(s, body))

    @router.get("/communications", response_model=None)
    def get_communications(
        request: Request,
        application_id: Annotated[str | None, Query(max_length=100)] = None,
        contact_id: Annotated[str | None, Query(max_length=100)] = None,
    ) -> dict | JSONResponse:
        if not application_id and not contact_id:
            return problem(422, "Give an application_id or a contact_id.")
        with request.app.state.sessions() as session:
            items = list_communications(session, application_id, contact_id)
        return {"total": len(items), "items": items}

    return router
