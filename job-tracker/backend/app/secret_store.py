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

from cryptography.fernet import Fernet, InvalidToken
from keyring.errors import PasswordDeleteError
from sqlalchemy.orm import Session, sessionmaker

from app.models import Secret, utcnow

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
