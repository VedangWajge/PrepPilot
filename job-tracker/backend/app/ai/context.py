"""The context builder (spec 10.2): the six sources a draft or a summary may use.

| # | Source                                                  | State today                     |
| 1 | Earlier Gmail threads                                   | unavailable (no Gmail access)   |
| 2 | LinkedIn messages logged by hand                        | built                           |
| 3 | LinkedIn messages captured by the extension             | unavailable (no extension)      |
| 4 | Application details and the job description             | built                           |
| 5 | Earlier follow-ups, referral requests and replies       | built                           |
| 6 | Updates entered by hand, and approved summaries only    | built                           |

Each logged communication appears once, under the first source that fits it: 2 (LinkedIn), then 5
(a reply), then 6. Unapproved summaries are never included. The newest communication is marked
"most recent". Items carry their text word for word; the owner can include, exclude or edit them
in the preview, and the stored original is never changed.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    Application,
    ApplicationContact,
    Communication,
    CommunicationSummary,
    Contact,
    Followup,
    SummaryState,
)

SOURCES = {
    1: "Earlier Gmail threads",
    2: "LinkedIn messages you logged",
    3: "LinkedIn messages from the extension",
    4: "Application details and job description",
    5: "Earlier follow-ups, referral requests and replies",
    6: "Updates you entered by hand",
}
UNAVAILABLE = {
    1: "Needs Gmail access, which this app does not have.",
    3: "Needs the Chrome extension, which is not built.",
}
MAX_COMMUNICATIONS = 30
MAX_JOB_DESCRIPTION = 3000


@dataclass
class ContextItem:
    id: str
    source: int
    label: str  # what kind of thing it is, for the preview
    text: str
    occurred_at: datetime | None = None
    contact_name: str | None = None
    most_recent: bool = False
    communication_id: str | None = None
    include: bool = True


@dataclass
class Context:
    items: list[ContextItem]
    application_id: str | None
    contact_id: str | None
    contact_name: str | None  # who the draft is to, if one contact
    people: list[tuple[str | None, str | None, str | None, str | None]]  # name, email, phone, url


def pretty(day: date | datetime | None) -> str:
    if day is None:
        return "no date"
    return f"{day.day} {day.strftime('%b %Y')}"


def _when(stamp: datetime) -> datetime:
    return stamp if stamp.tzinfo else stamp.replace(tzinfo=UTC)


def _application_text(app: Application) -> str:
    rows = [
        ("Company", app.company), ("Job title", app.role), ("Location", app.location),
        ("Work mode", app.work_mode), ("Source", app.source), ("Status", app.status),
        ("Applied on", pretty(app.applied_on) if app.applied_on else None),
    ]
    lines = [f"{name}: {value}" for name, value in rows if value]
    if app.job_description:
        lines.append("Job description:\n" + app.job_description.strip()[:MAX_JOB_DESCRIPTION])
    return "\n".join(lines)


def _next_id(counters: dict[int, int], source: int) -> str:
    counters[source] = counters.get(source, 0) + 1
    return f"S{source}-{counters[source]}"


def _source_of(comm: Communication) -> int:
    if comm.channel == "linkedin":
        return 2
    return 5 if comm.direction == "inbound" else 6


def _communication_item(comm: Communication, names: dict[str, str], counters: dict[int, int]
                        ) -> ContextItem:
    source = _source_of(comm)
    way = {"inbound": "received", "outbound": "sent"}.get(comm.direction, "")
    return ContextItem(
        id=_next_id(counters, source), source=source,
        label=f"{comm.channel.replace('_', ' ')}{', ' + way if way else ''}",
        text=comm.original_text, occurred_at=_when(comm.occurred_at),
        contact_name=names.get(comm.contact_id or ""), communication_id=comm.id)


def build_context(session: Session, *, application_id: str | None, contact_id: str | None,
                  communication_id: str | None = None) -> Context:
    """The items for a follow-up draft (an application, with one contact if given), or for the
    summary of one communication."""
    counters: dict[int, int] = {}
    items: list[ContextItem] = []
    app = session.get(Application, application_id) if application_id else None
    contact = session.get(Contact, contact_id) if contact_id else None

    if communication_id:
        comm = session.get(Communication, communication_id)
        if comm is not None:
            app = session.get(Application, comm.application_id) if comm.application_id else None
            contact = session.get(Contact, comm.contact_id) if comm.contact_id else None
            names = {contact.id: contact.name} if contact else {}
            items.append(_communication_item(comm, names, counters))
    else:
        if app is not None:
            items.append(ContextItem(id=_next_id(counters, 4), source=4, label="application",
                                     text=_application_text(app)))
        link = None
        if app is not None and contact is not None:
            link = session.scalar(select(ApplicationContact).where(
                ApplicationContact.application_id == app.id,
                ApplicationContact.contact_id == contact.id))
        if contact is not None:
            who = [f"Name: {contact.name}"]
            for name, value in (("Job title", contact.designation), ("Company", contact.company)):
                if value:
                    who.append(f"{name}: {value}")
            if link is not None:
                who.append(f"Referral: {link.referral_status}")
                who.append(f"Connection: {link.connection_status}")
                if link.role_on_application:
                    who.append(f"Their part in this application: {link.role_on_application}")
            items.append(ContextItem(id=_next_id(counters, 5), source=5, label="the person",
                                     text="\n".join(who), contact_name=contact.name))
        if app is not None:
            for f in session.scalars(select(Followup).where(
                    Followup.application_id == app.id,
                    Followup.state.in_(("done", "cancelled"))).order_by(Followup.due_on.desc())):
                line = f"Follow-up due {pretty(f.due_on)}: {f.state}"
                if f.state == "done" and f.completed_at:
                    line += f" on {pretty(f.completed_at)}"
                if f.channel_used:
                    line += f" by {f.channel_used.replace('_', ' ')}"
                items.append(ContextItem(id=_next_id(counters, 5), source=5,
                                         label="earlier follow-up", text=line))
        comms = []
        if app is not None:
            comms = list(session.scalars(select(Communication).where(
                Communication.application_id == app.id,
                Communication.source == "manual").order_by(
                    Communication.occurred_at.desc(), Communication.id).limit(MAX_COMMUNICATIONS)))
        if contact is not None:
            comms = [c for c in comms if c.contact_id in (None, contact.id)]
        names = {c.id: c.name for c in session.scalars(select(Contact).where(
            Contact.id.in_({c.contact_id for c in comms if c.contact_id})))} if comms else {}
        summaries: dict[str, list[CommunicationSummary]] = {}
        if comms:
            for s in session.scalars(select(CommunicationSummary).where(
                    CommunicationSummary.communication_id.in_([c.id for c in comms]),
                    CommunicationSummary.state == SummaryState.APPROVED.value)):
                summaries.setdefault(s.communication_id, []).append(s)
        for index, comm in enumerate(comms):
            item = _communication_item(comm, names, counters)
            item.most_recent = index == 0
            items.append(item)
            for s in summaries.get(comm.id, []):
                items.append(ContextItem(
                    id=_next_id(counters, 6), source=6, label="approved summary (AI-generated)",
                    text=s.text, occurred_at=_when(comm.occurred_at),
                    contact_name=names.get(comm.contact_id or ""), communication_id=comm.id))

    people = []
    if contact is not None:
        people.append((contact.name, contact.email, contact.phone_e164, contact.linkedin_url))
    # Everyone linked to the application can be named in its messages, so mask them all.
    if app is not None:
        for row in session.scalars(select(Contact).join(
                ApplicationContact, ApplicationContact.contact_id == Contact.id).where(
                ApplicationContact.application_id == app.id)):
            entry = (row.name, row.email, row.phone_e164, row.linkedin_url)
            if entry not in people:
                people.append(entry)
    return Context(items=items, application_id=app.id if app else None,
                   contact_id=contact.id if contact else None,
                   contact_name=contact.name if contact else None, people=people)
