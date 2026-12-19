"""The contacts directory and the links to applications (spec 6.2, 9; FR-14, #41).

One row per real person. What belongs to one application and one person (their role on it, the
referral and connection status) lives on the link. Everything is saved in SQLite, one request per
transaction, with a timeline entry for each manual change.

Privacy (Q10): the phone number is returned only by the one-contact endpoint, never by the list or
by the application, and no timeline entry holds a value from an edit, only the field names.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.application_writes import WriteError
from app.applications import application_detail
from app.communications import list_communications
from app.db import get_or_create_owner
from app.followups import cancel_for_unlinked
from app.models import (
    Activity,
    Actor,
    Application,
    ApplicationContact,
    Contact,
    ContactType,
    new_id,
    utcnow,
)
from app.problems import problem

TEXT_LIMITS = {"name": 300, "email": 320, "company": 300, "designation": 200, "linkedin_url": 2000}
EDITABLE = ("name", "email", "phone_e164", "linkedin_url", "company", "designation",
            "contact_type", "notes")
CONTACT_TYPES = tuple(t.value for t in ContactType)
EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE = re.compile(r"^\+[1-9]\d{6,14}$")


# -- cleaning and the duplicate rule ----------------------------------------------------------


def _text(field: str, value: Any, required: bool = False) -> str | None:
    if value is not None and not isinstance(value, str):
        raise WriteError(422, f"{field} must be text.", field=field)
    text = value.strip() if value else None
    text = text or None
    if text is None and required:
        raise WriteError(422, f"{field} can't be empty.", field=field)
    limit = TEXT_LIMITS.get(field)
    if text is not None and limit is not None and len(text) > limit:
        raise WriteError(422, f"{field} can be at most {limit} characters.", field=field)
    return text


def clean_phone(value: Any) -> str | None:
    """+<country code><number>, digits only after the plus. Spaces, dots, dashes and brackets go."""
    text = _text("phone_e164", value)
    if text is None:
        return None
    squeezed = re.sub(r"[\s.\-()]", "", text)
    if not PHONE.match(squeezed):
        raise WriteError(
            422, "Enter the phone number with its country code, starting with +.",
            field="phone_e164",
        )
    return squeezed


def clean_linkedin(value: Any) -> str | None:
    text = _text("linkedin_url", value)
    if text is None:
        return None
    parts = urlsplit(text)
    if parts.scheme not in ("http", "https") or not parts.netloc:
        raise WriteError(422, "linkedin_url must be a web address starting with https://.",
                         field="linkedin_url")
    return text


def linkedin_key(url: str | None) -> str | None:
    """The same profile written differently (case, trailing slash, query) gives the same key."""
    if not url:
        return None
    parts = urlsplit(url)
    return f"{parts.netloc.lower()}{parts.path.rstrip('/').lower()}"


def clean(field: str, value: Any) -> Any:
    if field == "name":
        return _text(field, value, required=True)
    if field == "email":
        text = _text(field, value)
        if text is not None and not EMAIL.match(text):
            raise WriteError(422, "email must look like name@example.com.", field=field)
        return text
    if field == "phone_e164":
        return clean_phone(value)
    if field == "linkedin_url":
        return clean_linkedin(value)
    if field == "contact_type":
        if value is not None and value not in CONTACT_TYPES:
            raise WriteError(422, f"contact_type must be one of: {', '.join(CONTACT_TYPES)}.",
                             field=field)
        return value or None
    return _text(field, value)


def _check_duplicate(session: Session, fields: dict[str, Any], own_id: str | None) -> None:
    """Spec 6.2: duplicates match on email or LinkedIn URL. A match is a 409 naming the contact."""
    email = (fields.get("email") or "").lower()
    key = linkedin_key(fields.get("linkedin_url"))
    if not email and not key:
        return
    for other in session.scalars(select(Contact).where(Contact.id != (own_id or ""))):
        same_email = email and (other.email or "").lower() == email
        same_profile = key and linkedin_key(other.linkedin_url) == key
        if same_email or same_profile:
            raise WriteError(
                409, "Another contact already has this "
                + ("email." if same_email else "LinkedIn profile."),
                existing_contact_id=other.id, existing_name=other.name,
                matched="email" if same_email else "linkedin_url",
            )


# -- bodies ------------------------------------------------------------------------------------


class NewContact(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str
    email: str | None = None
    phone_e164: str | None = None
    linkedin_url: str | None = None
    company: str | None = None
    designation: str | None = None
    contact_type: str | None = None
    notes: str | None = None


class EditContact(BaseModel):
    """Only the fields sent are changed; sending null clears one (the name can't be cleared)."""

    model_config = ConfigDict(extra="forbid")
    name: str | None = None
    email: str | None = None
    phone_e164: str | None = None
    linkedin_url: str | None = None
    company: str | None = None
    designation: str | None = None
    contact_type: str | None = None
    notes: str | None = None


class NewLink(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role_on_application: str | None = None
    referral_status: Literal["none", "requested", "agreed", "submitted", "declined"] = "none"
    connection_status: Literal["none", "requested", "connected"] = "none"


class EditLink(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role_on_application: str | None = None
    referral_status: Literal["none", "requested", "agreed", "submitted", "declined"] | None = None
    connection_status: Literal["none", "requested", "connected"] | None = None
    # null clears the override, so the application's or the global interval applies again
    followup_interval_days: Annotated[int, Field(ge=1, le=365)] | None = None


# -- reads -------------------------------------------------------------------------------------


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _like(text: str) -> str:
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def list_contacts(session: Session, q: str | None, contact_type: str | None,
                  limit: int, offset: int) -> dict[str, Any]:
    where = []
    if q and q.strip():
        pattern = _like(q.strip())
        where.append(or_(*(col.ilike(pattern, escape="\\") for col in (
            Contact.name, Contact.email, Contact.company, Contact.designation))))
    if contact_type:
        where.append(Contact.contact_type == contact_type)
    total = session.scalar(select(func.count()).select_from(Contact).where(*where)) or 0
    rows = session.scalars(
        select(Contact).where(*where).order_by(func.lower(Contact.name), Contact.id)
        .limit(limit).offset(offset)
    ).all()
    linked = dict(session.execute(
        select(ApplicationContact.contact_id, func.count())
        .where(ApplicationContact.contact_id.in_([r.id for r in rows]))
        .group_by(ApplicationContact.contact_id)
    ).all()) if rows else {}
    return {"total": total, "items": [
        {"id": c.id, "name": c.name, "email": c.email, "company": c.company,
         "designation": c.designation, "contact_type": c.contact_type,
         "linkedin_url": c.linkedin_url, "linked_applications": linked.get(c.id, 0)}
        for c in rows
    ]}


def contact_detail(session: Session, contact_id: str) -> dict[str, Any] | None:
    c = session.get(Contact, contact_id)
    if c is None:
        return None
    links = session.execute(
        select(ApplicationContact, Application)
        .join(Application, Application.id == ApplicationContact.application_id)
        .where(ApplicationContact.contact_id == contact_id)
        .order_by(Application.company, Application.id)
    ).all()
    activity = session.scalars(
        select(Activity).where(Activity.contact_id == contact_id)
        .order_by(Activity.occurred_at.desc(), Activity.id)
    ).all()
    return {
        "id": c.id, "name": c.name, "email": c.email, "phone_e164": c.phone_e164,
        "linkedin_url": c.linkedin_url, "company": c.company, "designation": c.designation,
        "contact_type": c.contact_type, "notes": c.notes,
        "created_at": _iso(c.created_at), "updated_at": _iso(c.updated_at),
        "applications": [
            {"link_id": link.id, "application_id": a.id, "company": a.company, "role": a.role,
             "status": a.status, "role_on_application": link.role_on_application,
             "referral_status": link.referral_status,
             "connection_status": link.connection_status,
             "followup_interval_days": link.followup_interval_days,
             "last_communication_at": _iso(link.last_communication_at)}
            for link, a in links
        ],
        "activity": [
            {"id": a.id, "type": a.type, "actor": a.actor, "payload": a.payload,
             "occurred_at": _iso(a.occurred_at), "application_id": a.application_id}
            for a in activity
        ],
        "communications": list_communications(session, contact_id=contact_id),
    }


# -- writes ------------------------------------------------------------------------------------


def _log(session: Session, owner_id: str, kind: str, payload: dict[str, Any], now: datetime,
         contact_id: str, application_id: str | None = None) -> None:
    session.add(Activity(owner_id=owner_id, application_id=application_id, contact_id=contact_id,
                         type=kind, actor=Actor.ME, payload=payload, occurred_at=now))


def _contact(session: Session, contact_id: str) -> Contact:
    found = session.get(Contact, contact_id)
    if found is None:
        raise WriteError(404, "No such contact.")
    return found


def create_contact(session: Session, body: NewContact) -> dict[str, Any]:
    owner = get_or_create_owner(session)
    fields = {f: clean(f, getattr(body, f)) for f in EDITABLE}
    _check_duplicate(session, fields, None)
    now = utcnow()
    contact = Contact(id=new_id(), owner_id=owner.id, **fields)
    session.add(contact)
    session.flush()
    _log(session, owner.id, "contact_created", {}, now, contact.id)
    session.flush()
    found = contact_detail(session, contact.id)
    assert found is not None
    return found


def edit_contact(session: Session, contact_id: str, body: EditContact) -> dict[str, Any]:
    contact = _contact(session, contact_id)
    sent = body.model_fields_set
    if not sent:
        raise WriteError(422, "Nothing to change.")
    changes = {f: clean(f, getattr(body, f)) for f in EDITABLE if f in sent}
    changes = {f: v for f, v in changes.items() if v != getattr(contact, f)}
    if changes:
        _check_duplicate(session, {**{f: getattr(contact, f) for f in ("email", "linkedin_url")},
                                   **changes}, contact.id)
        for field, value in changes.items():
            setattr(contact, field, value)
        now = utcnow()
        contact.updated_at = now
        # Field names only: the values (a phone number, an email) don't go into the timeline.
        _log(session, get_or_create_owner(session).id, "contact_edited",
             {"fields": sorted(changes)}, now, contact.id)
    session.flush()
    found = contact_detail(session, contact_id)
    assert found is not None
    return found


def _app(session: Session, app_id: str) -> Application:
    found = session.get(Application, app_id)
    if found is None:
        raise WriteError(404, "No such application.")
    return found


def _link(session: Session, app_id: str, contact_id: str) -> ApplicationContact | None:
    return session.scalar(select(ApplicationContact).where(
        ApplicationContact.application_id == app_id, ApplicationContact.contact_id == contact_id))


def link_contact(session: Session, app_id: str, contact_id: str, body: NewLink) -> dict[str, Any]:
    _app(session, app_id)
    contact = _contact(session, contact_id)
    if _link(session, app_id, contact_id) is not None:
        raise WriteError(409, "This contact is already linked to this application.")
    owner = get_or_create_owner(session)
    role = _text("role_on_application", body.role_on_application)
    session.add(ApplicationContact(
        owner_id=owner.id, application_id=app_id, contact_id=contact_id,
        role_on_application=role, referral_status=body.referral_status,
        connection_status=body.connection_status))
    _log(session, owner.id, "contact_linked", {"contact_name": contact.name}, utcnow(),
         contact_id, app_id)
    session.flush()
    found = application_detail(session, app_id)
    assert found is not None
    return found


def edit_link(session: Session, app_id: str, contact_id: str, body: EditLink) -> dict[str, Any]:
    _app(session, app_id)
    contact = _contact(session, contact_id)
    link = _link(session, app_id, contact_id)
    if link is None:
        raise WriteError(404, "This contact is not linked to this application.")
    sent = body.model_fields_set
    if not sent:
        raise WriteError(422, "Nothing to change.")
    changed: list[str] = []
    for field in sent:
        value = getattr(body, field)
        if field == "role_on_application":
            value = _text(field, value)
        elif value is None and field != "followup_interval_days":
            raise WriteError(422, f"{field} can't be empty.", field=field)
        if value != getattr(link, field):
            setattr(link, field, value)
            changed.append(field)
    if changed:
        _log(session, get_or_create_owner(session).id, "contact_link_edited",
             {"contact_name": contact.name, "fields": sorted(changed)}, utcnow(),
             contact_id, app_id)
    session.flush()
    found = application_detail(session, app_id)
    assert found is not None
    return found


def unlink_contact(session: Session, app_id: str, contact_id: str) -> dict[str, Any]:
    _app(session, app_id)
    contact = _contact(session, contact_id)
    link = _link(session, app_id, contact_id)
    if link is None:
        raise WriteError(404, "This contact is not linked to this application.")
    cancel_for_unlinked(session, link)  # their open follow-ups end; history stays
    session.flush()
    session.delete(link)  # only the link: the person and any logged conversations stay
    _log(session, get_or_create_owner(session).id, "contact_unlinked",
         {"contact_name": contact.name}, utcnow(), contact_id, app_id)
    session.flush()
    found = application_detail(session, app_id)
    assert found is not None
    return found


# -- the routes --------------------------------------------------------------------------------


def _transact(request: Request, work: Callable[[Session], dict[str, Any]]):
    try:
        with request.app.state.sessions() as session, session.begin():
            return work(session)
    except WriteError as exc:
        return problem(exc.status, exc.detail, **exc.extra)


def build_router() -> APIRouter:
    router = APIRouter()

    @router.get("/contacts")
    def get_contacts(
        request: Request,
        q: Annotated[str | None, Query(max_length=200)] = None,
        contact_type: Literal["recruiter", "hr", "employee", "hiring_manager",
                              "referral_connection"] | None = None,
        limit: Annotated[int, Query(ge=1, le=1000)] = 500,
        offset: Annotated[int, Query(ge=0)] = 0,
    ) -> dict[str, Any]:
        with request.app.state.sessions() as session:
            return list_contacts(session, q, contact_type, limit, offset)

    @router.post("/contacts", status_code=201, response_model=None)
    def post_contact(body: NewContact, request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: create_contact(s, body))

    @router.get("/contacts/{contact_id}", response_model=None)
    def get_contact(contact_id: str, request: Request) -> dict | JSONResponse:
        with request.app.state.sessions() as session:
            found = contact_detail(session, contact_id)
        return found if found is not None else problem(404, "No such contact.")

    @router.patch("/contacts/{contact_id}", response_model=None)
    def patch_contact(contact_id: str, body: EditContact, request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: edit_contact(s, contact_id, body))

    @router.post("/applications/{app_id}/contacts/{contact_id}", status_code=201,
                 response_model=None)
    def post_link(app_id: str, contact_id: str, request: Request,
                  body: NewLink | None = None) -> dict | JSONResponse:
        return _transact(request, lambda s: link_contact(s, app_id, contact_id, body or NewLink()))

    @router.patch("/applications/{app_id}/contacts/{contact_id}", response_model=None)
    def patch_link(app_id: str, contact_id: str, body: EditLink,
                   request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: edit_link(s, app_id, contact_id, body))

    @router.delete("/applications/{app_id}/contacts/{contact_id}", response_model=None)
    def delete_link(app_id: str, contact_id: str, request: Request) -> dict | JSONResponse:
        return _transact(request, lambda s: unlink_contact(s, app_id, contact_id))

    return router
