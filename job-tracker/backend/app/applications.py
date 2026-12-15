"""Read-only application endpoints for the dashboard (spec Â§9: FR-10, FR-11, FR-12, FR-13).

Nothing here writes. Edits, status changes and clearing Needs Review go through the Apps Script
(`api*` functions, #36), so they wait for R1.
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models import Activity, Application, ApplicationContact, Communication, Contact
from app.problems import problem

SORT_FIELDS = {
    "company": Application.company,
    "role": Application.role,
    "status": Application.status,
    "applied_on": Application.applied_on,
    "next_followup_on": Application.next_followup_on,
    "location": Application.location,
    "work_mode": Application.work_mode,
    "needs_review": Application.needs_review,
    "updated_at": Application.updated_at,
}
SortKey = Literal[
    "company", "-company", "role", "-role", "status", "-status", "applied_on", "-applied_on",
    "next_followup_on", "-next_followup_on", "location", "-location", "work_mode", "-work_mode",
    "needs_review", "-needs_review", "updated_at", "-updated_at",
]


class ApplicationSummary(BaseModel):
    id: str
    company: str
    role: str | None
    location: str | None
    work_mode: str | None
    source: str | None
    job_link: str | None
    applied_on: date | None
    status: str | None
    resume_label: str | None
    next_followup_on: date | None
    last_communication_on: date | None
    salary: str | None
    needs_review: bool
    review_reason: str | None
    updated_at: datetime


class ApplicationList(BaseModel):
    total: int  # rows that match the filters (before limit and offset)
    items: list[ApplicationSummary]


def _like_pattern(text: str) -> str:
    """A LIKE pattern that matches `text` literally (the escape character is a backslash)."""
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _order_by(sort: str):
    descending = sort.startswith("-")
    column = SORT_FIELDS[sort.lstrip("-")]
    ordered = column.desc() if descending else column.asc()
    # Empty values go last either way, and the id makes the order the same on every request.
    return [column.is_(None), ordered, Application.id]


def list_applications(
    session: Session,
    statuses: list[str],
    needs_review: bool | None,
    q: str | None,
    sort: str,
    limit: int,
    offset: int,
) -> ApplicationList:
    # A row that has left the Sheet is not shown (sync marks it; the row is kept, not deleted).
    where = [Application.deleted_in_sheet_at.is_(None)]
    if statuses:
        where.append(Application.status.in_(statuses))
    if needs_review is not None:
        where.append(Application.needs_review.is_(needs_review))
    if q and q.strip():
        pattern = _like_pattern(q.strip())
        where.append(or_(*(
            col.ilike(pattern, escape="\\")
            for col in (Application.company, Application.role, Application.location)
        )))
    total = session.scalar(select(func.count()).select_from(Application).where(*where)) or 0
    rows = session.scalars(
        select(Application).where(*where).order_by(*_order_by(sort)).limit(limit).offset(offset)
    ).all()
    items = [ApplicationSummary.model_validate(r, from_attributes=True) for r in rows]
    return ApplicationList(total=total, items=items)


def application_detail(session: Session, app_id: str) -> dict[str, Any] | None:
    app = session.get(Application, app_id)
    if app is None or app.deleted_in_sheet_at is not None:
        return None
    contacts = session.execute(
        select(ApplicationContact, Contact)
        .join(Contact, Contact.id == ApplicationContact.contact_id)
        .where(ApplicationContact.application_id == app_id)
        .order_by(Contact.name, ApplicationContact.id)
    ).all()
    communications = session.scalars(
        select(Communication).where(Communication.application_id == app_id)
        .order_by(Communication.occurred_at.desc(), Communication.id)
    ).all()
    activity = session.scalars(
        select(Activity).where(Activity.application_id == app_id)
        .order_by(Activity.occurred_at.desc(), Activity.id)
    ).all()
    return {
        **ApplicationSummary.model_validate(app, from_attributes=True).model_dump(mode="json"),
        "legacy_contact": app.legacy_contact,
        "sheet_notes": app.sheet_notes,  # column P, shown read-only (C4)
        "notes_long": app.notes_long,
        "job_description": app.job_description,
        "sheet_synced_at": _iso(app.sheet_synced_at),
        "created_at": _iso(app.created_at),
        # No phone number: the dashboard doesn't need it, and it stays in the database (Q10).
        "contacts": [
            {
                "link_id": link.id, "contact_id": c.id, "name": c.name, "email": c.email,
                "linkedin_url": c.linkedin_url, "company": c.company, "designation": c.designation,
                "contact_type": c.contact_type, "role_on_application": link.role_on_application,
                "referral_status": link.referral_status,
                "connection_status": link.connection_status,
                "last_communication_at": _iso(link.last_communication_at),
            }
            for link, c in contacts
        ],
        "communications": [
            {"id": m.id, "channel": m.channel, "direction": m.direction, "source": m.source,
             "occurred_at": _iso(m.occurred_at), "original_text": m.original_text}
            for m in communications
        ],
        "activity": [
            {"id": a.id, "type": a.type, "actor": a.actor, "payload": a.payload,
             "occurred_at": _iso(a.occurred_at)}
            for a in activity
        ],
    }


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def build_router() -> APIRouter:
    router = APIRouter(prefix="/applications")

    @router.get("")
    def get_applications(
        request: Request,
        status: Annotated[list[str] | None, Query(max_length=20)] = None,
        needs_review: bool | None = None,
        q: Annotated[str | None, Query(max_length=200)] = None,
        sort: SortKey = "-applied_on",
        limit: Annotated[int, Query(ge=1, le=1000)] = 500,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> ApplicationList:
        with request.app.state.sessions() as session:
            return list_applications(session, status or [], needs_review, q, sort, limit, offset)

    @router.get("/{app_id}", response_model=None)
    def get_application(app_id: str, request: Request) -> dict | JSONResponse:
        with request.app.state.sessions() as session:
            found = application_detail(session, app_id)
        return found if found is not None else problem(404, "No such application.")

    return router
