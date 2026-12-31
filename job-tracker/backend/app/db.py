"""The engine and sessions: SQLite on the owner's machine, Postgres when DATABASE_URL is set."""

from __future__ import annotations

from sqlalchemy import Engine, create_engine, event, select
from sqlalchemy.engine import URL, make_url
from sqlalchemy.orm import Session, sessionmaker

from app import tenancy
from app.config import Settings
from app.models import User


def postgres_url(address: str) -> URL:
    """A Postgres address in any of the usual spellings, as a URL for the psycopg 3 driver."""
    if address.startswith("postgres://"):  # the short spelling some providers show
        address = "postgresql://" + address[len("postgres://"):]
    url = make_url(address)
    if url.get_backend_name() != "postgresql":
        raise ValueError("DATABASE_URL must be a Postgres address (postgresql://...).")
    return url.set(drivername="postgresql+psycopg")


def database_url(settings: Settings) -> URL:
    if settings.database_url:
        return postgres_url(settings.database_url)
    return URL.create("sqlite", database=str(settings.database_path))


def make_engine(url: URL | str) -> Engine:
    if make_url(url).get_backend_name() != "sqlite":
        # A small pool (free database tiers allow few connections), and a check before each use,
        # because a serverless database closes idle connections.
        return create_engine(url, pool_size=3, max_overflow=2, pool_pre_ping=True, pool_recycle=240)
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


def first_user(session: Session) -> User | None:
    """The oldest user: the owner of the data that existed before there were accounts."""
    return session.scalars(select(User).order_by(User.created_at, User.id).limit(1)).first()


def get_or_create_owner(session: Session) -> User:
    """The person whose data is being handled: the signed-in user when a request (or a job) is
    acting as one, otherwise the single user of the local app, created on first use."""
    acting = tenancy.current_user_id()
    if acting is not None:
        found = session.get(User, acting)
        if found is None:
            raise tenancy.TenantViolation("That account no longer exists.")
        return found
    owner = first_user(session)
    if owner is None:
        owner = User()
        session.add(owner)
        session.flush()
    return owner
