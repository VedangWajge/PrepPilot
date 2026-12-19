"""The rules that follow-ups share (spec 7.6, FR-19 to FR-21): dates, intervals and reply pauses.

- Dates are India dates (Asia/Kolkata, UTC+5:30, no daylight saving).
- A follow-up is *stored* as scheduled, paused, done or cancelled. "Due" and "overdue" are worked
  out from today's date whenever it is read, so nothing needs a background job.
- Once an application has any follow-up row, those rows decide its next date. Before that, the
  Sheet's column M date (`application.next_followup_on`) still shows, so old dates keep working
  until a follow-up is scheduled. The app never changes column M itself (the script path, R1).
- Finished applications (Accepted, Rejected, Withdrawn, Ghosted) have no reminders.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from sqlalchemy import case, exists, func, select
from sqlalchemy.orm import Session

from app.models import (
    Activity,
    Actor,
    Application,
    ApplicationContact,
    Communication,
    Followup,
    FollowupState,
    utcnow,
)
from app.settings_store import get_setting

INDIA = timezone(timedelta(hours=5, minutes=30))
CLOSED = ("Accepted", "Rejected", "Withdrawn", "Ghosted")
DEFAULT_INTERVAL = 7
MAX_INTERVAL = 365
INTERVAL_SETTING = "followup_interval_days"
OPEN_STATES = (FollowupState.SCHEDULED.value, FollowupState.PAUSED_REPLY_RECEIVED.value)


def today_in_india(now: datetime) -> date:
    return now.astimezone(INDIA).date()


def default_interval(session: Session) -> int:
    value = get_setting(session, INTERVAL_SETTING, DEFAULT_INTERVAL)
    return value if isinstance(value, int) and 0 < value <= MAX_INTERVAL else DEFAULT_INTERVAL


def effective_due_expr():
    """SQL: the date that decides this application's next reminder, or NULL."""
    scheduled = (
        select(func.min(Followup.due_on))
        .where(Followup.application_id == Application.id,
               Followup.state == FollowupState.SCHEDULED.value)
        .correlate(Application).scalar_subquery()
    )
    has_rows = exists(select(Followup.id).where(Followup.application_id == Application.id))
    return case((has_rows, scheduled), else_=Application.next_followup_on)


def paused_exists():
    """SQL: this application has a follow-up waiting for review after a reply."""
    return exists(select(Followup.id).where(
        Followup.application_id == Application.id,
        Followup.state == FollowupState.PAUSED_REPLY_RECEIVED.value))


def effective_followups(
    session: Session, apps: list[Application],
) -> dict[str, tuple[date | None, bool]]:
    """For each application: (the date that decides its next reminder, a reply is waiting)."""
    if not apps:
        return {}
    ids = [a.id for a in apps]
    have = set(session.scalars(select(Followup.application_id)
                               .where(Followup.application_id.in_(ids)).distinct()))
    due: dict[str, date] = {}
    paused: set[str] = set()
    for app_id, state, due_on in session.execute(
        select(Followup.application_id, Followup.state, Followup.due_on)
        .where(Followup.application_id.in_(ids), Followup.state.in_(OPEN_STATES))
    ):
        if state == FollowupState.PAUSED_REPLY_RECEIVED.value:
            paused.add(app_id)
        elif app_id not in due or due_on < due[app_id]:
            due[app_id] = due_on
    return {a.id: ((due.get(a.id) if a.id in have else a.next_followup_on), a.id in paused)
            for a in apps}


def pause_on_reply(session: Session, reply: Communication, owner_id: str) -> int:
    """FR-21: an inbound message from a linked contact, dated after the last message we sent them
    (or after the follow-up was made, if we sent none), pauses that contact's open follow-up."""
    if reply.direction != "inbound" or not reply.application_id or not reply.contact_id:
        return 0
    link = session.scalar(select(ApplicationContact).where(
        ApplicationContact.application_id == reply.application_id,
        ApplicationContact.contact_id == reply.contact_id))
    if link is None:
        return 0
    last_sent = session.scalar(select(func.max(Communication.occurred_at)).where(
        Communication.application_id == reply.application_id,
        Communication.contact_id == reply.contact_id,
        Communication.direction == "outbound"))
    paused = 0
    for item in session.scalars(select(Followup).where(
            Followup.application_id == reply.application_id,
            Followup.application_contact_id == link.id,
            Followup.state == FollowupState.SCHEDULED.value)):
        if reply.occurred_at > (last_sent or item.created_at):
            item.state = FollowupState.PAUSED_REPLY_RECEIVED.value
            session.add(Activity(
                owner_id=owner_id, application_id=item.application_id, contact_id=reply.contact_id,
                type="followup_paused", actor=Actor.ME, occurred_at=utcnow(),
                payload={"followup_id": item.id, "reason": "reply_received"}))
            paused += 1
    return paused
