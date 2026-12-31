"""Small key-value settings kept in the `setting` table (never in git)."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db import get_or_create_owner
from app.models import Setting

SHEET_ID = "sheet_id"
ONBOARDING_DISMISSED = "onboarding_dismissed"


def get_setting(session: Session, key: str, default: Any = None) -> Any:
    row = session.scalars(select(Setting).where(Setting.key == key)).first()
    return default if row is None else row.value


def set_setting(session: Session, key: str, value: Any) -> None:
    row = session.scalars(select(Setting).where(Setting.key == key)).first()
    if row is None:
        session.add(Setting(owner_id=get_or_create_owner(session).id, key=key, value=value))
    elif row.value != value:
        row.value = value
