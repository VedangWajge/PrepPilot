"""Secrets for a hosted PrepPilot: the Google refresh token and the Gemini key.

Locally they live in the OS keyring. A server has no keyring, so here they are encrypted with a key
that only the host's environment holds (PREPPILOT_ENCRYPTION_KEY) and stored in the `secret` table.
Someone who reads the database alone (a leaked backup, a Neon console) sees only ciphertext.

`DbSecrets` has the same three methods as the keyring, so the code that uses a keyring needs no
change. Each stored value carries its own name inside the ciphertext, so one row cannot be copied
over another to swap a secret. Nothing here ever logs or returns a value in an error message.
"""

from __future__ import annotations

import base64
import hashlib
from typing import Protocol

from cryptography.fernet import Fernet, InvalidToken
from keyring.errors import PasswordDeleteError
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app import tenancy
from app.models import Secret, User, utcnow

MIN_KEY_LENGTH = 32


def fernet_for(key: str) -> Fernet:
    """A Fernet cipher derived from the configured text, so any long random string will do."""
    digest = hashlib.sha256(("preppilot-secrets-v1:" + key).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


class DbSecrets:
    """The keyring's interface (get/set/delete a password by service and name), on the database."""

    def __init__(self, sessions: sessionmaker[Session], key: str) -> None:
        if len(key) < MIN_KEY_LENGTH:
            raise ValueError(f"The encryption key must be at least {MIN_KEY_LENGTH} characters.")
        self._sessions = sessions
        self._cipher = fernet_for(key)

    @staticmethod
    def _name(service: str, username: str) -> str:
        return f"{service}/{username}"

    def get_password(self, service: str, username: str) -> str | None:
        name = self._name(service, username)
        with self._sessions() as session:
            row = session.get(Secret, name)
            stored = row.value if row else None
        if stored is None:
            return None
        try:
            plain = self._cipher.decrypt(stored.encode()).decode()
        except (InvalidToken, ValueError):
            return None  # the wrong key or a damaged row counts as nothing saved
        owner, _, value = plain.partition("\n")
        return value if owner == name else None

    def set_password(self, service: str, username: str, password: str) -> None:
        name = self._name(service, username)
        token = self._cipher.encrypt(f"{name}\n{password}".encode()).decode()
        with self._sessions.begin() as session:
            row = session.get(Secret, name)
            if row is None:
                session.add(Secret(name=name, value=token))
            else:
                row.value = token
                row.updated_at = utcnow()

    def delete_password(self, service: str, username: str) -> None:
        with self._sessions.begin() as session:
            row = session.get(Secret, self._name(service, username))
            if row is None:
                raise PasswordDeleteError("No such secret.")
            session.delete(row)


class _Store(Protocol):
    def get_password(self, service: str, username: str) -> str | None: ...
    def set_password(self, service: str, username: str, password: str) -> None: ...
    def delete_password(self, service: str, username: str) -> None: ...


class ScopedSecrets:
    """Gives every signed-in person their own copy of each secret (their Google token, their AI
    key). The person's id is added to the name, so one person can never read or replace another's.
    With no one acting (the local app) the name is left alone."""

    def __init__(self, store: _Store) -> None:
        self._store = store

    @staticmethod
    def _scoped(username: str) -> str:
        user_id = tenancy.current_user_id()
        return username if user_id is None else f"{username}:{user_id}"

    def get_password(self, service: str, username: str) -> str | None:
        return self._store.get_password(service, self._scoped(username))

    def set_password(self, service: str, username: str, password: str) -> None:
        self._store.set_password(service, self._scoped(username), password)

    def delete_password(self, service: str, username: str) -> None:
        self._store.delete_password(service, self._scoped(username))


def adopt_unscoped_secrets(sessions: sessionmaker[Session], store: _Store,
                           names: list[tuple[str, str]]) -> int:
    """Secrets saved before there were accounts have no person in their name. They were the
    first user's, so move each one under that user. Returns how many were moved."""
    with sessions() as session:
        first = session.scalars(select(User).order_by(User.created_at, User.id).limit(1)).first()
        first_id = first.id if first else None
    if first_id is None:
        return 0
    moved = 0
    scoped = ScopedSecrets(store)
    for service, username in names:
        value = store.get_password(service, username)
        if value is None:
            continue
        with tenancy.acting_as(first_id):
            if scoped.get_password(service, username) is None:
                scoped.set_password(service, username, value)
        store.delete_password(service, username)
        moved += 1
    return moved
