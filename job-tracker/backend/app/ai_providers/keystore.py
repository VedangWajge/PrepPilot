"""The Gemini key lives only in the OS keyring (decision C9): never in SQLite, files, logs or git,
and never sent to the frontend. The API can say whether one is set, and nothing more."""

from __future__ import annotations

import keyring
from keyring.errors import KeyringError

from app.google.auth import SERVICE, KeyringLike

NAME = "gemini-api-key"


class InvalidKey(ValueError):
    """The text does not look like an API key. The message never contains it."""


class GeminiKey:
    def __init__(self, store: KeyringLike | None = None) -> None:
        self._store: KeyringLike = store if store is not None else keyring

    def get(self) -> str | None:
        try:
            return self._store.get_password(SERVICE, NAME) or None
        except KeyringError:
            return None  # no usable keyring here: the same as no key

    def is_set(self) -> bool:
        return self.get() is not None

    def set(self, value: str) -> None:
        value = value.strip()
        if not (20 <= len(value) <= 200) or not value.isascii() or not value.isprintable() \
                or any(c.isspace() for c in value):
            raise InvalidKey("That doesn't look like an API key. Paste the key only.")
        self._store.set_password(SERVICE, NAME, value)

    def clear(self) -> None:
        if self.get() is not None:
            self._store.delete_password(SERVICE, NAME)
