"""Google OAuth with the refresh token kept in the OS keyring (or, hosted, the encrypted database).

Locally it is an installed app (loopback redirect). Hosted, it is a web redirect with `state` and
PKCE (begin_web / finish_web); the routes in app/main.py bind the state to the browser.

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
# Signing in only proves which Google account it is: no Sheets, no refresh token.
VIEWER_SCOPES = ["openid", "https://www.googleapis.com/auth/userinfo.email"]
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


def web_app_flow(config: dict[str, Any], scopes: list[str], redirect_uri: str,
                 code_verifier: str | None = None):
    """A web-redirect flow. Without a code verifier it makes a fresh one (PKCE, S256)."""
    from google_auth_oauthlib.flow import Flow

    return Flow.from_client_config(config, scopes, redirect_uri=redirect_uri,
                                   code_verifier=code_verifier,
                                   autogenerate_code_verifier=code_verifier is None)


class GoogleAuth:
    """Connect, read the connection state, and disconnect. Collaborators can be faked in tests."""

    def __init__(
        self,
        client_file: Path,
        store: KeyringLike | None = None,
        flow_factory: Callable[[dict[str, Any], list[str]], Any] = installed_app_flow,
        revoker: Callable[[str], bool] = revoke_token,
        web_client: tuple[str, str] | None = None,
        web_flow_factory: Callable[..., Any] = web_app_flow,
    ) -> None:
        self._client_file = client_file
        self._web_client = web_client  # (client id, secret) of a "Web application" client
        self._web_flow_factory = web_flow_factory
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

    @property
    def web(self) -> bool:
        """True when sign-in is a web redirect (hosted) and not a window on this computer."""
        return self._web_client is not None

    def client_config(self) -> dict[str, Any]:
        if self._web_client is not None:
            client_id, client_secret = self._web_client
            return {"web": {"client_id": client_id, "client_secret": client_secret,
                            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
                            "token_uri": TOKEN_URI}}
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
        if self.web:
            raise GoogleAuthError("Sign in with Google from the Settings page.")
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
        return self._save(flow.credentials, config["installed"])

    def begin_web(self, redirect_uri: str) -> tuple[str, str, str]:
        """The Google address to send the browser to, plus the `state` and PKCE verifier the
        caller must keep (bound to this browser) until Google sends the person back."""
        if not self.web:
            raise GoogleNotConfigured("Google sign-in on the web needs a Web application client.")
        flow = self._web_flow_factory(self.client_config(), SCOPES, redirect_uri)
        url, state = flow.authorization_url(prompt="consent", access_type="offline")
        return url, state, flow.code_verifier

    def finish_web(self, redirect_uri: str, code: str, verifier: str) -> GoogleStatus:
        """Trades the code Google returned for tokens and stores the refresh token."""
        config = self.client_config()
        flow = self._web_flow_factory(config, SCOPES, redirect_uri, verifier)
        try:
            flow.fetch_token(code=code)
        except Exception as exc:  # the library raises many types; none may carry the code on
            raise GoogleAuthError("Google did not accept the sign-in. Try again.") from exc
        return self._save(flow.credentials, config["web"])

    def begin_identity(self, redirect_uri: str) -> tuple[str, str, str]:
        """Like begin_web, but asks only who the person is (to sign in to PrepPilot)."""
        if not self.web:
            raise GoogleNotConfigured("Signing in with Google needs the Google web client.")
        flow = self._web_flow_factory(self.client_config(), VIEWER_SCOPES, redirect_uri)
        url, state = flow.authorization_url(prompt="select_account")
        return url, state, flow.code_verifier

    def finish_identity(self, redirect_uri: str, code: str, verifier: str) -> str:
        """The verified email Google reports for this sign-in. Nothing is stored."""
        flow = self._web_flow_factory(self.client_config(), VIEWER_SCOPES, redirect_uri, verifier)
        try:
            flow.fetch_token(code=code)
        except Exception as exc:
            raise GoogleAuthError("Google did not accept the sign-in. Try again.") from exc
        claims = _id_claims(getattr(flow.credentials, "id_token", None))
        email = claims.get("email")
        if not isinstance(email, str) or claims.get("email_verified") is not True:
            raise GoogleAuthError("Google did not confirm an email address for this account.")
        return email.lower()

    begin_viewer = begin_identity  # the older names, removed with the view-only list
    finish_viewer = finish_identity

    def _save(self, creds: Any, inner: dict[str, Any]) -> GoogleStatus:
        if not creds.refresh_token:
            raise GoogleAuthError("Google did not return a refresh token. Try connecting again.")
        missing = sorted(set(SCOPES) - set(creds.scopes or []))
        if missing:
            raise GoogleAuthError(
                "Not every requested permission was granted, so nothing was saved. "
                "Missing: " + ", ".join(missing)
            )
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


def _id_claims(id_token: str | None) -> dict[str, Any]:
    """The claims in the ID token Google returned from the token exchange. They are not checked
    against Google's signing keys: the token came straight from Google's token endpoint over TLS
    in exchange for a one-time code that only this server (with its client secret and PKCE
    verifier) could redeem, which is the way the OpenID Connect spec allows skipping that check."""
    if not id_token:
        return {}
    try:
        return dict(jwt.decode(id_token, verify=False))
    except ValueError:
        return {}


def _account_email(id_token: str | None) -> str | None:
    """The email in the ID token (see _id_claims); for the owner's own Settings page."""
    email = _id_claims(id_token).get("email")
    return email if isinstance(email, str) else None
