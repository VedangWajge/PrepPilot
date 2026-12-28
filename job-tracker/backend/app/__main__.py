"""`python -m app` starts the backend on 127.0.0.1 (from job-tracker/backend)."""

from __future__ import annotations

import uvicorn

from app.config import ConfigError, Settings
from app.db import database_url
from app.envfile import load_env_file
from app.logging_config import configure_logging
from app.main import create_app
from app.migrate import upgrade
from app.security import new_token


def main() -> None:
    load_env_file()  # the optional, git-ignored backend/.env
    settings = Settings.from_env()
    try:
        settings.check_hosted()
    except ConfigError as exc:
        raise SystemExit(f"PrepPilot: {exc}") from None
    settings.ensure_data_dir()
    upgrade(database_url(settings))  # creates or updates the database; safe to repeat
    token = new_token()
    configure_logging(token, settings.session_secret, settings.encryption_key,
                      settings.google_client_secret, settings.password_hash)
    print(f"PrepPilot backend: open {settings.origin}/  (data directory: {settings.data_dir})")
    uvicorn.run(create_app(settings, token), host=settings.host, port=settings.port,
                server_header=False, log_config=None)


if __name__ == "__main__":
    main()
