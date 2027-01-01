"""Accounts: who may sign in with Google, the invite-only switch, and the admin's list of people.

All addresses are made up. Google is never called."""

import dataclasses

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select, text

from app import accounts, auth
from app.config import ConfigError, Settings, parse_switch
from app.google.auth import GoogleAuth
from app.main import create_app
from app.migrate import upgrade
from app.models import Application, Invite, User
from app.secret_store import DbSecrets, ScopedSecrets
from tests.test_hosted_login import SECRET, SITE, page_token, sign_in, stored_hash  # noqa: F401
from tests.test_viewer_access import KEY, FakeFlow

ADMIN = "owner@example.com"
FRIEND = "friend@example.com"
STRANGER = "stranger@example.com"
CALLBACK = f"{SITE}/google/callback"


@pytest.fixture(autouse=True)
def _reset_flow():
    FakeFlow.email, FakeFlow.verified, FakeFlow.reject = FRIEND, True, False
    FakeFlow.scopes_seen = []


@pytest.fixture
def hosted(settings: Settings, stored_hash) -> Settings:  # noqa: F811
    return dataclasses.replace(
        settings, public_url=SITE, password_hash=stored_hash, session_secret=SECRET,
        encryption_key=KEY, google_client_id="an-id", google_client_secret="a-secret",
        host="0.0.0.0", port=10000, admin_email=ADMIN)


def make_site(settings, session_factory, make_sync) -> TestClient:
    google = GoogleAuth(settings.google_client_file,
                        store=ScopedSecrets(DbSecrets(session_factory, KEY)),
                        web_client=("an-id", "a-secret"), web_flow_factory=FakeFlow,
                        revoker=lambda token: True)
    app = create_app(settings, token="local-token", google=google,
                     session_factory=session_factory, sync=make_sync())
    return TestClient(app, base_url=SITE, follow_redirects=False)


@pytest.fixture
def site(hosted, session_factory, make_sync) -> TestClient:
    return make_site(hosted, session_factory, make_sync)


@pytest.fixture
def owner_data(site, session_factory) -> str:
    """The owner's account (made when the site starts) with one application."""
    with session_factory() as s, s.begin():
        owner = s.scalars(select(User).order_by(User.created_at)).first()
        s.add(Application(id="owners-app", owner_id=owner.id, company="Acme", status="Applied"))
        return owner.id


def google_sign_in(site: TestClient, email: str):
    """Start, Google, callback. Returns the browser and the callback's response."""
    FakeFlow.email = email
    start = site.get("/login/google")
    assert start.status_code == 303 and start.headers["location"].startswith("https://accounts.")
    browser = TestClient(site.app, base_url=SITE, follow_redirects=False)
    browser.cookies.set(auth.OAUTH_COOKIE, start.cookies.get(auth.OAUTH_COOKIE),
                        domain="preppilot-test.example", path="/google")
    return browser, browser.get("/google/callback?state=STATE9&code=the-code")


def signed_in(site: TestClient, email: str) -> TestClient:
    browser, back = google_sign_in(site, email)
    assert back.status_code == 200, back.text
    browser.cookies.set(auth.COOKIE, back.cookies.get(auth.COOKIE),
                        domain="preppilot-test.example", path="/")
    return browser


def tokenised(browser: TestClient) -> dict:
    return {"X-PrepPilot-Token": page_token(browser), "Origin": SITE}


def tokenised_for(browser: TestClient) -> dict:
    """Headers for a person who may have just been turned off: the token is made from the cookie
    alone, so it can be computed without asking the (now closed) page for it."""
    nonce = auth.parse_session(SECRET, browser.cookies.get(auth.COOKIE)).nonce
    return {"X-PrepPilot-Token": auth.session_token(SECRET, nonce), "Origin": SITE}


def admin_browser(site: TestClient) -> TestClient:
    assert sign_in(site).status_code == 303  # the owner's password
    return site


def invite(site: TestClient, email: str):
    admin = admin_browser(site)
    return admin.post("/api/people/invites", json={"email": email}, headers=tokenised(admin))


# -- the settings -----------------------------------------------------------------------------


def test_invite_only_is_on_unless_someone_clearly_turns_it_off(tmp_path):
    def read(value):
        env = {"PREPPILOT_DATA_DIR": str(tmp_path)}
        if value is not None:
            env["PREPPILOT_INVITE_ONLY"] = value
        return Settings.from_env(env).invite_only

    assert read(None) is True and read("") is True and read("true") is True
    assert read("garbage") is True  # an unreadable value never opens the site
    for off in ("false", "FALSE", "0", "no", "off", " false "):
        assert read(off) is False
    assert parse_switch("on", False) is True


def test_the_admin_address_must_look_like_an_email(hosted):
    dataclasses.replace(hosted, admin_email="me@example.com").check_hosted()
    with pytest.raises(ConfigError):
        dataclasses.replace(hosted, admin_email="not-an-address").check_hosted()


# -- who may sign in --------------------------------------------------------------------------


def test_an_uninvited_address_is_turned_away_while_the_site_is_invite_only(site):
    browser, back = google_sign_in(site, STRANGER)
    assert back.status_code == 403 and "invite-only" in back.text
    assert STRANGER not in back.text  # never echoes who tried
    assert auth.COOKIE not in back.headers.get("set-cookie", "")
    assert browser.get("/api/dashboard").status_code == 401


def test_an_invited_address_gets_its_own_empty_account(site, owner_data, session_factory):
    assert invite(site, FRIEND).status_code == 201
    friend = signed_in(site, FRIEND)
    listed = friend.get("/api/applications", headers=tokenised(friend)).json()
    assert listed["items"] == [] and listed["total"] == 0  # not the owner's applications
    with session_factory() as s:
        made = s.scalars(select(User).where(User.email == FRIEND)).one()
        assert made.id != owner_data and made.is_admin is False and made.display_name == "Friend"
        assert s.scalars(select(Invite)).all() == []  # the invitation is used up


def test_a_new_account_never_sees_the_owners_data_and_cannot_write_to_it(site, owner_data):
    invite(site, FRIEND)
    friend = signed_in(site, FRIEND)
    assert friend.get("/api/applications/owners-app", headers=tokenised(friend)).status_code == 404
    reply = friend.post("/api/applications/owners-app/status", headers=tokenised(friend),
                        json={"expected": "Applied", "value": "Rejected"})
    assert reply.status_code == 404
    made = friend.post("/api/applications", headers=tokenised(friend),
                       json={"company": "Initech", "role": "SDE"})
    assert made.status_code == 201
    owner = admin_browser(site)
    assert "Initech" not in owner.get("/api/applications", headers=tokenised(owner)).text


def test_with_invite_only_off_anyone_may_join(hosted, session_factory, make_sync):
    open_site = make_site(dataclasses.replace(hosted, invite_only=False), session_factory,
                          make_sync)
    friend = signed_in(open_site, STRANGER)
    assert friend.get("/api/dashboard", headers=tokenised(friend)).status_code == 200


def test_the_address_match_ignores_capital_letters(site):
    invite(site, FRIEND)
    browser = signed_in(site, "Friend@Example.COM")
    assert browser.get("/api/dashboard", headers=tokenised(browser)).status_code == 200
    with site.app.state.sessions() as s:
        assert s.scalars(select(User).where(User.email == FRIEND)).one() is not None


def test_signing_in_again_finds_the_same_account(site, session_factory):
    invite(site, FRIEND)
    signed_in(site, FRIEND)
    signed_in(site, FRIEND)
    with session_factory() as s:
        assert len(s.scalars(select(User).where(User.email == FRIEND)).all()) == 1
        assert s.scalars(select(User).where(User.email == FRIEND)).one().last_login_at is not None


def test_the_owners_google_address_opens_the_owners_own_account(site, owner_data):
    owner = signed_in(site, ADMIN)  # PREPPILOT_ADMIN_EMAIL was bound to the first user
    assert [a["id"] for a in owner.get("/api/applications", headers=tokenised(owner))
            .json()["items"]] == ["owners-app"]
    status = owner.get("/api/system/status", headers=tokenised(owner)).json()
    assert status["user"]["is_admin"] is True and status["invite_only"] is True


def test_an_unverified_google_address_is_never_accepted(site):
    invite(site, FRIEND)
    FakeFlow.verified = False
    _, back = google_sign_in(site, FRIEND)
    assert back.status_code == 403 and auth.COOKIE not in back.headers.get("set-cookie", "")


def test_the_site_stops_adding_people_at_the_limit(hosted, session_factory, monkeypatch):
    monkeypatch.setattr(accounts, "MAX_PEOPLE", 1)
    with session_factory.begin() as s:
        s.add(User(display_name="Owner"))
    open_settings = dataclasses.replace(hosted, invite_only=False)
    with session_factory.begin() as s:
        result = accounts.sign_in(s, open_settings, "new@example.com")
    assert result.user is None and "full" in (result.reason or "")


def test_the_names_made_from_an_address_are_tidy():
    assert accounts.name_from("jane.doe99@example.com") == "Jane Doe"
    assert accounts.name_from("1234@example.com") == "New user"


# -- turning someone off ----------------------------------------------------------------------


def test_a_turned_off_account_is_signed_out_at_once_and_cannot_return(site, session_factory):
    invite(site, FRIEND)
    friend = signed_in(site, FRIEND)
    assert friend.get("/api/dashboard", headers=tokenised_for(friend)).status_code == 200
    with session_factory() as s:
        friend_id = s.scalars(select(User).where(User.email == FRIEND)).one().id
    admin = admin_browser(site)
    head = tokenised(admin)
    assert admin.post(f"/api/people/{friend_id}:disable", headers=head).status_code == 200
    assert friend.get("/api/dashboard", headers=tokenised_for(friend)).status_code == 401
    _, back = google_sign_in(site, FRIEND)
    assert back.status_code == 403 and "turned off" in back.text
    assert admin.post(f"/api/people/{friend_id}:enable", headers=head).status_code == 200
    assert friend.get("/api/dashboard", headers=tokenised_for(friend)).status_code == 200


def test_the_owner_cannot_be_turned_off(site, owner_data):
    admin = admin_browser(site)
    reply = admin.post(f"/api/people/{owner_data}:disable", headers=tokenised(admin))
    assert reply.status_code == 409


# -- the admin's list -------------------------------------------------------------------------


def test_the_admin_sees_people_and_pending_invitations(site, owner_data):
    invite(site, FRIEND)
    admin = admin_browser(site)
    body = admin.get("/api/people", headers=tokenised(admin)).json()
    assert body["invite_only"] is True
    assert [p["id"] for p in body["people"]] == [owner_data]
    assert body["people"][0]["is_admin"] is True and body["people"][0]["email"] == ADMIN
    assert [i["email"] for i in body["invites"]] == [FRIEND]


def test_invitations_can_be_added_and_taken_back(site):
    admin = admin_browser(site)
    made = admin.post("/api/people/invites", json={"email": " New@Example.com "},
                      headers=tokenised(admin))
    assert made.status_code == 201 and made.json()["email"] == "new@example.com"
    again = admin.post("/api/people/invites", json={"email": "new@example.com"},
                       headers=tokenised(admin))
    assert again.status_code == 409
    bad = admin.post("/api/people/invites", json={"email": "nope"}, headers=tokenised(admin))
    assert bad.status_code == 422
    gone = admin.delete(f"/api/people/invites/{made.json()['id']}", headers=tokenised(admin))
    assert gone.status_code == 200
    _, back = google_sign_in(site, "new@example.com")
    assert back.status_code == 403


def test_someone_with_an_account_cannot_be_invited_again(site):
    invite(site, FRIEND)
    signed_in(site, FRIEND)
    reply = invite(site, FRIEND)
    assert reply.status_code == 409


def test_an_ordinary_account_cannot_manage_people(site):
    invite(site, FRIEND)
    friend = signed_in(site, FRIEND)
    for call in (lambda: friend.get("/api/people", headers=tokenised(friend)),
                 lambda: friend.post("/api/people/invites", json={"email": "a@b.co"},
                                     headers=tokenised(friend))):
        assert call().status_code == 403


def test_a_local_install_has_no_people_list(client):
    assert client.get("/api/people").status_code == 404


# -- the data migration -----------------------------------------------------------------------


def test_the_migration_makes_the_oldest_user_the_admin(url):
    upgrade(url, "0006")
    engine = create_engine(url)
    with engine.begin() as conn:
        for uid, when in (("u-old", "2026-01-01 00:00:00"), ("u-new", "2026-06-01 00:00:00")):
            conn.execute(text('INSERT INTO "user" (id, display_name, timezone, created_at, '
                              'updated_at) VALUES (:i, :n, :t, :c, :c)'),
                         {"i": uid, "n": uid, "t": "UTC", "c": when})
    upgrade(url)
    with engine.connect() as conn:
        admins = dict(conn.execute(text('SELECT id, is_admin FROM "user"')).all())
    engine.dispose()
    assert bool(admins["u-old"]) is True and bool(admins["u-new"]) is False


def test_an_account_that_already_holds_the_admin_address_becomes_the_admin(session_factory):
    """The owner connected Google before accounts existed, so the address is already saved."""
    with session_factory() as s, s.begin():
        s.add(User(email=ADMIN, is_admin=False))
    with session_factory() as s, s.begin():
        accounts.bind_admin_email(s, ADMIN.upper())
    with session_factory() as s:
        assert s.scalars(select(User)).one().is_admin is True
