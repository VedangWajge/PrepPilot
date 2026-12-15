"""Google OAuth for an installed app (loopback redirect), with the refresh token in the OS keyring.

Only the scopes in SCOPES are requested. The scopes that `scripts.run` needs are added after the
feasibility test (#36) and the owner's acceptance of them (risk R1); until then nothing here asks
for Gmail or send-mail access. Only the refresh token is stored; access tokens are never saved.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import keyring
import requests
from google.auth import jwt
from google.oauth2.credentials import Credentials
from keyring.errors import PasswordDeleteError

SERVICE = "PrepPilot"
TOKEN_KEY = "google-oauth"
TOKEN_URI = "https://oauth2.googleapis.com/token"
REVOKE_URI = "https://oauth2.googleapis.com/revoke"
SCOPES = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/spreadsheets.readonly",
]


class GoogleNotConfigured(Exception):
    """No usable OAuth client file in the data directory."""


class GoogleAuthError(Exception):
    """The sign-in did not give the backend what it needs."""


class KeyringLike(Protocol):
    def get_password(self, service: str, username: str) -> str | None: ...
    def set_password(self, service: str, username: str, password: str) -> None: ...
    def delete_password(self, service: str, username: str) -> None: ...


@dataclass(frozen=True)
class GoogleStatus:
    connected: bool
    account: str | None
    client_configured: bool

    def as_dict(self) -> dict[str, Any]:
        return {
            "connected": self.connected,
            "account": self.account,
            "client_configured": self.client_configured,
        }


def revoke_token(token: str) -> bool:
    try:
        reply = requests.post(REVOKE_URI, data={"token": token}, timeout=10)
    except requests.RequestException:
        return False
    return reply.status_code == 200


def installed_app_flow(client_config: dict[str, Any], scopes: list[str]):
    from google_auth_oauthlib.flow import InstalledAppFlow

    return InstalledAppFlow.from_client_config(client_config, scopes)


class GoogleAuth:
    """Connect, read the connection state, and disconnect. Collaborators can be faked in tests."""

    def __init__(
        self,
        client_file: Path,
        store: KeyringLike | None = None,
        flow_factory: Callable[[dict[str, Any], list[str]], Any] = installed_app_flow,
        revoker: Callable[[str], bool] = revoke_token,
    ) -> None:
        self._client_file = client_file
        self._store: KeyringLike = store if store is not None else keyring
        self._flow_factory = flow_factory
        self._revoker = revoker

    # -- state -------------------------------------------------------------------------------

    def _saved(self) -> dict[str, Any] | None:
        raw = self._store.get_password(SERVICE, TOKEN_KEY)
        if not raw:
            return None
        try:
            saved = json.loads(raw)
        except ValueError:
            return None
        return saved if isinstance(saved, dict) and saved.get("refresh_token") else None

    def client_configured(self) -> bool:
        try:
            self.client_config()
        except GoogleNotConfigured:
            return False
        return True

    def status(self) -> GoogleStatus:
        saved = self._saved()
        return GoogleStatus(
            connected=saved is not None,
            account=saved.get("account") if saved else None,
            client_configured=self.client_configured(),
        )

    def credentials(self) -> Credentials | None:
        """Credentials built from the saved refresh token, or None when not connected."""
        saved = self._saved()
        if saved is None:
            return None
        return Credentials(
            token=None,
            refresh_token=saved["refresh_token"],
            token_uri=TOKEN_URI,
            client_id=saved["client_id"],
            client_secret=saved["client_secret"],
            scopes=saved["scopes"],
        )

    # -- connect and disconnect --------------------------------------------------------------

    def client_config(self) -> dict[str, Any]:
        try:
            config = json.loads(self._client_file.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            raise GoogleNotConfigured(
                f"No Google OAuth client file at {self._client_file}. Download the desktop-app "
                "client JSON from your Google Cloud project and save it there."
            ) from exc
        inner = config.get("installed") if isinstance(config, dict) else None
        if not (isinstance(inner, dict) and inner.get("client_id") and inner.get("client_secret")):
            raise GoogleNotConfigured(
                f"{self._client_file} is not a desktop-app OAuth client file "
                "(it needs an 'installed' section with a client_id and client_secret)."
            )
        return config

    def connect(self) -> GoogleStatus:
        """Runs the browser sign-in on a loopback port and stores the refresh token."""
        config = self.client_config()
        flow = self._flow_factory(config, SCOPES)
        flow.run_local_server(
            host="127.0.0.1",
            port=0,
            prompt="consent",
            access_type="offline",
            timeout_seconds=300,
            authorization_prompt_message="",
            success_message="Connected. You can close this tab and go back to PrepPilot.",
        )
        creds = flow.credentials
        if not creds.refresh_token:
            raise GoogleAuthError("Google did not return a refresh token. Try connecting again.")
        missing = sorted(set(SCOPES) - set(creds.scopes or []))
        if missing:
            raise GoogleAuthError(
                "Not every requested permission was granted, so nothing was saved. "
                "Missing: " + ", ".join(missing)
            )
        inner = config["installed"]
        saved = {
            "refresh_token": creds.refresh_token,
            "client_id": inner["client_id"],
            "client_secret": inner["client_secret"],
            "scopes": list(creds.scopes),
            "account": _account_email(getattr(creds, "id_token", None)),
        }
        self._store.set_password(SERVICE, TOKEN_KEY, json.dumps(saved))
        return self.status()

    def disconnect(self) -> bool:
        """Revokes the token at Google (best effort) and deletes it locally. True if revoked."""
        saved = self._saved()
        if saved is None:
            return False
        revoked = self._revoker(saved["refresh_token"])
        try:
            self._store.delete_password(SERVICE, TOKEN_KEY)
        except PasswordDeleteError:
            pass
        return revoked


def _account_email(id_token: str | None) -> str | None:
    """The email in the ID token Google returned from the token exchange (not verified: it came
    straight from Google over TLS, and it is only shown to the owner)."""
    if not id_token:
        return None
    try:
        claims = jwt.decode(id_token, verify=False)
    except ValueError:
        return None
    email = claims.get("email")
    return email if isinstance(email, str) else None
