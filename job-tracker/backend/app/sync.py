"""Sheet -> SQLite sync (spec D5, D6, 6.1, 6.2, R8).

Pull-based and idempotent: running it twice changes nothing, not even `updated_at`. The Sheet
is the source of truth for the cached fields; the app never writes them back from here.
"""

from __future__ import annotations

import logging
import threading
from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from app.db import get_or_create_owner
from app.duplicates import Listing, duplicate_check, norm, norm_url
from app.google.sheets_reader import NotConnected, SheetsReader
from app.models import Activity, Actor, Application, SyncRun, utcnow
from app.settings_store import SHEET_ID, get_setting
from app.sheet_parse import HeaderMismatch, ParsedSheet, SheetRow, parse_sheet

log = logging.getLogger(__name__)

KEEP_RUNS = 200
# SheetRow field -> Application column, for every cached Sheet field.
FIELDS = (
    "company", "role", "location", "work_mode", "source", "job_link", "applied_on", "status",
    "resume_label", "legacy_contact", "last_communication_on", "next_followup_on", "salary",
    "sheet_notes", "needs_review", "review_reason",
)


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


def _add_activity(session: Session, owner_id: str, app_id: str, kind: str, now: datetime,
                  payload: dict[str, Any] | None = None) -> None:
    session.add(Activity(owner_id=owner_id, application_id=app_id, type=kind, actor=Actor.SYNC,
                         payload=payload or {}, occurred_at=now))


def apply_rows(session: Session, parsed: ParsedSheet, now: datetime) -> tuple[Counts, list]:
    """Brings the application table in line with the Sheet. The caller commits."""
    owner = get_or_create_owner(session)
    existing = {a.id: a for a in session.scalars(select(Application))}
    counts, conflicts = Counts(), []
    seen: set[str] = set()

    for number in parsed.without_app_id:
        conflicts.append({"type": "missing_app_id", "row": number})
    conflicts.extend(parsed.warnings)

    if not parsed.rows and any(a.deleted_in_sheet_at is None for a in existing.values()):
        # An empty read is far more likely a hiccup than the owner deleting every row.
        raise SyncFailed("The Sheet returned no application rows, so nothing was changed.")

    for row in parsed.rows:
        counts.rows_seen += 1
        if row.app_id in seen:
            conflicts.append({"type": "duplicate_app_id", "row": row.row_number,
                              "app_id": row.app_id})
            continue
        seen.add(row.app_id)
        app = existing.get(row.app_id)
        if app is None:
            _create(session, owner.id, row, now)
            counts.created += 1
        elif _update(session, owner.id, app, row, now):
            counts.updated += 1

    for app_id, app in existing.items():
        if app_id not in seen and app.deleted_in_sheet_at is None:
            app.deleted_in_sheet_at = now
            _add_activity(session, owner.id, app_id, "removed_from_sheet", now)
            counts.removed += 1

    conflicts.extend(_duplicate_rows(parsed.rows))
    return counts, conflicts


def _create(session: Session, owner_id: str, row: SheetRow, now: datetime) -> None:
    app = Application(id=row.app_id, owner_id=owner_id, sheet_row_hint=row.row_number,
                      sheet_synced_at=now, **{f: getattr(row, f) for f in FIELDS})
    if row.needs_review:
        app.review_set_at = now
    session.add(app)
    session.flush()
    _add_activity(session, owner_id, row.app_id, "imported_from_sheet", now,
                  {"row": row.row_number})


def _update(session: Session, owner_id: str, app: Application, row: SheetRow,
            now: datetime) -> bool:
    changed = False
    old_status, old_review = app.status, app.needs_review
    for name in FIELDS:
        new = getattr(row, name)
        if getattr(app, name) != new:
            setattr(app, name, new)
            changed = True
    if app.sheet_row_hint != row.row_number:
        app.sheet_row_hint = row.row_number
        changed = True
    if app.deleted_in_sheet_at is not None:
        app.deleted_in_sheet_at = None
        _add_activity(session, owner_id, app.id, "returned_to_sheet", now)
        changed = True
    if not changed:
        return False
    app.sheet_synced_at = now
    if app.status != old_status:
        _add_activity(session, owner_id, app.id, "status_changed", now,
                      {"from": old_status, "to": app.status})
    if app.needs_review and not old_review:
        app.review_set_at = now
        _add_activity(session, owner_id, app.id, "review_flagged", now,
                      {"reason": app.review_reason})
    elif old_review and not app.needs_review:
        app.review_set_at = None
        _add_activity(session, owner_id, app.id, "review_cleared", now)
    return True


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
        if counts.removed:
            run.conflicts = [*conflicts, {"type": "removed_rows", "count": counts.removed}]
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
