"""The SQLite engine and sessions. SQLite for now; the models avoid anything SQLite-only."""

from __future__ import annotations

from sqlalchemy import Engine, create_engine, event, select
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session, sessionmaker

from app.config import Settings
from app.models import User


def database_url(settings: Settings) -> URL:
    return URL.create("sqlite", database=str(settings.database_path))


def make_engine(url: URL | str) -> Engine:
    engine = create_engine(url)

    @event.listens_for(engine, "connect")
    def _pragmas(dbapi_connection, _record) -> None:
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")  # SQLite ignores foreign keys unless asked
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=5000")
        cursor.close()

    return engine


def make_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(engine, expire_on_commit=False)


def get_or_create_owner(session: Session) -> User:
    """The single user of Phase 1, created on first use."""
    owner = session.scalars(select(User).order_by(User.created_at).limit(1)).first()
    if owner is None:
        owner = User()
        session.add(owner)
        session.flush()
    return owner
