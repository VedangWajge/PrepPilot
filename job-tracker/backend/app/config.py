"""Settings and the data directory.

The data directory holds the SQLite database, backups and the Google client file. It must be
outside the git working tree (spec 12.2 T2), so a database can never be committed by accident.
"""

from __future__ import annotations

import os
import re
import sys
from collections.abc import Mapping
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit

HOST = "127.0.0.1"
PORT = 8765
ENV_DATA_DIR = "PREPPILOT_DATA_DIR"
ENV_BACKUP_DIR = "PREPPILOT_BACKUP_DIR"  # for example a Google Drive-synced folder, later
# A Postgres address for hosted use. Unset means the local SQLite file.
ENV_DATABASE_URL = "DATABASE_URL"
# Hosted use: the site's public https address, the sign-in password hash and the session secret.
ENV_PUBLIC_URL = "PREPPILOT_PUBLIC_URL"
ENV_PASSWORD_HASH = "PREPPILOT_PASSWORD_HASH"
ENV_SESSION_SECRET = "PREPPILOT_SESSION_SECRET"
ENV_PORT = "PORT"  # set by hosts such as Render
# Hosted use: the key that encrypts stored secrets, and the Google "Web application" OAuth client.
ENV_ENCRYPTION_KEY = "PREPPILOT_ENCRYPTION_KEY"
ENV_GOOGLE_CLIENT_ID = "PREPPILOT_GOOGLE_CLIENT_ID"
ENV_GOOGLE_CLIENT_SECRET = "PREPPILOT_GOOGLE_CLIENT_SECRET"
# Hosted use: Google accounts (comma-separated emails) that may look but not change anything.
ENV_VIEWER_EMAILS = "PREPPILOT_VIEWER_EMAILS"
# Hosted use: "true" (the default) lets in only invited Google accounts; "false" lets in anyone.
ENV_INVITE_ONLY = "PREPPILOT_INVITE_ONLY"
# Hosted use: the owner's own Google address, so signing in with Google opens the owner's account.
ENV_ADMIN_EMAIL = "PREPPILOT_ADMIN_EMAIL"
# Hosted use: the link to a template copy of the tracker Sheet (with its Apps Script attached),
# so each new person can "Make a copy" of it during set-up.
ENV_SHEET_TEMPLATE_URL = "PREPPILOT_SHEET_TEMPLATE_URL"
MIN_SECRET_LENGTH = 32
SHEET_LINK = re.compile(r"^https://docs\.google\.com/spreadsheets/d/([A-Za-z0-9_-]{20,})(?:[/?#].*)?$")
EMAIL_SHAPE = re.compile(r"^[^@\s,]+@[^@\s,]+\.[^@\s,]+$")


class ConfigError(Exception):
    """The settings are unusable. The message says how to fix them."""


def parse_switch(text: str | None, default: bool) -> bool:
    """An on/off setting from the environment. Anything it does not recognise is the default,
    which for the invite-only switch is the safe one (on)."""
    value = (text or "").strip().lower()
    if value in ("1", "true", "yes", "on"):
        return True
    if value in ("0", "false", "no", "off"):
        return False
    return default


def parse_emails(text: str | None) -> frozenset[str]:
    """A comma-separated list of email addresses, lower-cased. Blank entries are ignored."""
    return frozenset(p.strip().lower() for p in (text or "").split(",") if p.strip())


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
    public_url: str | None = None  # set only when hosted
    password_hash: str | None = field(default=None, repr=False)
    session_secret: str | None = field(default=None, repr=False)
    encryption_key: str | None = field(default=None, repr=False)
    google_client_id: str | None = None
    google_client_secret: str | None = field(default=None, repr=False)
    viewer_emails: frozenset[str] = frozenset()
    invite_only: bool = True
    admin_email: str | None = None
    sheet_template_url: str | None = None

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> Settings:
        env = os.environ if env is None else env
        folder = env.get(ENV_BACKUP_DIR)
        public = (env.get(ENV_PUBLIC_URL) or "").strip().rstrip("/") or None
        where: dict[str, object] = {}
        if public:  # hosted: listen on every interface at the host's port; the host adds TLS
            where = {"host": "0.0.0.0", "port": int(env.get(ENV_PORT) or 10000)}
        return cls(data_dir=default_data_dir(env),
                   backup_folder=Path(folder).expanduser() if folder else None,
                   database_url=(env.get(ENV_DATABASE_URL) or "").strip() or None,
                   public_url=public,
                   password_hash=(env.get(ENV_PASSWORD_HASH) or "").strip() or None,
                   session_secret=(env.get(ENV_SESSION_SECRET) or "").strip() or None,
                   encryption_key=(env.get(ENV_ENCRYPTION_KEY) or "").strip() or None,
                   google_client_id=(env.get(ENV_GOOGLE_CLIENT_ID) or "").strip() or None,
                   google_client_secret=(env.get(ENV_GOOGLE_CLIENT_SECRET) or "").strip() or None,
                   viewer_emails=parse_emails(env.get(ENV_VIEWER_EMAILS)),
                   invite_only=parse_switch(env.get(ENV_INVITE_ONLY), True),
                   admin_email=(env.get(ENV_ADMIN_EMAIL) or "").strip().lower() or None,
                   sheet_template_url=(env.get(ENV_SHEET_TEMPLATE_URL) or "").strip() or None,
                   **where)

    @property
    def backups_dir(self) -> Path:
        return self.backup_folder or self.data_dir / "backups"

    @property
    def hosted(self) -> bool:
        return self.public_url is not None

    @property
    def origin(self) -> str:
        return self.public_url or f"http://{self.host}:{self.port}"

    @property
    def allowed_hosts(self) -> frozenset[str]:
        if self.public_url:
            return frozenset({urlsplit(self.public_url).netloc})
        return frozenset({f"{self.host}:{self.port}"})

    def check_hosted(self) -> None:
        """Refuses a hosted set-up that would be open or weak. The messages never show a value."""
        if not self.hosted:
            return
        from app.auth import hash_is_valid  # not needed locally

        parts = urlsplit(self.public_url or "")
        if parts.scheme != "https" or not parts.netloc or parts.path not in ("", "/"):
            raise ConfigError(f"{ENV_PUBLIC_URL} must be the site's https address, for example "
                              "https://preppilot.onrender.com")
        if not hash_is_valid(self.password_hash):
            raise ConfigError(f"{ENV_PASSWORD_HASH} is missing or not a PrepPilot password hash. "
                              "Make one with: python -m app.hosted_setup")
        if len(self.session_secret or "") < MIN_SECRET_LENGTH:
            raise ConfigError(f"{ENV_SESSION_SECRET} must be at least {MIN_SECRET_LENGTH} "
                              "characters. Make one with: python -m app.hosted_setup")
        if len(self.encryption_key or "") < MIN_SECRET_LENGTH:
            raise ConfigError(f"{ENV_ENCRYPTION_KEY} must be at least {MIN_SECRET_LENGTH} "
                              "characters. Make one with: python -m app.hosted_setup")
        if self.viewer_emails:
            if not (self.google_client_id and self.google_client_secret):
                raise ConfigError(f"{ENV_VIEWER_EMAILS} needs the Google web client "
                                  f"({ENV_GOOGLE_CLIENT_ID} and {ENV_GOOGLE_CLIENT_SECRET}), "
                                  "because viewers sign in with Google.")
            if any(not EMAIL_SHAPE.match(e) for e in self.viewer_emails):
                raise ConfigError(f"{ENV_VIEWER_EMAILS} must be email addresses, "
                                  "separated by commas.")
        if self.sheet_template_url and not SHEET_LINK.match(self.sheet_template_url):
            raise ConfigError(f"{ENV_SHEET_TEMPLATE_URL} must be the link to a Google Sheet "
                              "(https://docs.google.com/spreadsheets/d/...).")
        if self.admin_email and not EMAIL_SHAPE.match(self.admin_email):
            raise ConfigError(f"{ENV_ADMIN_EMAIL} must be an email address.")
        if bool(self.google_client_id) != bool(self.google_client_secret):
            raise ConfigError(f"Set both {ENV_GOOGLE_CLIENT_ID} and {ENV_GOOGLE_CLIENT_SECRET}, "
                              "or neither.")

    @property
    def sheet_copy_url(self) -> str | None:
        """The address that asks a person to make their own copy of the template Sheet."""
        found = SHEET_LINK.match(self.sheet_template_url or "")
        return f"https://docs.google.com/spreadsheets/d/{found.group(1)}/copy" if found else None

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
