"""Shared fixtures. Nothing here talks to Google or the real keyring."""

from __future__ import annotations

import json
import os
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

from app.config import Settings
from app.db import database_url, make_engine, make_session_factory, postgres_url
from app.google.auth import SCOPES, GoogleAuth
from app.main import create_app
from app.migrate import upgrade
from app.security import TOKEN_HEADER
from app.sync import SyncService

TOKEN = "test-session-token"


class MemoryKeyring:
    """An in-memory stand-in for the OS keyring."""

    def __init__(self) -> None:
        self.items: dict[tuple[str, str], str] = {}

    def get_password(self, service: str, username: str) -> str | None:
        return self.items.get((service, username))

    def set_password(self, service: str, username: str, password: str) -> None:
        self.items[(service, username)] = password

    def delete_password(self, service: str, username: str) -> None:
        del self.items[(service, username)]


@pytest.fixture(autouse=True)
def _no_real_keyring_for_gemini(monkeypatch):
    """Nothing in the test suite reads or writes the real OS keyring."""
    monkeypatch.setattr("app.ai_providers.keystore.keyring", MemoryKeyring())


class FakeCreds:
    def __init__(self, refresh_token="rt-123", scopes=None, id_token=None) -> None:
        self.refresh_token = refresh_token
        self.scopes = list(SCOPES) if scopes is None else scopes
        self.id_token = id_token


class FakeFlow:
    def __init__(self, creds: FakeCreds) -> None:
        self.credentials = creds
        self.run_kwargs: dict | None = None

    def run_local_server(self, **kwargs) -> None:
        self.run_kwargs = kwargs


CLIENT_JSON = {"installed": {"client_id": "fake-client-id", "client_secret": "fake-secret"}}


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    # frontend_dist points at an empty folder, so no test depends on a local `npm run build`.
    return Settings(data_dir=tmp_path / "data", sync_interval_seconds=0,
                    frontend_dist=tmp_path / "no-frontend", backup_check_seconds=0)


@pytest.fixture
def url(settings: Settings):
    """The database address: a SQLite file, or (when TEST_DATABASE_URL is set, as in CI) a fresh
    schema of a throwaway Postgres database, dropped afterwards. Never point it at real data."""
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    address = os.environ.get("TEST_DATABASE_URL")
    if not address:
        yield database_url(settings)
        return
    base = postgres_url(address)
    schema = "t_" + uuid.uuid4().hex[:12]
    admin = create_engine(base, isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    try:
        yield base.update_query_dict({"options": f"-csearch_path={schema}"})
    finally:
        with admin.connect() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()


@pytest.fixture
def engine(url):
    """A real SQLite file, built by the migrations."""
    upgrade(url)
    engine = make_engine(url)
    yield engine
    engine.dispose()


@pytest.fixture
def session_factory(engine):
    return make_session_factory(engine)


class FakeReader:
    """Stands in for the Sheets API: returns whatever `values` holds, or raises `error`."""

    def __init__(self, values=None, error: Exception | None = None) -> None:
        self.values = values or []
        self.error = error
        self.calls: list[str] = []

    def read_values(self, sheet_id: str):
        self.calls.append(sheet_id)
        if self.error:
            raise self.error
        return self.values


@pytest.fixture
def keyring_store() -> MemoryKeyring:
    return MemoryKeyring()


@pytest.fixture
def client_file(settings: Settings) -> Path:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.google_client_file.write_text(json.dumps(CLIENT_JSON), encoding="utf-8")
    return settings.google_client_file


@pytest.fixture
def make_google(settings: Settings, keyring_store: MemoryKeyring):
    """GoogleAuth with a fake keyring, flow and revoker. Returns (auth, revoked_tokens)."""

    def build(creds: FakeCreds | None = None, revoke_ok: bool = True):
        revoked: list[str] = []

        def revoker(token: str) -> bool:
            revoked.append(token)
            return revoke_ok

        flow = FakeFlow(creds or FakeCreds())
        auth = GoogleAuth(settings.google_client_file, store=keyring_store,
                          flow_factory=lambda config, scopes: flow, revoker=revoker)
        auth.flow = flow  # type: ignore[attr-defined]
        return auth, revoked

    return build


@pytest.fixture
def reader() -> FakeReader:
    return FakeReader()


@pytest.fixture
def make_sync(session_factory, reader):
    def build(connected: bool = True) -> SyncService:
        return SyncService(session_factory, reader, is_connected=lambda: connected)

    return build


@pytest.fixture
def client(settings: Settings, make_google, session_factory, make_sync) -> TestClient:
    google, _ = make_google()
    app = create_app(settings, token=TOKEN, google=google, session_factory=session_factory,
                     sync=make_sync())
    return TestClient(app, base_url=settings.origin, headers={TOKEN_HEADER: TOKEN})
