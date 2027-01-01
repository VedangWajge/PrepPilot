# ruff: noqa: F401, F811  (fixtures are imported from test_accounts and test_sharing)
"""Your own account: your name, a copy of your data, and leaving (decision C13).

All values are made up. Google is never called."""

import json

import pytest
from sqlalchemy import func, select

from app import tenancy
from app.google.auth import SERVICE, TOKEN_KEY
from app.models import Application, Contact, Secret, Share, User
from app.secret_store import DbSecrets, ScopedSecrets
from tests.test_accounts import (
    ADMIN,
    FRIEND,
    STRANGER,
    _reset_flow,
    admin_browser,
    hosted,
    invite,
    owner_data,
    signed_in,
    site,
    stored_hash,
    tokenised,
)
from tests.test_sharing import ann, friend, share, user_id


def own(browser):
    return tokenised(browser)


@pytest.fixture
def with_data(site, friend, session_factory):
    """The friend has an application and a contact of their own."""
    mine = user_id(session_factory, FRIEND)
    with session_factory() as s, s.begin():
        s.add(Application(id="friends-app", owner_id=mine, company="Initech", status="Applied"))
        s.add(Contact(id="friends-contact", owner_id=mine, name="Pat"))
    return mine


def test_you_can_see_and_change_your_name(site, friend):
    assert friend.get("/api/me", headers=own(friend)).json() == {
        "name": "Friend", "email": FRIEND, "is_admin": False}
    changed = friend.put("/api/me", json={"name": "  Fri   Day "}, headers=own(friend))
    assert changed.status_code == 200 and changed.json()["name"] == "Fri Day"
    status = friend.get("/api/system/status", headers=own(friend)).json()
    assert status["user"]["name"] == "Fri Day"


def test_a_name_must_be_there_and_not_too_long(site, friend):
    for name in ("", "   ", "x" * 61):
        assert friend.put("/api/me", json={"name": name}, headers=own(friend)).status_code == 422


def test_the_export_holds_only_your_own_data(site, friend, with_data):
    reply = friend.get("/api/me/export", headers=own(friend))
    assert reply.status_code == 200
    assert "attachment" in reply.headers["content-disposition"]
    tables = json.loads(reply.text)["tables"]
    assert [a["id"] for a in tables["application"]] == ["friends-app"]
    assert [c["name"] for c in tables["contact"]] == ["Pat"]
    assert "owners-app" not in reply.text and "secret" not in tables


def test_leaving_removes_you_and_all_your_data_and_nothing_else(site, friend, with_data,
                                                               session_factory, ann):
    me = with_data
    reply = friend.post("/api/me:delete", json={"confirm": "DELETE"}, headers=own(friend))
    assert reply.status_code == 200 and reply.json() == {"deleted": True}
    with session_factory() as s:
        assert s.get(User, me) is None
        assert s.get(Application, "friends-app") is None
        assert s.get(Contact, "friends-contact") is None
        assert s.get(Application, "owners-app") is not None  # the owner's data is untouched
        assert s.scalar(select(func.count()).select_from(Share)) == 0  # the share to them is gone
    assert friend.get("/api/dashboard", headers=own(friend)).status_code == 401  # signed out


def test_leaving_needs_the_word_and_the_owner_cannot_leave(site, friend, ann):
    assert friend.post("/api/me:delete", json={"confirm": "yes"},
                       headers=own(friend)).status_code == 422
    assert friend.get("/api/me", headers=own(friend)).status_code == 200  # still here
    owner = admin_browser(site)
    assert owner.post("/api/me:delete", json={"confirm": "delete"},
                      headers=own(owner)).status_code == 409


def test_leaving_removes_your_google_token_and_ai_key(site, friend, with_data, session_factory):
    store = ScopedSecrets(DbSecrets(session_factory, "k" * 48))
    with tenancy.acting_as(with_data):
        saved = {"refresh_token": "r", "client_id": "i", "client_secret": "s", "scopes": [],
                 "account": "a"}
        store.set_password(SERVICE, TOKEN_KEY, json.dumps(saved))
        store.set_password(SERVICE, "gemini-api-key", "k" * 30)
    with session_factory() as s:
        assert len([n for n in s.scalars(select(Secret.name)) if with_data in n]) == 2
    friend.post("/api/me:delete", json={"confirm": "delete"}, headers=own(friend))
    with session_factory() as s:
        names = s.scalars(select(Secret.name)).all()
    assert not [n for n in names if with_data in n]


def test_leaving_also_clears_shares_you_made(site, friend, with_data, session_factory):
    mine = with_data
    owner_mail = "mentor@example.com"
    friend.post("/api/sharing", json={"email": owner_mail}, headers=own(friend))
    friend.post("/api/me:delete", json={"confirm": "delete"}, headers=own(friend))
    with session_factory() as s:
        assert s.scalars(select(Share).where(Share.sharer_id == mine)).all() == []


def test_a_guest_and_a_local_install_have_no_account_page(site, friend, ann, client):
    looking = {**own(friend), "X-PrepPilot-View-As": ann}
    assert friend.get("/api/me", headers=looking).status_code == 403
    assert client.get("/api/me").status_code == 404
