"""Sheet -> SQLite intake (decision C10, spec 14.4; D6, R8).

The app's database is the source of truth. The Sheet is read only as an intake of what the Apps
Script found in Gmail, and nothing is ever written back to it. For each Sheet row the sync keeps
a baseline (the row as last seen) and acts only on what changed since then:
- a new App ID is checked against every application: one with the same job link gets the row
  linked to it; a less certain match is created and flagged with its matches; else it is created;
- a changed field is applied if the app still holds the old value, and otherwise becomes a
  suggestion for the owner (a locked or unknown status is never applied automatically);
- new "Needs review" notes, or Review being set, flag the application; only the app clears it;
- a row removed from the Sheet is kept in the app and marked.
Pull-based and idempotent: running it twice changes nothing.
"""

from __future__ import annotations

import logging
import threading
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import get_or_create_owner
from app.duplicates import (
    NEAR_DAYS,
    Listing,
    duplicate_check,
    is_unknown_company,
    norm,
    norm_url,
)
from app.google.sheets_reader import NotConnected, SheetsReader
from app.models import (
    Activity,
    Actor,
    Application,
    IntakeSuggestion,
    SheetBaseline,
    SuggestionState,
    SyncRun,
    utcnow,
)
from app.settings_store import SHEET_ID, get_setting
from app.sheet_parse import (
    HeaderMismatch,
    ParsedSheet,
    SheetRow,
    parse_sheet,
    review_reason_from_notes,
    review_reasons,
)
from app.statuses import LOCKED, STATUSES

log = logging.getLogger(__name__)

KEEP_RUNS = 200
# The Sheet fields (B to O) that are merged three ways. P (notes) and S (review) have own rules.
MERGE_FIELDS = (
    "company", "role", "location", "work_mode", "source", "job_link", "applied_on", "status",
    "resume_label", "legacy_contact", "last_communication_on", "next_followup_on", "salary",
)
DATE_FIELDS = frozenset({"applied_on", "last_communication_on", "next_followup_on"})


class SyncNotReady(Exception):
    """Google isn't connected, or no Sheet has been set. The message says which."""


class SyncBusy(Exception):
    """A sync is already running."""


class SyncFailed(Exception):
    """The sync couldn't finish. Nothing was changed; the failure is recorded in the run history."""


@dataclass
class Counts:
    rows_seen: int = 0
    created: int = 0
    updated: int = 0
    removed: int = 0
    suggested: int = 0
    linked: int = 0
    possible: int = 0


def to_text(value: Any) -> Any:
    """How a field value is kept in a baseline or a suggestion: dates as YYYY-MM-DD."""
    return value.isoformat() if isinstance(value, date) else value


def from_text(field: str, value: Any) -> Any:
    if field in DATE_FIELDS and isinstance(value, str):
        return date.fromisoformat(value)
    return value


def sheet_values(row: SheetRow) -> dict[str, Any]:
    values = {f: to_text(getattr(row, f)) for f in MERGE_FIELDS}
    values.update(notes=row.sheet_notes, review=row.needs_review)
    return values


def app_values(app: Application) -> dict[str, Any]:
    values = {f: to_text(getattr(app, f)) for f in MERGE_FIELDS}
    values.update(notes=app.sheet_notes, review=app.needs_review)
    return values


class _Intake:
    """One sync's work on one session. The caller commits."""

    def __init__(self, session: Session, now: datetime) -> None:
        self.session = session
        self.now = now
        self.owner_id = get_or_create_owner(session).id
        self.apps = {a.id: a for a in session.scalars(select(Application))}
        self.baselines = {b.sheet_app_id: b for b in session.scalars(select(SheetBaseline))}
        self.pending = {
            (s.application_id, s.field): s
            for s in session.scalars(select(IntakeSuggestion)
                                     .where(IntakeSuggestion.state == SuggestionState.PENDING))
        }
        self.counts = Counts()
        self.changed: set[str] = set()  # application ids changed in this sync
        if not self.baselines:
            self.bootstrap()

    def bootstrap(self) -> None:
        """The first sync under C10. Every application imported before it gets a baseline equal
        to its current values: until then the sync copied the Sheet into the app, so the two
        agreed at the last sync. Applications created in the app (never synced) get none."""
        for app in self.apps.values():
            if app.sheet_synced_at is None:
                continue
            base = SheetBaseline(owner_id=self.owner_id, sheet_app_id=app.id,
                                 application_id=app.id, row_number=app.sheet_row_hint,
                                 sheet_values=app_values(app), removed_at=app.deleted_in_sheet_at)
            self.session.add(base)
            self.baselines[app.id] = base

    def activity(self, app_id: str, kind: str, payload: dict[str, Any] | None = None) -> None:
        self.session.add(Activity(owner_id=self.owner_id, application_id=app_id, type=kind,
                                  actor=Actor.SYNC, payload=payload or {}, occurred_at=self.now))

    def baseline(self, row: SheetRow, app_id: str, values: dict[str, Any]) -> SheetBaseline:
        base = SheetBaseline(owner_id=self.owner_id, sheet_app_id=row.app_id,
                             application_id=app_id, row_number=row.row_number,
                             sheet_values=values)
        self.session.add(base)
        self.baselines[row.app_id] = base
        return base

    # -- rows the sync has not seen before ---------------------------------------------------

    def matches(self, row: SheetRow) -> tuple[str, list[Application]]:
        """The owner's duplicate rule for a new Sheet row, against every application:
        - the same job link as exactly one application: "duplicate";
        - the same job link as several, or the same company and job title (or a missing title)
          with dates within NEAR_DAYS: "possible", with every match;
        - otherwise "new"."""
        url = norm_url(row.job_link)
        if url:
            same = [a for a in self.apps.values() if norm_url(a.job_link) == url]
            if len(same) == 1:
                return "duplicate", same
            if same:
                return "possible", same
        if is_unknown_company(row.company) or row.applied_on is None:
            return "new", []
        company, role = norm(row.company), norm(row.role or "")
        near = [
            a for a in self.apps.values()
            if not is_unknown_company(a.company) and norm(a.company) == company
            and a.applied_on is not None and abs((a.applied_on - row.applied_on).days) <= NEAR_DAYS
            and (not role or not a.role or norm(a.role) == role)
        ]
        return ("possible", near) if near else ("new", [])

    def new_row(self, row: SheetRow) -> None:
        kind, found = self.matches(row)
        if kind == "duplicate":
            self.link(row, found[0])
            return
        app = self.create(row)
        if kind == "possible":
            # Never merged automatically: the owner compares them in Needs Review.
            ids = sorted(a.id for a in found)
            listed = "; ".join(f"{a.company}, {a.role or 'no job title'}"
                               for a in sorted(found, key=lambda a: a.id))
            self.activity(app.id, "possible_duplicate", {"matches": ids})
            self.flag(app, f"Possible duplicate of {listed}")
            self.counts.possible += 1

    def link(self, row: SheetRow, target: Application) -> None:
        """The row is the same job as `target` (same link): its changes reach `target` from now."""
        values = sheet_values(row)
        self.baseline(row, target.id, values)
        self.activity(target.id, "sheet_row_linked",
                      {"sheet_app_id": row.app_id, "row": row.row_number})
        # With no baseline to compare, an empty app field takes the Sheet's value and a different
        # status waits for the owner. Other differences (spelling, say) are left as the owner has
        # them; the row's later changes are merged three ways from here.
        for field in MERGE_FIELDS:
            ours, theirs = to_text(getattr(target, field)), values[field]
            if theirs in (None, "") or ours == theirs:
                continue
            if field == "status":
                self.suggest(target, row.app_id, field, ours, theirs)
            elif ours in (None, ""):
                self.apply(target, field, ours, theirs)
        self.counts.linked += 1

    def create(self, row: SheetRow) -> Application:
        fields = {f: getattr(row, f) for f in MERGE_FIELDS}
        app = Application(id=row.app_id, owner_id=self.owner_id, sheet_row_hint=row.row_number,
                          sheet_synced_at=self.now, sheet_notes=row.sheet_notes, **fields)
        if row.needs_review:
            app.needs_review = True
            app.review_reason = row.review_reason
            app.review_set_at = self.now
        self.session.add(app)
        self.session.flush()
        self.apps[app.id] = app
        self.baseline(row, app.id, sheet_values(row))
        self.activity(app.id, "imported_from_sheet", {"row": row.row_number})
        self.counts.created += 1
        return app

    # -- rows seen before: the three-way intake ----------------------------------------------

    def merge(self, row: SheetRow, base: SheetBaseline) -> None:
        app = self.apps[base.application_id]
        old, new = base.sheet_values or {}, sheet_values(row)
        for field in MERGE_FIELDS:
            if old.get(field) == new[field]:
                continue  # the Sheet didn't change this field
            ours = to_text(getattr(app, field))
            if ours == new[field]:
                continue  # the app already has it
            unsafe_status = field == "status" and (ours in LOCKED or new[field] not in STATUSES)
            if ours == old.get(field) and not unsafe_status:
                self.apply(app, field, ours, new[field])
            else:
                self.suggest(app, row.app_id, field, ours, new[field])
        self.notes_and_review(app, old, new)
        if row.app_id == app.id and app.sheet_row_hint != row.row_number:
            app.sheet_row_hint = row.row_number
            self.changed.add(app.id)
        if base.sheet_values != new or base.row_number != row.row_number:
            base.sheet_values, base.row_number = new, row.row_number
        if base.removed_at is not None:
            base.removed_at = None
            if app.deleted_in_sheet_at is not None:
                app.deleted_in_sheet_at = None
                self.activity(app.id, "returned_to_sheet")
                self.changed.add(app.id)

    def apply(self, app: Application, field: str, ours: Any, theirs: Any) -> None:
        setattr(app, field, from_text(field, theirs))
        if field == "status":
            self.activity(app.id, "status_changed", {"from": ours, "to": theirs})
        else:
            self.activity(app.id, "sheet_change_applied",
                          {"field": field, "from": ours, "to": theirs})
        self.changed.add(app.id)

    def suggest(self, app: Application, sheet_app_id: str, field: str, ours: Any,
                theirs: Any) -> None:
        pending = self.pending.get((app.id, field))
        if pending is not None:  # a newer Sheet value replaces the one still waiting
            pending.sheet_value, pending.app_value = _str(theirs), _str(ours)
        else:
            pending = IntakeSuggestion(owner_id=self.owner_id, application_id=app.id,
                                       sheet_app_id=sheet_app_id, field=field,
                                       app_value=_str(ours), sheet_value=_str(theirs))
            self.session.add(pending)
            self.pending[(app.id, field)] = pending
        self.activity(app.id, "sheet_change_suggested",
                      {"field": field, "app_value": ours, "sheet_value": theirs})
        self.counts.suggested += 1

    def notes_and_review(self, app: Application, old: dict[str, Any], new: dict[str, Any]) -> None:
        reason = None
        if new["notes"] != old.get("notes"):
            app.sheet_notes = new["notes"]  # column P, shown read-only (C4)
            self.changed.add(app.id)
            before, after = review_reasons(old.get("notes")), review_reasons(new["notes"])
            added = after[len(before):] if after[:len(before)] == before else \
                [r for r in after if r not in before]
            reason = added[-1] if added else None
        if new["review"] and not old.get("review"):
            reason = reason or review_reason_from_notes(new["notes"]) or "Flagged in the Sheet"
        if reason:
            self.flag(app, reason)

    def flag(self, app: Application, reason: str) -> None:
        if not app.needs_review:
            app.needs_review, app.review_set_at = True, self.now
        app.review_reason = reason
        self.activity(app.id, "review_flagged", {"reason": reason})
        self.changed.add(app.id)

    # -- rows that left the Sheet ------------------------------------------------------------

    def removed(self, seen: set[str]) -> None:
        # An application linked to several rows is still in the Sheet while one of them is.
        present = {b.application_id for k, b in self.baselines.items() if k in seen}
        for key, base in self.baselines.items():
            if key in seen or base.removed_at is not None:
                continue
            base.removed_at = self.now
            app = self.apps.get(base.application_id)
            # The application stays and is shown (C10); it is only marked.
            if app is not None and app.id not in present and app.deleted_in_sheet_at is None:
                app.deleted_in_sheet_at = self.now
                self.activity(app.id, "removed_from_sheet")
                self.counts.removed += 1


def _str(value: Any) -> str | None:
    return None if value is None else str(value)


def apply_rows(session: Session, parsed: ParsedSheet, now: datetime) -> tuple[Counts, list]:
    """Takes in what the script changed in the Sheet since the last sync. The caller commits."""
    intake = _Intake(session, now)
    conflicts: list[dict[str, Any]] = []
    seen: set[str] = set()

    for number in parsed.without_app_id:
        conflicts.append({"type": "missing_app_id", "row": number})
    conflicts.extend(parsed.warnings)

    if not parsed.rows and any(b.removed_at is None for b in intake.baselines.values()):
        # An empty read is far more likely a hiccup than the owner deleting every row.
        raise SyncFailed("The Sheet returned no application rows, so nothing was changed.")

    for row in parsed.rows:
        intake.counts.rows_seen += 1
        if row.app_id in seen:
            conflicts.append({"type": "duplicate_app_id", "row": row.row_number,
                              "app_id": row.app_id})
            continue
        seen.add(row.app_id)
        base = intake.baselines.get(row.app_id)
        if base is None:
            intake.new_row(row)
        else:
            intake.merge(row, base)

    intake.removed(seen)
    for app_id in intake.changed:
        intake.apps[app_id].sheet_synced_at = now
    intake.counts.updated = len(intake.changed)

    conflicts.extend(_duplicate_rows(parsed.rows))
    return intake.counts, conflicts


def _duplicate_rows(rows: list[SheetRow]) -> list[dict[str, Any]]:
    """Pairs of Sheet rows the duplicate rule calls duplicates. Information only."""
    listings = [Listing(r.company, r.role, r.job_link, r.applied_on, key=r.row_number)
                for r in rows]
    by_company: dict[str, list[Listing]] = defaultdict(list)
    by_url: dict[str, list[Listing]] = defaultdict(list)
    for item in listings:
        by_company[norm(item.company)].append(item)
        if norm_url(item.link):
            by_url[norm_url(item.link)].append(item)
    pairs: set[tuple[int, int]] = set()
    for item in listings:
        same_company = by_company[norm(item.company)]
        pool = {id(x): x for x in same_company + by_url.get(norm_url(item.link), [])}
        others = [x for x in pool.values() if x.key != item.key]
        result = duplicate_check(others, item)
        if result.kind == "duplicate" and result.match is not None:
            pairs.add(tuple(sorted((item.key, result.match.key))))  # type: ignore[arg-type]
    return [{"type": "duplicate_rows", "rows": list(p)} for p in sorted(pairs)]


def run_to_dict(run: SyncRun) -> dict[str, Any]:
    return {
        "id": run.id,
        "started_at": run.started_at.isoformat(),
        "finished_at": run.finished_at.isoformat() if run.finished_at else None,
        "rows_seen": run.rows_seen,
        "created": run.created,
        "updated": run.updated,
        "conflicts": run.conflicts,
        "error": run.error,
    }


class SyncService:
    """Runs one sync at a time, and records every run (and every failure)."""

    def __init__(self, session_factory: sessionmaker[Session], reader: SheetsReader,
                 is_connected: Callable[[], bool], clock: Callable[[], datetime] = utcnow) -> None:
        self._sessions = session_factory
        self._reader = reader
        self._is_connected = is_connected
        self._clock = clock
        self._lock = threading.Lock()

    def readiness(self) -> str | None:
        """None when a sync can run; otherwise why it can't."""
        if not self._is_connected():
            return "Google isn't connected."
        with self._sessions() as session:
            if not get_setting(session, SHEET_ID):
                return "No Sheet has been set."
        return None

    def run(self) -> dict[str, Any]:
        reason = self.readiness()
        if reason:
            raise SyncNotReady(reason)
        if not self._lock.acquire(blocking=False):
            raise SyncBusy("A sync is already running.")
        try:
            return self._run()
        finally:
            self._lock.release()

    def run_if_ready(self) -> dict[str, Any] | None:
        try:
            return self.run()
        except (SyncNotReady, SyncBusy):
            return None

    def _run(self) -> dict[str, Any]:
        started = self._clock()
        try:
            with self._sessions() as session:
                sheet_id = get_setting(session, SHEET_ID)
            parsed = parse_sheet(self._reader.read_values(sheet_id))
            with self._sessions() as session, session.begin():
                counts, conflicts = apply_rows(session, parsed, started)
                run = self._record(session, started, counts, conflicts, None)
                return run_to_dict(run)
        except (HeaderMismatch, SyncFailed, NotConnected) as exc:
            message = str(exc)
        except Exception as exc:  # the Google client raises many kinds
            log.warning("sync failed: %s", type(exc).__name__)
            message = f"{type(exc).__name__}: {exc}"[:500]
        with self._sessions() as session, session.begin():
            self._record(session, started, Counts(), [], message)
        raise SyncFailed(message)

    def _record(self, session: Session, started: datetime, counts: Counts,
                conflicts: list, error: str | None) -> SyncRun:
        run = SyncRun(owner_id=get_or_create_owner(session).id, started_at=started,
                      finished_at=self._clock(), rows_seen=counts.rows_seen,
                      created=counts.created, updated=counts.updated, conflicts=conflicts,
                      error=error)
        info = [{"type": kind, "count": n} for kind, n in (
            ("removed_rows", counts.removed), ("suggested_changes", counts.suggested),
            ("linked_rows", counts.linked), ("possible_duplicates", counts.possible)) if n]
        if info:
            run.conflicts = [*conflicts, *info]
        session.add(run)
        session.flush()
        old = session.scalars(select(SyncRun.id).order_by(SyncRun.started_at.desc())
                              .offset(KEEP_RUNS)).all()
        if old:
            session.execute(delete(SyncRun).where(SyncRun.id.in_(old)))
        return run

    def runs(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._sessions() as session:
            rows = session.scalars(select(SyncRun).order_by(SyncRun.started_at.desc())
                                   .limit(limit)).all()
            return [run_to_dict(r) for r in rows]
