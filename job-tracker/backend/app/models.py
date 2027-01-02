"""SQLAlchemy models for the tables SQLite owns (spec 6.2).

Conventions
- Every id is a UUID string. `application.id` is the App ID that the Apps Script writes to
  Sheet column R, so it is stored exactly as the Sheet has it.
- Every table except `user` has `owner_id` (one user row in Phase 1; ready for more).
- Timestamps are timezone-aware UTC. A naive datetime is refused (see UTCDateTime).
- Fixed vocabularies are plain strings with a CHECK constraint, so they port to Postgres and
  change with an ordinary migration.
- `application.status`, `work_mode` and the other cached Sheet fields have no CHECK: the Sheet
  is the source of truth and may hold a value the app doesn't know. Sync flags it instead.
- Deleting is done by the app, not by cascades, except for `application_contact` links.
"""

from __future__ import annotations

import enum
import threading
import uuid
from datetime import UTC, date, datetime, timedelta
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    MetaData,
    String,
    Text,
    UniqueConstraint,
    event,
    inspect,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator

NAMING_CONVENTION = {
    "ix": "ix_%(table_name)s_%(column_0_name)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class ImmutableError(Exception):
    """A row or field that must never change was changed."""


class UTCDateTime(TypeDecorator):
    """A timezone-aware UTC datetime. SQLite drops the zone, so it is restored on the way out."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("Use a timezone-aware datetime (UTC); got a naive one.")
        return value.astimezone(UTC)

    def process_result_value(self, value: datetime | None, dialect: Any) -> datetime | None:
        if value is None:
            return None
        return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


_clock_lock = threading.Lock()
_last_now = datetime.min.replace(tzinfo=UTC)


def utcnow() -> datetime:
    """The time now, never the same twice in one process. Rows are listed by their timestamps,
    and Windows reports the time in steps of about 16 ms, so rows written one after another would
    tie and fall back to the order of their random ids."""
    global _last_now
    with _clock_lock:
        now = datetime.now(UTC)
        # Nudge past a tie or a tiny step back only: follow a real clock correction.
        if timedelta(0) <= _last_now - now < timedelta(seconds=1):
            now = _last_now + timedelta(microseconds=1)
        _last_now = now
        return now


def new_id() -> str:
    return str(uuid.uuid4())


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


# -- fixed vocabularies ----------------------------------------------------------------------


class ContactType(enum.StrEnum):
    RECRUITER = "recruiter"
    HR = "hr"
    EMPLOYEE = "employee"
    HIRING_MANAGER = "hiring_manager"
    REFERRAL_CONNECTION = "referral_connection"


class ReferralStatus(enum.StrEnum):
    NONE = "none"
    REQUESTED = "requested"
    AGREED = "agreed"
    SUBMITTED = "submitted"
    DECLINED = "declined"


class ConnectionStatus(enum.StrEnum):
    NONE = "none"
    REQUESTED = "requested"
    CONNECTED = "connected"


class Channel(enum.StrEnum):
    EMAIL = "email"
    LINKEDIN = "linkedin"
    WHATSAPP = "whatsapp"
    PHONE = "phone"
    IN_PERSON = "in_person"
    OTHER = "other"


class Direction(enum.StrEnum):
    INBOUND = "inbound"
    OUTBOUND = "outbound"
    UNKNOWN = "unknown"


class CommunicationSource(enum.StrEnum):
    MANUAL = "manual"
    GMAIL = "gmail"
    EXTENSION = "extension"


class SummaryState(enum.StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REJECTED = "rejected"


class FollowupState(enum.StrEnum):
    SCHEDULED = "scheduled"
    DUE = "due"
    PAUSED_REPLY_RECEIVED = "paused_reply_received"
    DONE = "done"
    CANCELLED = "cancelled"


class DraftKind(enum.StrEnum):
    FOLLOWUP = "followup"
    SUMMARY = "summary"


class DraftState(enum.StrEnum):
    GENERATED = "generated"
    EDITED = "edited"
    USED = "used"
    DISCARDED = "discarded"


class SuggestionState(enum.StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    DISMISSED = "dismissed"


class Actor(enum.StrEnum):
    ME = "me"
    APPS_SCRIPT = "apps_script"
    SYNC = "sync"


def one_of(column: str, vocabulary: type[enum.StrEnum], nullable: bool = False) -> str:
    values = ", ".join(f"'{v.value}'" for v in vocabulary)
    test = f"{column} IN ({values})"
    return f"{column} IS NULL OR {test}" if nullable else test


# -- shared columns --------------------------------------------------------------------------


class IdAndTimestamps:
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, onupdate=utcnow)


class Owned(IdAndTimestamps):
    owner_id: Mapped[str] = mapped_column(ForeignKey("user.id"), index=True)


# -- tables ----------------------------------------------------------------------------------


class User(IdAndTimestamps, Base):
    """One person. The first row is the owner (the admin) and holds the data that existed before
    there were accounts. A hosted site adds a row for each Google account that signs in."""

    __tablename__ = "user"
    __table_args__ = (
        CheckConstraint("email IS NULL OR email = lower(email)", name="email_is_lower_case"),
    )

    display_name: Mapped[str] = mapped_column(String(200), default="Me")
    timezone: Mapped[str] = mapped_column(String(64), default="Asia/Kolkata")
    email: Mapped[str | None] = mapped_column(String(320), unique=True)  # their Google address
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)  # may invite and remove people
    disabled_at: Mapped[datetime | None] = mapped_column(UTCDateTime)  # set: cannot sign in
    last_login_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Share(IdAndTimestamps, Base):
    """One person lets another look at their tracker, read-only (decision C13). The other person is
    named by their Google address, so the share can exist before they have an account. This is not
    an `Owned` table: the person being shared with must be able to read it too."""

    __tablename__ = "share"
    __table_args__ = (
        UniqueConstraint("sharer_id", "email", name="uq_share_sharer_email"),
        CheckConstraint("email = lower(email)", name="email_is_lower_case"),
    )

    sharer_id: Mapped[str] = mapped_column(ForeignKey("user.id"), index=True)
    email: Mapped[str] = mapped_column(String(320), index=True)


class Invite(IdAndTimestamps, Base):
    """An address the admin has let in while the site is invite-only. Removed once it signs in."""

    __tablename__ = "invite"
    __table_args__ = (
        CheckConstraint("email = lower(email)", name="email_is_lower_case"),
    )

    email: Mapped[str] = mapped_column(String(320), unique=True)
    invited_by: Mapped[str | None] = mapped_column(ForeignKey("user.id"))


class Resume(Owned, Base):
    """A resume is a label with an optional local path or link; no file is uploaded [Q13]."""

    __tablename__ = "resume"
    __table_args__ = (UniqueConstraint("owner_id", "label", name="uq_resume_owner_label"),)

    label: Mapped[str] = mapped_column(String(200))
    link: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)


class Application(Owned, Base):
    """One job application. `id` is the App ID in Sheet column R. The Sheet fields are cached
    read-only copies, changed only by sync or by a script write that is then re-read."""

    __tablename__ = "application"
    __table_args__ = (
        CheckConstraint(
            "followup_interval_days IS NULL OR followup_interval_days > 0",
            name="followup_interval_days",
        ),
    )

    sheet_row_hint: Mapped[int | None] = mapped_column(Integer)
    company: Mapped[str] = mapped_column(String(300))
    role: Mapped[str | None] = mapped_column(Text)
    location: Mapped[str | None] = mapped_column(Text)
    work_mode: Mapped[str | None] = mapped_column(String(40))
    source: Mapped[str | None] = mapped_column(String(80))
    job_link: Mapped[str | None] = mapped_column(Text)
    applied_on: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str | None] = mapped_column(String(60), index=True)
    resume_label: Mapped[str | None] = mapped_column(String(200))
    resume_id: Mapped[str | None] = mapped_column(ForeignKey("resume.id"))
    legacy_contact: Mapped[str | None] = mapped_column(Text)  # Sheet column K, read-only
    last_communication_on: Mapped[date | None] = mapped_column(Date)
    next_followup_on: Mapped[date | None] = mapped_column(Date)
    salary: Mapped[str | None] = mapped_column(String(120))
    sheet_notes: Mapped[str | None] = mapped_column(Text)  # Sheet column P, read-only
    sheet_synced_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    needs_review: Mapped[bool] = mapped_column(Boolean, default=False, index=True)  # Sheet col S
    review_reason: Mapped[str | None] = mapped_column(Text)
    review_set_at: Mapped[datetime | None] = mapped_column(UTCDateTime)

    job_description: Mapped[str | None] = mapped_column(Text)
    notes_long: Mapped[str | None] = mapped_column(Text)  # app-owned detailed notes [C4]
    status_manual_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    deleted_in_sheet_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    # The app's own override of the follow-up interval for this application (not a Sheet column).
    followup_interval_days: Mapped[int | None] = mapped_column(Integer)


class Contact(Owned, Base):
    """One real person. The phone number stays in this local database only (spec 6.2, Q10)."""

    __tablename__ = "contact"
    __table_args__ = (
        CheckConstraint(one_of("contact_type", ContactType, nullable=True), name="contact_type"),
    )

    name: Mapped[str] = mapped_column(String(300))
    email: Mapped[str | None] = mapped_column(String(320), index=True)
    phone_e164: Mapped[str | None] = mapped_column(String(20))
    linkedin_url: Mapped[str | None] = mapped_column(Text, index=True)
    company: Mapped[str | None] = mapped_column(String(300))
    designation: Mapped[str | None] = mapped_column(String(200))
    contact_type: Mapped[str | None] = mapped_column(String(30))
    notes: Mapped[str | None] = mapped_column(Text)


class ApplicationContact(Owned, Base):
    """Links a contact to an application; the fields specific to that pair live here."""

    __tablename__ = "application_contact"
    __table_args__ = (
        UniqueConstraint("application_id", "contact_id", name="uq_application_contact_pair"),
        CheckConstraint(one_of("referral_status", ReferralStatus), name="referral_status"),
        CheckConstraint(one_of("connection_status", ConnectionStatus), name="connection_status"),
        CheckConstraint(
            "followup_interval_days IS NULL OR followup_interval_days > 0",
            name="followup_interval_days",
        ),
    )

    application_id: Mapped[str] = mapped_column(
        ForeignKey("application.id", ondelete="CASCADE"), index=True
    )
    contact_id: Mapped[str] = mapped_column(
        ForeignKey("contact.id", ondelete="CASCADE"), index=True
    )
    role_on_application: Mapped[str | None] = mapped_column(String(200))
    referral_status: Mapped[str] = mapped_column(String(20), default=ReferralStatus.NONE.value)
    connection_status: Mapped[str] = mapped_column(String(20), default=ConnectionStatus.NONE.value)
    followup_interval_days: Mapped[int | None] = mapped_column(Integer)
    last_communication_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Communication(Owned, Base):
    """One message or call. It is one row, shown on both the application and the contact."""

    __tablename__ = "communication"
    __table_args__ = (
        CheckConstraint(
            "application_id IS NOT NULL OR contact_id IS NOT NULL", name="has_a_subject"
        ),
        CheckConstraint(one_of("channel", Channel), name="channel"),
        CheckConstraint(one_of("direction", Direction), name="direction"),
        CheckConstraint(one_of("source", CommunicationSource), name="source"),
        UniqueConstraint("owner_id", "gmail_message_id",
                         name="uq_communication_owner_gmail_message_id"),
    )

    application_id: Mapped[str | None] = mapped_column(ForeignKey("application.id"), index=True)
    contact_id: Mapped[str | None] = mapped_column(ForeignKey("contact.id"), index=True)
    channel: Mapped[str] = mapped_column(String(20))
    direction: Mapped[str] = mapped_column(String(20), default=Direction.UNKNOWN.value)
    occurred_at: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    original_text: Mapped[str] = mapped_column(Text)  # immutable once saved
    source: Mapped[str] = mapped_column(String(20), default=CommunicationSource.MANUAL.value)
    gmail_message_id: Mapped[str | None] = mapped_column(String(100))
    # A correction is a new entry that points at the one it corrects (FR-16).
    corrects_id: Mapped[str | None] = mapped_column(ForeignKey("communication.id"), index=True)


class CommunicationSummary(Owned, Base):
    """An AI summary. Only approved ones are used as context, and the UI labels them."""

    __tablename__ = "communication_summary"
    __table_args__ = (CheckConstraint(one_of("state", SummaryState), name="state"),)

    communication_id: Mapped[str] = mapped_column(
        ForeignKey("communication.id", ondelete="CASCADE"), index=True
    )
    text: Mapped[str] = mapped_column(Text)
    provider: Mapped[str] = mapped_column(String(40))
    state: Mapped[str] = mapped_column(String(20), default=SummaryState.PENDING.value)
    approved_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class Followup(Owned, Base):
    """A scheduled follow-up. History is kept: completed ones are never deleted."""

    __tablename__ = "followup"
    __table_args__ = (
        CheckConstraint(one_of("state", FollowupState), name="state"),
        CheckConstraint(one_of("channel_used", Channel, nullable=True), name="channel_used"),
        CheckConstraint("interval_days > 0", name="interval_days"),
        CheckConstraint(
            "state != 'done' OR completed_at IS NOT NULL", name="done_has_completed_at"
        ),
    )

    application_id: Mapped[str] = mapped_column(ForeignKey("application.id"), index=True)
    application_contact_id: Mapped[str | None] = mapped_column(
        ForeignKey("application_contact.id")
    )
    due_on: Mapped[date] = mapped_column(Date, index=True)
    interval_days: Mapped[int] = mapped_column(Integer, default=7)
    state: Mapped[str] = mapped_column(String(30), default=FollowupState.SCHEDULED.value)
    channel_used: Mapped[str | None] = mapped_column(String(20))
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    communication_id: Mapped[str | None] = mapped_column(ForeignKey("communication.id"))


class Draft(Owned, Base):
    """An AI or hand-off draft. The prompt isn't stored (it holds third-party data): only the
    manifest of what went into it, and its hash, so it can be audited."""

    __tablename__ = "draft"
    __table_args__ = (
        CheckConstraint(one_of("kind", DraftKind), name="kind"),
        CheckConstraint(one_of("state", DraftState), name="state"),
        CheckConstraint(one_of("channel", Channel, nullable=True), name="channel"),
    )

    followup_id: Mapped[str | None] = mapped_column(ForeignKey("followup.id"), index=True)
    communication_id: Mapped[str | None] = mapped_column(ForeignKey("communication.id"))
    kind: Mapped[str] = mapped_column(String(20))
    channel: Mapped[str | None] = mapped_column(String(20))
    provider: Mapped[str] = mapped_column(String(40))
    context_manifest: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    prompt_sha256: Mapped[str | None] = mapped_column(String(64))
    text: Mapped[str] = mapped_column(Text, default="")
    state: Mapped[str] = mapped_column(String(20), default=DraftState.GENERATED.value)


class Activity(Owned, Base):
    """The timeline. Append-only: a row is never changed or deleted."""

    __tablename__ = "activity"
    __table_args__ = (CheckConstraint(one_of("actor", Actor), name="actor"),)

    application_id: Mapped[str | None] = mapped_column(ForeignKey("application.id"), index=True)
    contact_id: Mapped[str | None] = mapped_column(ForeignKey("contact.id"), index=True)
    type: Mapped[str] = mapped_column(String(60))
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    occurred_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow, index=True)
    actor: Mapped[str] = mapped_column(String(20))


class Setting(Owned, Base):
    __tablename__ = "setting"
    __table_args__ = (UniqueConstraint("owner_id", "key", name="uq_setting_owner_key"),)

    key: Mapped[str] = mapped_column(String(100))
    value: Mapped[Any] = mapped_column(JSON, nullable=True)


class SheetBaseline(Owned, Base):
    """Decision C10 (spec 14.4): one Sheet row's values as the sync last saw them, so the next
    sync can tell what the script changed. `application_id` is the application the row feeds:
    usually the one with the same App ID, or an existing one the row was linked to as a duplicate.
    """

    __tablename__ = "sheet_baseline"
    __table_args__ = (UniqueConstraint("owner_id", "sheet_app_id",
                                      name="uq_sheet_baseline_owner_sheet_app_id"),)

    sheet_app_id: Mapped[str] = mapped_column(String(100))  # Sheet column R
    application_id: Mapped[str] = mapped_column(ForeignKey("application.id"), index=True)
    row_number: Mapped[int | None] = mapped_column(Integer)
    sheet_values: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    removed_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class IntakeSuggestion(Owned, Base):
    """C10: a change the script made in the Sheet that wasn't applied, because the owner had
    changed that field in the app, or because the status is locked or unknown. The owner accepts
    or dismisses it. Values are stored as text (dates as YYYY-MM-DD)."""

    __tablename__ = "intake_suggestion"
    __table_args__ = (CheckConstraint(one_of("state", SuggestionState), name="state"),)

    application_id: Mapped[str] = mapped_column(ForeignKey("application.id"), index=True)
    sheet_app_id: Mapped[str] = mapped_column(String(100))
    field: Mapped[str] = mapped_column(String(40))
    app_value: Mapped[str | None] = mapped_column(Text)
    sheet_value: Mapped[str | None] = mapped_column(Text)
    state: Mapped[str] = mapped_column(String(20), default=SuggestionState.PENDING.value)
    resolved_at: Mapped[datetime | None] = mapped_column(UTCDateTime)


class SyncRun(Owned, Base):
    __tablename__ = "sync_run"

    started_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(UTCDateTime)
    rows_seen: Mapped[int] = mapped_column(Integer, default=0)
    created: Mapped[int] = mapped_column(Integer, default=0)
    updated: Mapped[int] = mapped_column(Integer, default=0)
    conflicts: Mapped[list[Any]] = mapped_column(JSON, default=list)
    error: Mapped[str | None] = mapped_column(Text)


class Secret(Base):
    """An encrypted secret (hosted mode only; see app/secret_store.py). Not owned by a user: it
    belongs to the app, and its name says what it is. `value` is ciphertext, never plain text."""

    __tablename__ = "secret"

    name: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[datetime] = mapped_column(UTCDateTime, default=utcnow)


# -- rules the database can't express ----------------------------------------------------------


@event.listens_for(Communication, "before_update")
def _original_text_never_changes(mapper, connection, target: Communication) -> None:
    if inspect(target).attrs.original_text.history.has_changes():
        raise ImmutableError("A communication's original_text can't be changed once saved.")


@event.listens_for(Activity, "before_update")
@event.listens_for(Activity, "before_delete")
def _activity_is_append_only(mapper, connection, target: Activity) -> None:
    raise ImmutableError("Activity rows are append-only.")
