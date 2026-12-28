"""Hosted secrets and the Google web sign-in. All values are made up; Google is never called."""

import dataclasses
import re
import time
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from keyring.errors import PasswordDeleteError
from sqlalchemy import select

from app import auth
from app.config import ConfigError, Settings
from app.google.auth import SCOPES, GoogleAuth, GoogleAuthError, GoogleNotConfigured
from app.main import create_app
from app.models import Secret
from app.secret_store import DbSecrets
from tests.conftest import FakeCreds
from tests.test_hosted_login import PASSWORD, SECRET, SITE, page_token, sign_in, stored_hash  # noqa: F401

KEY = "k" * 48
CALLBACK = f"{SITE}/google/callback"


@pytest.fixture
def store(session_factory) -> DbSecrets:
    return DbSecrets(session_factory, KEY)


# -- the encrypted store -------------------------------------------------------------------------


def test_a_secret_round_trips_and_the_database_holds_only_ciphertext(store, session_factory):
    store.set_password("PrepPilot", "gemini-api-key", "AIza-made-up-key-0123456789")
    assert store.get_password("PrepPilot", "gemini-api-key") == "AIza-made-up-key-0123456789"
    with session_factory() as session:
        stored = session.scalars(select(Secret.value)).all()
    assert len(stored) == 1 and "AIza" not in stored[0] and "made-up" not in stored[0]


def test_setting_again_replaces_and_deleting_removes(store):
    store.set_password("PrepPilot", "x", "one")
    store.set_password("PrepPilot", "x", "two")
    assert store.get_password("PrepPilot", "x") == "two"
    store.delete_password("PrepPilot", "x")
    assert store.get_password("PrepPilot", "x") is None
    with pytest.raises(PasswordDeleteError):
        store.delete_password("PrepPilot", "x")


def test_a_different_key_reads_nothing(store, session_factory):
    store.set_password("PrepPilot", "x", "value")
    assert DbSecrets(session_factory, "z" * 48).get_password("PrepPilot", "x") is None


def test_a_row_copied_onto_another_name_is_refused(store, session_factory):
    store.set_password("PrepPilot", "google-oauth", "the-google-token")
    store.set_password("PrepPilot", "gemini-api-key", "the-gemini-key")
    with session_factory.begin() as session:
        token = session.get(Secret, "PrepPilot/google-oauth").value
        session.get(Secret, "PrepPilot/gemini-api-key").value = token
    assert store.get_password("PrepPilot", "gemini-api-key") is None


def test_a_short_key_is_refused_without_showing_it(session_factory):
    with pytest.raises(ValueError) as caught:
        DbSecrets(session_factory, "short")
    assert "short" not in str(caught.value).replace("at least", "")


# -- the set-up ----------------------------------------------------------------------------------


def test_a_hosted_set_up_needs_an_encryption_key_and_both_google_values_or_neither(settings):
    full = dataclasses.replace(
        settings, public_url=SITE, password_hash=auth.hash_password(PASSWORD),
        session_secret=SECRET, encryption_key=KEY)
    full.check_hosted()
    for change in ({"encryption_key": None}, {"encryption_key": "short"},
                   {"google_client_id": "an-id"}, {"google_client_secret": "a-secret"}):
        with pytest.raises(ConfigError) as caught:
            dataclasses.replace(full, **change).check_hosted()
        assert KEY not in str(caught.value) and "a-secret" not in str(caught.value)
    both = dataclasses.replace(full, google_client_id="an-id", google_client_secret="a-secret")
    both.check_hosted()


def test_the_new_settings_come_from_the_environment_and_are_never_shown(tmp_path):
    s = Settings.from_env({"PREPPILOT_ENCRYPTION_KEY": KEY, "PREPPILOT_GOOGLE_CLIENT_ID": "an-id",
                           "PREPPILOT_GOOGLE_CLIENT_SECRET": "very-secret-value",
                           "PREPPILOT_DATA_DIR": str(tmp_path)})
    assert s.encryption_key == KEY and s.google_client_id == "an-id"
    assert KEY not in repr(s) and "very-secret-value" not in repr(s)


# -- the signed hand-off cookie ------------------------------------------------------------------


def test_a_sealed_value_is_read_back_only_if_genuine_and_fresh():
    sealed = auth.seal(SECRET, {"state": "s", "verifier": "v"})
    assert auth.unseal(SECRET, sealed) == {"state": "s", "verifier": "v"}
    assert auth.unseal("x" * 48, sealed) is None
    body, sig = sealed.split(".")
    assert auth.unseal(SECRET, body + "." + "0" * len(sig)) is None
    assert auth.unseal(SECRET, sealed, now=time.time() + auth.OAUTH_SECONDS + 5) is None
    assert auth.unseal(SECRET, None) is None and auth.unseal(SECRET, "junk") is None


# -- the Google request itself -------------------------------------------------------------------


def test_the_real_flow_builds_a_pkce_request_with_only_the_read_only_scopes(session_factory):
    google = GoogleAuth(None, store=DbSecrets(session_factory, KEY),  # type: ignore[arg-type]
                        web_client=("an-id", "a-secret"))
    url, state, verifier = google.begin_web(CALLBACK)
    query = parse_qs(urlsplit(url).query)
    assert urlsplit(url).netloc == "accounts.google.com"
    assert query["state"] == [state] and query["redirect_uri"] == [CALLBACK]
    assert query["code_challenge_method"] == ["S256"] and len(verifier) >= 43
    assert query["access_type"] == ["offline"] and query["client_id"] == ["an-id"]
    assert set(query["scope"][0].split()) == set(SCOPES)
    assert "a-secret" not in url


def test_a_desktop_setup_cannot_start_a_web_sign_in_and_the_web_one_cannot_open_a_window(
        make_google, session_factory):
    desktop, _ = make_google()
    with pytest.raises(GoogleNotConfigured):
        desktop.begin_web(CALLBACK)
    web = GoogleAuth(None, store=DbSecrets(session_factory, KEY),  # type: ignore[arg-type]
                     web_client=("an-id", "a-secret"))
    with pytest.raises(GoogleAuthError):
        web.connect()


# -- the whole sign-in through the site ----------------------------------------------------------


class FakeWebFlow:
    """Stands in for Google: records the code it was given and returns made-up tokens."""

    calls: list = []
    reject = False
    creds: FakeCreds = FakeCreds(refresh_token="rt-made-up-refresh")

    def __init__(self, config, scopes, redirect_uri, verifier=None):
        self.code_verifier = verifier or "v" * 64

    def authorization_url(self, **kwargs):
        return "https://accounts.google.com/o/oauth2/auth?state=STATE123", "STATE123"

    def fetch_token(self, code):
        FakeWebFlow.calls.append((code, self.code_verifier))
        if FakeWebFlow.reject:
            raise RuntimeError("bad grant for code " + code)

    @property
    def credentials(self):
        return FakeWebFlow.creds


@pytest.fixture(autouse=True)
def _fresh_fake():
    FakeWebFlow.calls, FakeWebFlow.reject = [], False
    FakeWebFlow.creds = FakeCreds(refresh_token="rt-made-up-refresh")


@pytest.fixture
def web_site(settings, stored_hash, session_factory, make_sync):  # noqa: F811
    hosted = dataclasses.replace(
        settings, public_url=SITE, password_hash=stored_hash, session_secret=SECRET,
        encryption_key=KEY, google_client_id="an-id", google_client_secret="a-secret",
        host="0.0.0.0", port=10000)
    google = GoogleAuth(hosted.google_client_file, store=DbSecrets(session_factory, KEY),
                        web_client=("an-id", "a-secret"), web_flow_factory=FakeWebFlow)
    app = create_app(hosted, token="local-token", google=google,
                     session_factory=session_factory, sync=make_sync())
    return TestClient(app, base_url=SITE, follow_redirects=False)


def start(site: TestClient):
    sign_in(site)
    reply = site.post("/api/google/connect", headers={
        "X-PrepPilot-Token": page_token(site), "Origin": SITE})
    assert reply.status_code == 200, reply.text
    return reply


def browser_back_from_google(site: TestClient, query: str, cookie: str | None):
    """The request Google's redirect makes: no session cookie (SameSite=Strict), only the Lax
    hand-off cookie if the browser holds one."""
    other = TestClient(site.app, base_url=SITE, follow_redirects=False)
    if cookie is not None:
        other.cookies.set(auth.OAUTH_COOKIE, cookie, domain="preppilot-test.example",
                          path="/google")
    return other.get("/google/callback?" + query)


def test_connecting_sends_the_browser_to_google_with_a_hardened_hand_off_cookie(web_site):
    reply = start(web_site)
    assert reply.json()["authorization_url"].startswith("https://accounts.google.com/")
    cookie = reply.headers["set-cookie"].lower()
    for flag in ("httponly", "secure", "samesite=lax", "path=/google", "max-age=600"):
        assert flag in cookie, flag
    assert "v" * 64 not in reply.text  # the verifier travels only in the cookie


def test_the_full_sign_in_stores_an_encrypted_refresh_token(web_site, session_factory):
    cookie = start(web_site).cookies.get(auth.OAUTH_COOKIE)
    back = browser_back_from_google(web_site, "state=STATE123&code=the-code", cookie)
    assert back.status_code == 200 and "Connected" in back.text
    # the code goes to Google with the verifier that came from the cookie
    assert FakeWebFlow.calls == [("the-code", "v" * 64)]
    cleared = back.headers["set-cookie"].lower()
    assert "max-age=0" in cleared or "expires" in cleared
    with session_factory() as session:
        rows = session.scalars(select(Secret.value)).all()
    assert len(rows) == 1 and "rt-made-up" not in rows[0] and "a-secret" not in rows[0]
    status = web_site.get("/api/system/status", headers={"X-PrepPilot-Token": page_token(web_site)})
    assert status.json()["google"]["connected"] is True


@pytest.mark.parametrize("query,cookie_ok", [
    ("state=STATE123&code=c", False),                 # no cookie: a link someone else made up
    ("state=OTHER&code=c", True),                     # the wrong state
    ("state=STATE123", True),                         # no code
    ("state=STATE123&error=access_denied", True),     # the person said no
])
def test_a_callback_that_does_not_match_this_browser_saves_nothing(
        web_site, session_factory, query, cookie_ok):
    cookie = start(web_site).cookies.get(auth.OAUTH_COOKIE) if cookie_ok else None
    back = browser_back_from_google(web_site, query, cookie)
    assert back.status_code == 400 and "Not connected" in back.text
    assert FakeWebFlow.calls == []
    with session_factory() as session:
        assert session.scalars(select(Secret)).all() == []


def test_a_forged_or_expired_hand_off_cookie_is_refused(web_site):
    start(web_site)
    forged = auth.seal("x" * 48, {"state": "STATE123", "verifier": "v"})
    assert browser_back_from_google(web_site, "state=STATE123&code=c", forged).status_code == 400
    expired = auth.seal(SECRET, {"state": "STATE123", "verifier": "v"}, now=time.time() - 3600)
    assert browser_back_from_google(web_site, "state=STATE123&code=c", expired).status_code == 400
    assert FakeWebFlow.calls == []


def test_when_google_rejects_the_code_nothing_is_saved_and_the_code_is_not_echoed(
        web_site, session_factory):
    cookie = start(web_site).cookies.get(auth.OAUTH_COOKIE)
    FakeWebFlow.reject = True
    back = browser_back_from_google(web_site, "state=STATE123&code=secret-code-xyz", cookie)
    assert back.status_code == 400 and "secret-code-xyz" not in back.text
    with session_factory() as session:
        assert session.scalars(select(Secret)).all() == []


def test_a_missing_scope_is_refused_and_the_page_text_is_plain(web_site):
    FakeWebFlow.creds = FakeCreds(scopes=SCOPES[:-1])
    cookie = start(web_site).cookies.get(auth.OAUTH_COOKIE)
    back = browser_back_from_google(web_site, "state=STATE123&code=c", cookie)
    assert back.status_code == 400 and "spreadsheets.readonly" in back.text
    assert not re.search(r"<script", back.text, re.I)


def test_connecting_needs_a_session_and_the_token(web_site):
    assert web_site.post("/api/google/connect", headers={"Origin": SITE}).status_code == 401
    sign_in(web_site)
    assert web_site.post("/api/google/connect", headers={"Origin": SITE}).status_code == 401


def test_disconnect_removes_the_stored_token(web_site, session_factory, monkeypatch):
    monkeypatch.setattr("app.google.auth.revoke_token", lambda t: True)
    web_site.app.state.google._revoker = lambda t: True
    cookie = start(web_site).cookies.get(auth.OAUTH_COOKIE)
    browser_back_from_google(web_site, "state=STATE123&code=c", cookie)
    done = web_site.post("/api/google/disconnect", headers={
        "X-PrepPilot-Token": page_token(web_site), "Origin": SITE})
    assert done.json()["connected"] is False
    with session_factory() as session:
        assert session.scalars(select(Secret)).all() == []


def test_the_gemini_key_is_kept_encrypted_in_the_database_when_hosted(web_site, session_factory):
    sign_in(web_site)
    headers = {"X-PrepPilot-Token": page_token(web_site), "Origin": SITE}
    key = "AIzaSy-made-up-key-0123456789abcdef"
    saved = web_site.post("/api/settings/gemini-key", json={"key": key}, headers=headers)
    assert saved.status_code == 200 and key not in saved.text
    with session_factory() as session:
        rows = session.scalars(select(Secret.value)).all()
    assert len(rows) == 1 and "AIzaSy" not in rows[0]
    assert web_site.delete("/api/settings/gemini-key", headers=headers).status_code == 200
    with session_factory() as session:
        assert session.scalars(select(Secret)).all() == []
