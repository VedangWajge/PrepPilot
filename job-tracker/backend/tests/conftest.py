"""Shared fixtures. Nothing here talks to Google or the real keyring."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.google.auth import SCOPES, GoogleAuth
from app.main import create_app
from app.security import TOKEN_HEADER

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
    return Settings(data_dir=tmp_path / "data")


@pytest.fixture
def keyring_store() -> MemoryKeyring:
    return MemoryKeyring()


@pytest.fixture
def client_file(settings: Settings) -> Path:
    settings.data_dir.mkdir(parents=True)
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
def client(settings: Settings, make_google) -> TestClient:
    google, _ = make_google()
    app = create_app(settings, token=TOKEN, google=google)
    return TestClient(app, base_url=settings.origin, headers={TOKEN_HEADER: TOKEN})
