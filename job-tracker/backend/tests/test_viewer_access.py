"""View-only guests: invited Google accounts that may look at the dashboard and applications.

All addresses and values are made up. Google is never called."""

import base64
import dataclasses
import json
import time
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from app import auth
from app.config import ConfigError, Settings, parse_emails
from app.google.auth import GoogleAuth, GoogleAuthError
from app.main import create_app
from app.models import (
    Activity,
    Actor,
    Application,
    ApplicationContact,
    Communication,
    Contact,
    User,
)
from app.secret_store import DbSecrets
from tests.conftest import FakeCreds
from tests.test_hosted_login import PASSWORD, SECRET, SITE, page_token, sign_in, stored_hash  # noqa: F401

KEY = "k" * 48
GUEST = "guest@example.com"
OTHER = "stranger@example.com"
CALLBACK = f"{SITE}/google/callback"
SECRET_TEXT = "private-message-text-for-the-recruiter"


def id_token(email: str, verified: bool = True) -> str:
    def part(d):
        return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()

    return f"{part({'alg': 'none'})}.{part({'email': email, 'email_verified': verified})}.sig"


class FakeFlow:
    """Google, made up: the next sign-in reports `email`."""

    email = GUEST
    verified = True
    scopes_seen: list = []
    reject = False

    def __init__(self, config, scopes, redirect_uri, verifier=None):
        FakeFlow.scopes_seen.append(list(scopes))
        self.code_verifier = verifier or "v" * 64

    def authorization_url(self, **kwargs):
        return "https://accounts.google.com/o/oauth2/auth?state=STATE9", "STATE9"

    def fetch_token(self, code):
        if FakeFlow.reject:
            raise RuntimeError("bad code " + code)

    @property
    def credentials(self):
        return FakeCreds(refresh_token=None, id_token=id_token(FakeFlow.email, FakeFlow.verified))


@pytest.fixture(autouse=True)
def _reset():
    FakeFlow.email, FakeFlow.verified, FakeFlow.reject = GUEST, True, False
    FakeFlow.scopes_seen = []


@pytest.fixture
def hosted(settings: Settings, stored_hash) -> Settings:  # noqa: F811
    return dataclasses.replace(
        settings, public_url=SITE, password_hash=stored_hash, session_secret=SECRET,
        encryption_key=KEY, google_client_id="an-id", google_client_secret="a-secret",
        viewer_emails=frozenset({GUEST}), host="0.0.0.0", port=10000)


@pytest.fixture
def seeded(session_factory) -> str:
    with session_factory() as s, s.begin():
        user = User()
        s.add(user)
        s.flush()
        s.add(Application(id="a1", owner_id=user.id, company="Acme", role="SDE",
                          status="Applied", salary="12 LPA", legacy_contact="Ravi Recruiter",
                          notes_long="my own note"))
        s.add(Contact(id="c1", owner_id=user.id, name="Ravi Recruiter", email="ravi@acme.example"))
        s.flush()
        link = ApplicationContact(id="l1", owner_id=user.id, application_id="a1", contact_id="c1")
        s.add(link)
        s.add(Communication(id="m1", owner_id=user.id, application_id="a1", channel="email",
                            occurred_at=datetime(2026, 12, 1, tzinfo=UTC),
                            original_text=SECRET_TEXT))
        s.add(Activity(owner_id=user.id, application_id="a1", type="communication_logged",
                       actor=Actor.ME, payload={"contact": "Ravi Recruiter"},
                       occurred_at=datetime(2026, 12, 1, tzinfo=UTC)))
        return user.id


def build_site(settings: Settings, session_factory, make_sync) -> TestClient:
    google = GoogleAuth(settings.google_client_file, store=DbSecrets(session_factory, KEY),
                        web_client=("an-id", "a-secret"), web_flow_factory=FakeFlow)
    app = create_app(settings, token="local-token", google=google,
                     session_factory=session_factory, sync=make_sync())
    return TestClient(app, base_url=SITE, follow_redirects=False)


@pytest.fixture
def site(hosted, session_factory, make_sync, seeded) -> TestClient:
    return build_site(hosted, session_factory, make_sync)


def sign_in_as_guest(site: TestClient, email: str = GUEST):
    """The whole round trip: start, Google, callback. Returns the callback's response."""
    FakeFlow.email = email
    start = site.get("/login/google")
    assert start.status_code == 303 and start.headers["location"].startswith("https://accounts.")
    cookie = start.cookies.get(auth.OAUTH_COOKIE)
    browser = TestClient(site.app, base_url=SITE, follow_redirects=False)
    browser.cookies.set(auth.OAUTH_COOKIE, cookie, domain="preppilot-test.example", path="/google")
    back = browser.get("/google/callback?state=STATE9&code=the-code")
    return browser, back


def guest(site: TestClient) -> TestClient:
    browser, back = sign_in_as_guest(site)
    assert back.status_code == 200, back.text
    cookies = back.cookies.get(auth.COOKIE)
    assert cookies
    browser.cookies.set(auth.COOKIE, cookies, domain="preppilot-test.example", path="/")
    return browser


def tokenised(browser: TestClient) -> dict:
    return {"X-PrepPilot-Token": page_token(browser), "Origin": SITE}


# -- the set-up ----------------------------------------------------------------------------------


def test_the_list_is_read_as_lower_case_addresses_and_blanks_are_ignored():
    assert parse_emails(" A@x.com, ,b@Y.com,") == {"a@x.com", "b@y.com"}
    assert parse_emails(None) == frozenset()


def test_viewers_need_the_google_web_client_and_real_addresses(hosted):
    hosted = dataclasses.replace(hosted, encryption_key=KEY)
    hosted.check_hosted()
    for change in ({"google_client_id": None, "google_client_secret": None},
                   {"viewer_emails": frozenset({"not-an-email"})}):
        with pytest.raises(ConfigError):
            dataclasses.replace(hosted, **change).check_hosted()


# -- signing in ----------------------------------------------------------------------------------


def test_the_sign_in_page_offers_google_when_the_web_client_is_set_up(site, hosted):
    assert "/login/google" in site.get("/").text


def test_the_older_viewer_address_still_works_by_going_to_the_new_one(site):
    assert site.get("/login/viewer").headers["location"] == "/login/google"


def test_without_the_google_client_there_is_no_link_and_no_route(hosted, session_factory,
                                                                make_sync, seeded):
    plain = dataclasses.replace(hosted, google_client_id=None, google_client_secret=None,
                                viewer_emails=frozenset())
    google = GoogleAuth(plain.google_client_file, store=DbSecrets(session_factory, KEY))
    app = create_app(plain, token="local-token", google=google, session_factory=session_factory,
                     sync=make_sync())
    client = TestClient(app, base_url=SITE, follow_redirects=False)
    assert "/login/google" not in client.get("/").text
    assert client.get("/login/google").status_code == 404


def test_a_listed_account_gets_a_hardened_viewer_session_asking_only_who_they_are(site):
    _, back = sign_in_as_guest(site)
    assert back.status_code == 200 and "Signed in" in back.text
    cookie = back.headers["set-cookie"].lower()
    for flag in ("httponly", "secure", "samesite=strict", "path=/"):
        assert flag in cookie, flag
    assert FakeFlow.scopes_seen and all(
        s == ["openid", "https://www.googleapis.com/auth/userinfo.email"]
        for s in FakeFlow.scopes_seen)
    assert GUEST not in back.headers["set-cookie"]  # the address is encoded, not shown


def test_an_account_not_on_the_list_gets_nothing(site):
    browser, back = sign_in_as_guest(site, OTHER)
    assert back.status_code == 403 and "invite-only" in back.text
    assert auth.COOKIE not in back.headers.get("set-cookie", "")
    assert browser.get("/api/dashboard").status_code == 401


def test_an_unverified_email_or_a_rejected_code_gets_nothing(site):
    FakeFlow.verified = False
    _, back = sign_in_as_guest(site)
    assert back.status_code == 403 and auth.COOKIE not in back.headers.get("set-cookie", "")
    FakeFlow.verified, FakeFlow.reject = True, True
    _, back = sign_in_as_guest(site)
    assert back.status_code == 403 and "the-code" not in back.text


def test_a_callback_without_this_browsers_cookie_or_the_right_state_is_refused(site):
    site.get("/login/google")
    stranger = TestClient(site.app, base_url=SITE, follow_redirects=False)
    assert stranger.get("/google/callback?state=STATE9&code=c").status_code == 400
    start = site.get("/login/google").cookies.get(auth.OAUTH_COOKIE)
    stranger.cookies.set(auth.OAUTH_COOKIE, start, domain="preppilot-test.example", path="/google")
    assert stranger.get("/google/callback?state=WRONG&code=c").status_code == 400


def test_a_viewer_cookie_cannot_be_used_to_connect_google_and_the_reverse(site, session_factory):
    from app.models import Secret

    _, back = sign_in_as_guest(site)
    assert back.status_code == 200
    with session_factory() as s:
        assert s.query(Secret).count() == 0  # nothing was saved for a viewer


# -- what a viewer can see -----------------------------------------------------------------------


def test_a_viewer_sees_the_dashboard_and_the_applications(site):
    g = guest(site)
    headers = tokenised(g)
    assert g.get("/api/dashboard", headers=headers).status_code == 200
    listing = g.get("/api/applications", headers=headers)
    assert listing.status_code == 200 and listing.json()["items"][0]["company"] == "Acme"
    detail = g.get("/api/applications/a1", headers=headers).json()
    assert detail["company"] == "Acme" and detail["notes_long"] == "my own note"


def test_a_viewer_never_receives_contacts_message_text_or_who_was_involved(site):
    g = guest(site)
    headers = tokenised(g)
    detail = g.get("/api/applications/a1", headers=headers)
    assert detail.status_code == 200
    body = detail.text + g.get("/api/dashboard", headers=headers).text
    for private in (SECRET_TEXT, "Ravi", "ravi@acme.example"):
        assert private not in body, private
    assert detail.json()["contacts"] == [] and detail.json()["communications"] == []


def test_the_owner_still_sees_everything(site):
    sign_in(site)
    detail = site.get("/api/applications/a1", headers=tokenised(site)).json()
    assert detail["contacts"][0]["name"] == "Ravi Recruiter"
    assert detail["communications"][0]["original_text"] == SECRET_TEXT


def test_a_viewers_status_page_has_no_google_account_or_sync_details(site):
    g = guest(site)
    status = g.get("/api/system/status", headers=tokenised(g)).json()
    assert status == {"app_version": status["app_version"], "hosted": True, "role": "viewer"}
    sign_in(site)
    assert site.get("/api/system/status", headers=tokenised(site)).json()["role"] == "owner"


@pytest.mark.parametrize("method,path", [
    ("post", "/api/applications"), ("patch", "/api/applications/a1"),
    ("post", "/api/applications/a1/status"), ("get", "/api/contacts"),
    ("get", "/api/communications"), ("get", "/api/followups"),
    ("post", "/api/followups:cancel-overdue"),
    ("get", "/api/settings"), ("put", "/api/settings"), ("post", "/api/sync/sheet"),
    ("get", "/api/sync/runs"), ("post", "/api/google/connect"), ("post", "/api/google/disconnect"),
    ("post", "/api/settings/gemini-key"), ("get", "/api/settings/gemini"),
    ("post", "/api/ai/drafts"), ("post", "/api/ai/context-preview"), ("get", "/api/backups"),
    ("post", "/api/backup"), ("delete", "/api/settings/gemini-key"),
])
def test_everything_else_is_refused_to_a_viewer_by_the_server(site, method, path):
    g = guest(site)
    reply = getattr(g, method)(path, headers=tokenised(g))
    assert reply.status_code == 403, (method, path, reply.status_code)


def test_a_viewer_cannot_change_an_application_even_with_a_hand_made_request(site, session_factory):
    g = guest(site)
    g.patch("/api/applications/a1", json={"company": "Hacked"}, headers=tokenised(g))
    g.post("/api/applications/a1/status", json={"to": "Offer"}, headers=tokenised(g))
    with session_factory() as s:
        assert s.get(Application, "a1").company == "Acme"


def test_removing_an_address_ends_that_persons_session_at_once(
        site, hosted, session_factory, make_sync):
    g = guest(site)
    cookie = g.cookies.get(auth.COOKIE)
    assert g.get("/api/dashboard", headers=tokenised(g)).status_code == 200
    # The same site, restarted with the address taken off the list: the old cookie is dead.
    later = build_site(dataclasses.replace(hosted, viewer_emails=frozenset({OTHER})),
                       session_factory, make_sync)
    later.cookies.set(auth.COOKIE, cookie, domain="preppilot-test.example", path="/")
    assert later.get("/api/dashboard").status_code == 401
    assert later.get("/").text.count("Sign in") >= 1


def test_a_viewer_cookie_cannot_be_forged_or_turned_into_an_owner_cookie():
    viewer_cookie = auth.new_session(SECRET, viewer_email=GUEST)
    parsed = auth.parse_session(SECRET, viewer_cookie)
    assert parsed and parsed.role == "viewer" and parsed.email == GUEST
    expires, nonce, _who, sig = viewer_cookie.split(".")
    assert auth.parse_session(SECRET, f"{expires}.{nonce}.owner.{sig}") is None
    assert auth.parse_session("x" * 48, viewer_cookie) is None
    owner = auth.parse_session(SECRET, auth.new_session(SECRET))
    assert owner and owner.role == "owner" and owner.email is None
    later = time.time() + auth.SESSION_SECONDS + 9
    assert auth.parse_session(SECRET, viewer_cookie, now=later) is None


def test_the_google_client_refuses_an_unverified_or_missing_email(session_factory):
    google = GoogleAuth(None, store=DbSecrets(session_factory, KEY),  # type: ignore[arg-type]
                        web_client=("an-id", "a-secret"), web_flow_factory=FakeFlow)
    FakeFlow.verified = False
    with pytest.raises(GoogleAuthError):
        google.finish_viewer(CALLBACK, "c", "v")
