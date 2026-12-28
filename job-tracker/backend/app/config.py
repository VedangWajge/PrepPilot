"""Settings and the data directory.

The data directory holds the SQLite database, backups and the Google client file. It must be
outside the git working tree (spec 12.2 T2), so a database can never be committed by accident.
"""

from __future__ import annotations

import os
import sys
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path

HOST = "127.0.0.1"
PORT = 8765
ENV_DATA_DIR = "PREPPILOT_DATA_DIR"
ENV_BACKUP_DIR = "PREPPILOT_BACKUP_DIR"  # for example a Google Drive-synced folder, later
# A Postgres address for hosted use. Unset means the local SQLite file.
ENV_DATABASE_URL = "DATABASE_URL"


class ConfigError(Exception):
    """The settings are unusable. The message says how to fix them."""


def default_data_dir(env: Mapping[str, str] | None = None, platform: str | None = None) -> Path:
    """%LOCALAPPDATA%\\PrepPilot on Windows, ~/.local/share/preppilot elsewhere."""
    env = os.environ if env is None else env
    if env.get(ENV_DATA_DIR):
        return Path(env[ENV_DATA_DIR]).expanduser()
    platform = sys.platform if platform is None else platform
    if platform.startswith("win"):
        base = env.get("LOCALAPPDATA")
        return (Path(base) if base else Path.home() / "AppData" / "Local") / "PrepPilot"
    base = env.get("XDG_DATA_HOME")
    return (Path(base) if base else Path.home() / ".local" / "share") / "preppilot"


def inside_git_repo(path: Path) -> bool:
    """True when `path`, or any folder above it, contains a .git entry."""
    resolved = path.resolve()
    return any((folder / ".git").exists() for folder in (resolved, *resolved.parents))


def default_frontend_dist() -> Path:
    """job-tracker/frontend/dist, where `npm run build` puts the built app."""
    return Path(__file__).resolve().parents[2] / "frontend" / "dist"


@dataclass(frozen=True)
class Settings:
    data_dir: Path
    host: str = HOST
    port: int = PORT
    sync_interval_seconds: float = 600  # spec D6: every 10 minutes while the app is open; 0 = off
    frontend_dist: Path = field(default_factory=default_frontend_dist)
    # Daily backups (spec §14.4 rule 6). None means `backups/` in the data directory.
    backup_folder: Path | None = None
    backup_keep_days: int = 30
    backup_check_seconds: float = 3600  # how often to check that today's backup exists; 0 = off
    # Set only for hosted use (for example a Neon Postgres address). Never printed or logged.
    database_url: str | None = field(default=None, repr=False)

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> Settings:
        env = os.environ if env is None else env
        folder = env.get(ENV_BACKUP_DIR)
        return cls(data_dir=default_data_dir(env),
                   backup_folder=Path(folder).expanduser() if folder else None,
                   database_url=(env.get(ENV_DATABASE_URL) or "").strip() or None)

    @property
    def backups_dir(self) -> Path:
        return self.backup_folder or self.data_dir / "backups"

    @property
    def origin(self) -> str:
        return f"http://{self.host}:{self.port}"

    @property
    def allowed_hosts(self) -> frozenset[str]:
        return frozenset({f"{self.host}:{self.port}"})

    @property
    def uses_sqlite(self) -> bool:
        return self.database_url is None

    @property
    def database_path(self) -> Path:
        return self.data_dir / "preppilot.db"

    @property
    def google_client_file(self) -> Path:
        """The OAuth client JSON downloaded from the owner's Google Cloud project."""
        return self.data_dir / "google_client.json"

    def ensure_data_dir(self) -> Path:
        """Creates the data directory, refusing one inside a git working tree."""
        if inside_git_repo(self.data_dir):
            raise ConfigError(
                f"The data directory {self.data_dir} is inside a git repository. Set "
                f"{ENV_DATA_DIR} to a folder outside it, such as your user profile."
            )
        self.data_dir.mkdir(parents=True, exist_ok=True)
        if not sys.platform.startswith("win"):
            self.data_dir.chmod(0o700)
        return self.data_dir
