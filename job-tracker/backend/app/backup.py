"""Daily backups of the SQLite database (spec §14.4 rule 6, decision C10).

After C10 the database is the only record of the owner's edits, so it is copied once a day:
- with SQLite's online backup API, which is safe while the app is running and includes changes
  still in the WAL file;
- into a temporary file that must pass `PRAGMA integrity_check` before it is renamed into place,
  so a half-written or corrupt copy never looks like a good backup;
- into a folder outside any git repository (the default is `backups/` in the data directory; it
  is a setting so it can later point to a Drive-synced folder).
Old backups are pruned after `keep_days`, but the newest one is always kept.
"""

from __future__ import annotations

import logging
import re
import sqlite3
import threading
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path

from app.config import ConfigError, inside_git_repo

log = logging.getLogger(__name__)

NAME_RE = re.compile(r"^preppilot-(\d{4}-\d{2}-\d{2})\.db$")


class BackupError(Exception):
    """A backup could not be made. Nothing was left in the folder."""


@dataclass(frozen=True)
class BackupInfo:
    name: str
    day: date
    size_bytes: int

    def as_dict(self) -> dict:
        return {"name": self.name, "day": self.day.isoformat(), "size_bytes": self.size_bytes}


def backup_name(day: date) -> str:
    return f"preppilot-{day.isoformat()}.db"


class ManagedBackups:
    """Stands in for BackupService when the database is hosted: the provider keeps the backups.

    A file copy of a hosted database isn't possible from here, so the daily backup loop is off and
    the manual backup says so. The owner's JSON and CSV export (Settings) is the copy to keep.
    """

    managed = True

    def list(self) -> list[BackupInfo]:
        return []

    def status(self) -> dict:
        return {"folder": None, "last_backup": None, "count": 0, "last_error": None,
                "managed_by_provider": True}

    def ensure_today(self) -> BackupInfo | None:
        return None

    def backup_now(self) -> BackupInfo:
        raise BackupError("This database is hosted. Its provider keeps the backups; "
                          "use the export in Settings for your own copy.")


class BackupService:
    def __init__(
        self,
        database_path: Path,
        folder: Path,
        keep_days: int = 30,
        today: Callable[[], date] = lambda: datetime.now().date(),  # the owner's local day
    ) -> None:
        if keep_days < 1:
            raise ValueError("keep_days must be at least 1")
        self.database_path = database_path
        self.folder = folder
        self.keep_days = keep_days
        self.today = today
        self.last_error: str | None = None
        self._lock = threading.Lock()  # the loop and the API never back up at the same time

    # -- reading ---------------------------------------------------------------------------

    def list(self) -> list[BackupInfo]:
        """Backups in the folder, newest first. Other files in the folder are ignored."""
        if not self.folder.is_dir():
            return []
        found = []
        for path in self.folder.iterdir():
            match = NAME_RE.match(path.name)
            if match and path.is_file():
                try:
                    day = date.fromisoformat(match.group(1))
                except ValueError:
                    continue
                found.append(BackupInfo(path.name, day, path.stat().st_size))
        return sorted(found, key=lambda b: b.day, reverse=True)

    def status(self) -> dict:
        backups = self.list()
        return {
            "folder": str(self.folder),
            "last_backup": backups[0].as_dict() if backups else None,
            "count": len(backups),
            "last_error": self.last_error,
        }

    # -- writing ---------------------------------------------------------------------------

    def ensure_today(self) -> BackupInfo | None:
        """Makes today's backup if it is missing. Returns it, or None if it already existed."""
        if (self.folder / backup_name(self.today())).exists():
            return None
        return self.backup_now()

    def backup_now(self) -> BackupInfo:
        """Makes (or replaces) today's backup, then prunes old ones."""
        with self._lock:
            try:
                info = self._backup()
            except BackupError as exc:
                self.last_error = str(exc)
                raise
            self.last_error = None
            self._prune()
            return info

    def _check_folder(self) -> None:
        if inside_git_repo(self.folder):
            raise ConfigError(
                f"The backup folder {self.folder} is inside a git repository. Backups hold "
                "personal data, so choose a folder outside it."
            )
        self.folder.mkdir(parents=True, exist_ok=True)

    def _backup(self) -> BackupInfo:
        if not self.database_path.is_file():
            raise BackupError("There is no database to back up yet.")
        try:
            self._check_folder()
        except (ConfigError, OSError) as exc:
            raise BackupError(str(exc)) from exc
        day = self.today()
        final = self.folder / backup_name(day)
        temp = self.folder / (final.name + ".tmp")
        try:
            temp.unlink(missing_ok=True)
            self._copy(self.database_path, temp)
            result = self._integrity(temp)
            if result != "ok":
                raise BackupError("The copy failed SQLite's integrity check.")
            temp.replace(final)  # atomic on the same volume, and replaces an older copy of today
        except (sqlite3.Error, OSError) as exc:
            raise BackupError(f"The backup failed ({type(exc).__name__}).") from exc
        finally:
            temp.unlink(missing_ok=True)
        log.info("backup written: %s", final.name)
        return BackupInfo(final.name, day, final.stat().st_size)

    @staticmethod
    def _copy(source_path: Path, target_path: Path) -> None:
        """SQLite's online backup: a consistent copy, including changes still in the WAL file."""
        with _connect(source_path) as source, _connect(target_path) as target:
            source.backup(target)

    @staticmethod
    def _integrity(path: Path) -> str | None:
        with _connect(path) as copy:
            row = copy.execute("PRAGMA integrity_check").fetchone()
        return row[0] if row else None

    def _prune(self) -> None:
        backups = self.list()
        cutoff = self.today() - timedelta(days=self.keep_days)
        for old in backups[1:]:  # the newest is always kept
            if old.day < cutoff:
                try:
                    (self.folder / old.name).unlink()
                except OSError as exc:
                    log.warning("could not remove old backup %s: %s", old.name, type(exc).__name__)


class _connect:
    """A sqlite3 connection that is closed (not just committed) on exit, so Windows can rename
    or delete the file afterwards."""

    def __init__(self, path: Path) -> None:
        self.connection = sqlite3.connect(path)

    def __enter__(self) -> sqlite3.Connection:
        return self.connection

    def __exit__(self, *exc) -> None:
        self.connection.close()
