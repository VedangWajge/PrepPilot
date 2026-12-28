"""Starts a throwaway PrepPilot backend for the end-to-end tests (run from job-tracker/frontend).

It never touches the real database or the real Google connection:
- the data directory is a new temporary folder, outside the repository, removed on exit;
- Google is a keyring that holds nothing, so Settings always shows "Not connected";
- Gemini is a fake: its key lives in memory and its answers are canned, so nothing leaves here;
- the Sheet sync and the backups loop are off.
"""

from __future__ import annotations

import dataclasses
import os
import shutil
import sys
import tempfile
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[2] / "backend"
sys.path.insert(0, str(BACKEND))

import uvicorn  # noqa: E402
from app.ai_providers.keystore import GeminiKey  # noqa: E402
from app.config import Settings  # noqa: E402
from app.db import database_url  # noqa: E402
from app.google.auth import GoogleAuth  # noqa: E402
from app.main import create_app  # noqa: E402
from app.migrate import upgrade  # noqa: E402


class EmptyKeyring:
    """A keyring with nothing in it, and nowhere to keep anything."""

    def get_password(self, service: str, name: str) -> None:
        return None

    def set_password(self, service: str, name: str, value: str) -> None:
        return None

    def delete_password(self, service: str, name: str) -> None:
        return None


class MemoryKeyring(EmptyKeyring):
    """Keeps what it is given in memory only, for the Gemini key."""

    def __init__(self) -> None:
        self.items: dict[tuple[str, str], str] = {}

    def get_password(self, service: str, name: str) -> str | None:
        return self.items.get((service, name))

    def set_password(self, service: str, name: str, value: str) -> None:
        self.items[(service, name)] = value

    def delete_password(self, service: str, name: str) -> None:
        self.items.pop((service, name), None)


class FakeGemini:
    """Stands in for Google: a fixed answer, and no network."""

    class Reply:
        status_code = 200

        def json(self) -> dict:
            text = "Who: <CONTACT_1>\nWhat was said: a call on Monday.\nNext step: reply."
            part = {"text": text}
            return {"candidates": [{"finishReason": "STOP", "content": {"parts": [part]}}]}

    def post(self, url: str, **kwargs: object) -> FakeGemini.Reply:
        return self.Reply()


def main() -> None:
    port = int(os.environ.get("E2E_PORT", "8791"))
    if port == 8765:
        raise SystemExit("Port 8765 is the real app's. Use another one.")
    data = Path(tempfile.mkdtemp(prefix="preppilot-e2e-"))
    try:
        settings = dataclasses.replace(
            Settings(data_dir=data), port=port, sync_interval_seconds=0, backup_check_seconds=0
        )
        settings.ensure_data_dir()
        upgrade(database_url(settings))
        google = GoogleAuth(settings.google_client_file, store=EmptyKeyring())
        app = create_app(settings, google=google, gemini_key=GeminiKey(MemoryKeyring()),
                         gemini_http=FakeGemini())
        uvicorn.run(app, host=settings.host, port=port, log_level="warning")
    finally:
        shutil.rmtree(data, ignore_errors=True)


if __name__ == "__main__":
    main()
