"""The dashboard's numbers and lists (spec 9, FR-9). Read-only, from the same tables as the list.

Rules this file fixes, so the screen and the tests agree:
- Dates are India dates (Asia/Kolkata, UTC+5:30, no daylight saving).
- "+N this week" counts applications whose applied date is in the last 7 days, today included.
- A follow-up is due when its date is today or earlier (overdue), and the application is still open:
  Accepted, Rejected, Withdrawn and Ghosted ones are finished, so their dates are not reminders.
- The application has no interview date field, so "upcoming" lists the open applications at an
  assessment or interview stage, soonest next follow-up date first, undated ones last.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import viewer
from app.applications import ApplicationSummary, summaries
from app.followup_rules import (
    CLOSED,
    INDIA,
    effective_due_expr,
    paused_exists,
    today_in_india,
)
from app.models import Activity, Application
from app.statuses import STATUSES

__all__ = ["CLOSED", "INDIA", "today_in_india"]
UPCOMING_STATUSES = ("Assessment", "Interview Scheduled", "Technical Interview", "HR Interview")
LIST_LIMIT = 20  # rows in each dashboard list; FR-9 asks for the last 20 activity rows


def _now() -> datetime:
    return datetime.now(UTC)


class StatusCount(BaseModel):
    status: str
    count: int


class AppList(BaseModel):
    total: int  # rows that match, before the list is cut to LIST_LIMIT
    items: list[ApplicationSummary]


class Followups(AppList):
    due_today: int
    overdue: int


class ActivityItem(BaseModel):
    id: str
    type: str
    actor: str
    payload: dict[str, Any] | None
    occurred_at: datetime
    application_id: str | None
    company: str | None
    role: str | None


class Dashboard(BaseModel):
    today: date
    total: int
    added_this_week: int
    by_status: list[StatusCount]  # the 15 statuses in pipeline order, zeros included
    other_status: int  # no status, or one that is not among the 15
    followups: Followups
    upcoming: AppList
    needs_review: AppList
    reply_received: AppList  # a follow-up is paused after a reply and waits for review (FR-21)
    recent_activity: list[ActivityItem]


def _apps(session: Session, where: list, order: list) -> AppList:
    total = session.scalar(select(func.count()).select_from(Application).where(*where)) or 0
    query = select(Application).where(*where).order_by(*order).limit(LIST_LIMIT)
    rows = session.scalars(query).all()
    return AppList(total=total, items=summaries(session, list(rows)))


def build_dashboard(session: Session, now: datetime) -> Dashboard:
    today = today_in_india(now)

    def count(*where) -> int:
        return session.scalar(select(func.count()).select_from(Application).where(*where)) or 0

    by_status = dict(session.execute(
        select(Application.status, func.count()).group_by(Application.status)).all())
    counts = [StatusCount(status=s, count=by_status.get(s, 0)) for s in STATUSES]
    other = sum(n for s, n in by_status.items() if s not in STATUSES)

    open_ = Application.status.not_in(CLOSED) | Application.status.is_(None)
    next_on = effective_due_expr()
    dated = next_on.is_not(None)
    due_list = _apps(session, [dated, next_on <= today, open_],
                     [next_on, Application.company, Application.id])
    followups = Followups(
        total=due_list.total, items=due_list.items,
        due_today=count(dated, next_on == today, open_),
        overdue=count(dated, next_on < today, open_),
    )

    upcoming = _apps(
        session, [Application.status.in_(UPCOMING_STATUSES)],
        [next_on.is_(None), next_on, Application.company, Application.id])
    replies = _apps(session, [paused_exists(), open_],
                    [Application.updated_at.desc(), Application.id])
    review = _apps(session, [Application.needs_review.is_(True)],
                   [Application.updated_at.desc(), Application.id])

    rows = session.execute(
        select(Activity, Application.company, Application.role)
        .outerjoin(Application, Activity.application_id == Application.id)
        .order_by(Activity.occurred_at.desc(), Activity.id)
        .limit(LIST_LIMIT)
    ).all()
    recent = [
        ActivityItem(id=a.id, type=a.type, actor=a.actor, payload=a.payload or None,
                     occurred_at=a.occurred_at, application_id=a.application_id,
                     company=company, role=role)
        for a, company, role in rows
    ]

    return Dashboard(
        today=today,
        total=count(),
        added_this_week=count(Application.applied_on >= today - timedelta(days=6),
                              Application.applied_on <= today),
        by_status=counts, other_status=other,
        followups=followups, upcoming=upcoming, needs_review=review, reply_received=replies,
        recent_activity=recent,
    )


def build_router() -> APIRouter:
    router = APIRouter(prefix="/dashboard")

    @router.get("")
    def get_dashboard(request: Request) -> Dashboard:
        with request.app.state.sessions() as session:
            result = build_dashboard(session, _now())
        return viewer.dashboard(result) if viewer.is_viewer(request) else result

    return router
