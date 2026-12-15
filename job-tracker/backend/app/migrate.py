"""Runs the Alembic migrations from code (the app does this at start-up)."""

from __future__ import annotations

from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy.engine import URL

ALEMBIC_DIR = Path(__file__).resolve().parents[1] / "alembic"


def alembic_config(url: URL | str) -> Config:
    config = Config()
    config.set_main_option("script_location", str(ALEMBIC_DIR))
    rendered = url.render_as_string(hide_password=False) if isinstance(url, URL) else url
    config.set_main_option("sqlalchemy.url", rendered.replace("%", "%%"))  # configparser escape
    return config


def upgrade(url: URL | str, revision: str = "head") -> None:
    command.upgrade(alembic_config(url), revision)


def downgrade(url: URL | str, revision: str = "base") -> None:
    command.downgrade(alembic_config(url), revision)
