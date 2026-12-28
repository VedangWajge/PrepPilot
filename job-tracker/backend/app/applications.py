"""Read-only application endpoints for the dashboard (spec Â§9: FR-10, FR-11, FR-12, FR-13).

Nothing here writes; the changes are in `application_writes.py`. Applications whose Sheet row
was removed are kept and shown, with `removed_from_sheet_at` set (decision C10).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app import viewer
from app.communications import list_communications
from app.followup_rules import effective_due_expr, effective_followups
from app.followups import list_followups
from app.models import (
    Activity,
    Application,
    ApplicationContact,
    Contact,
    IntakeSuggestion,
    SuggestionState,
)
from app.problems import problem

SORT_FIELDS = {
    "company": Application.company,
    "role": Application.role,
    "status": Application.status,
    "applied_on": Application.applied_on,
    "next_followup_on": Application.next_followup_on,
    "followup_due_on": effective_due_expr(),
    "location": Application.location,
    "work_mode": Application.work_mode,
    "needs_review": Application.needs_review,
    "updated_at": Application.updated_at,
}
SortKey = Literal[
    "company", "-company", "role", "-role", "status", "-status", "applied_on", "-applied_on",
    "next_followup_on", "-next_followup_on", "followup_due_on", "-followup_due_on",
    "location", "-location", "work_mode", "-work_mode",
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
    next_followup_on: date | None  # the Sheet's column M, as synced; the edit form changes this
    # What decides the next reminder: the app's follow-ups once it has any, else column M.
    followup_due_on: date | None = None
    reply_received: bool = False  # a follow-up is paused after a reply, waiting for review
    last_communication_on: date | None
    salary: str | None
    needs_review: bool
    review_reason: str | None
    updated_at: datetime
    removed_from_sheet_at: datetime | None = None  # the Sheet row was removed; the app keeps it
    pending_suggestions: int = 0  # Sheet changes waiting for the owner (C10)


def _pending_counts(session: Session, ids: list[str]) -> dict[str, int]:
    if not ids:
        return {}
    rows = session.execute(
        select(IntakeSuggestion.application_id, func.count())
        .where(IntakeSuggestion.application_id.in_(ids),
               IntakeSuggestion.state == SuggestionState.PENDING)
        .group_by(IntakeSuggestion.application_id)
    ).all()
    return dict(rows)  # type: ignore[arg-type]


def _summary(app: Application, pending: int,
             followup: tuple[date | None, bool] | None = None) -> ApplicationSummary:
    found = ApplicationSummary.model_validate(app, from_attributes=True)
    due, replied = followup if followup is not None else (app.next_followup_on, False)
    return found.model_copy(update={"removed_from_sheet_at": app.deleted_in_sheet_at,
                                    "pending_suggestions": pending,
                                    "followup_due_on": due, "reply_received": replied})


def summaries(session: Session, rows: list[Application]) -> list[ApplicationSummary]:
    pending = _pending_counts(session, [r.id for r in rows])
    due = effective_followups(session, rows)
    return [_summary(r, pending.get(r.id, 0), due.get(r.id)) for r in rows]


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
    exclude_statuses: list[str],
    needs_review: bool | None,
    q: str | None,
    sort: str,
    limit: int,
    offset: int,
) -> ApplicationList:
    where = []
    if statuses:
        where.append(Application.status.in_(statuses))
    if exclude_statuses:
        # An application with no status is kept: NOT IN alone would drop it (NULL).
        where.append(or_(Application.status.is_(None), Application.status.not_in(exclude_statuses)))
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
    return ApplicationList(total=total, items=summaries(session, list(rows)))


def application_detail(session: Session, app_id: str) -> dict[str, Any] | None:
    app = session.get(Application, app_id)
    if app is None:
        return None
    suggestions = session.scalars(
        select(IntakeSuggestion)
        .where(IntakeSuggestion.application_id == app_id,
               IntakeSuggestion.state == SuggestionState.PENDING)
        .order_by(IntakeSuggestion.created_at, IntakeSuggestion.id)
    ).all()
    contacts = session.execute(
        select(ApplicationContact, Contact)
        .join(Contact, Contact.id == ApplicationContact.contact_id)
        .where(ApplicationContact.application_id == app_id)
        .order_by(Contact.name, ApplicationContact.id)
    ).all()
    communications = list_communications(session, application_id=app_id)
    activity = session.scalars(
        select(Activity).where(Activity.application_id == app_id)
        .order_by(Activity.occurred_at.desc(), Activity.id)
    ).all()
    return {
        **_summary(app, len(suggestions), effective_followups(session, [app])[app.id])
        .model_dump(mode="json"),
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
                "followup_interval_days": link.followup_interval_days,
                "last_communication_at": _iso(link.last_communication_at),
            }
            for link, c in contacts
        ],
        "communications": communications,
        "followup_interval_days": app.followup_interval_days,
        "followups": list_followups(session, application_id=app_id, state="all"),
        "suggestions": [
            {"id": x.id, "field": x.field, "app_value": x.app_value, "sheet_value": x.sheet_value,
             "sheet_app_id": x.sheet_app_id, "created_at": _iso(x.created_at)}
            for x in suggestions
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
        exclude_status: Annotated[list[str] | None, Query(max_length=20)] = None,
        needs_review: bool | None = None,
        q: Annotated[str | None, Query(max_length=200)] = None,
        sort: SortKey = "-applied_on",
        limit: Annotated[int, Query(ge=1, le=1000)] = 500,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> ApplicationList:
        with request.app.state.sessions() as session:
            return list_applications(
                session, status or [], exclude_status or [], needs_review, q, sort, limit, offset
            )

    @router.get("/{app_id}", response_model=None)
    def get_application(app_id: str, request: Request) -> dict | JSONResponse:
        with request.app.state.sessions() as session:
            found = application_detail(session, app_id)
        if found is None:
            return problem(404, "No such application.")
        return viewer.application_detail(found) if viewer.is_viewer(request) else found

    return router
