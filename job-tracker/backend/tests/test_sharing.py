# ruff: noqa: F401, F811  (fixtures are imported from test_accounts)
"""Sharing: one person lets another look at their tracker, read-only (decision C13).

All addresses and values are made up. Google is never called."""

import dataclasses
from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.models import (
    Activity,
    Actor,
    Application,
    ApplicationContact,
    Communication,
    Contact,
    Share,
    User,
)
from tests.test_accounts import (
    ADMIN,
    FRIEND,
    STRANGER,
    _reset_flow,
    admin_browser,
    google_sign_in,
    hosted,
    invite,
    make_site,
    owner_data,
    signed_in,
    site,
    stored_hash,
    tokenised,
    tokenised_for,
)

VIEW_AS = "X-PrepPilot-View-As"
PRIVATE_TEXT = "private-words-to-a-recruiter"


@pytest.fixture
def ann(site, session_factory, owner_data):
    """The owner's account has an application, a contact who is linked to it, and a message."""
    with session_factory() as s, s.begin():
        s.add(Contact(id="c1", owner_id=owner_data, name="Ravi Recruiter",
                      email="ravi@acme.example"))
        s.flush()
        s.add(ApplicationContact(id="l1", owner_id=owner_data, application_id="owners-app",
                                 contact_id="c1"))
        s.add(Communication(id="m1", owner_id=owner_data, application_id="owners-app",
                            channel="email", occurred_at=datetime(2026, 12, 1, tzinfo=UTC),
                            original_text=PRIVATE_TEXT))
        s.add(Activity(owner_id=owner_data, application_id="owners-app",
                       type="communication_logged", actor=Actor.ME,
                       payload={"contact": "Ravi Recruiter"},
                       occurred_at=datetime(2026, 12, 1, tzinfo=UTC)))
    return owner_data


def user_id(session_factory, email: str) -> str:
    with session_factory() as s:
        return s.scalars(select(User).where(User.email == email)).one().id


def share(site, email: str):
    owner = admin_browser(site)
    return owner.post("/api/sharing", json={"email": email}, headers=tokenised(owner))


@pytest.fixture
def friend(site, ann):
    """A signed-in friend with an account of their own, whom Ann has shared with."""
    invite(site, FRIEND)
    browser = signed_in(site, FRIEND)
    assert share(site, FRIEND).status_code == 201
    return browser


def looking(browser, ann_id: str) -> dict:
    return {**tokenised(browser), VIEW_AS: ann_id}


# -- sharing and un-sharing ---------------------------------------------------------------------


def test_you_can_share_by_email_and_take_it_back(site, ann):
    owner = admin_browser(site)
    made = owner.post("/api/sharing", json={"email": " Mentor@Example.com "},
                      headers=tokenised(owner))
    assert made.status_code == 201 and made.json()["email"] == "mentor@example.com"
    listed = owner.get("/api/sharing", headers=tokenised(owner)).json()
    assert [s["email"] for s in listed["shares"]] == ["mentor@example.com"]
    assert owner.delete(f"/api/sharing/{made.json()['id']}",
                        headers=tokenised(owner)).status_code == 200
    assert owner.get("/api/sharing", headers=tokenised(owner)).json()["shares"] == []


def test_sharing_refuses_a_bad_address_a_repeat_and_yourself(site, ann, session_factory):
    owner = admin_browser(site)
    head = tokenised(owner)
    assert owner.post("/api/sharing", json={"email": "nope"}, headers=head).status_code == 422
    assert owner.post("/api/sharing", json={"email": ADMIN}, headers=head).status_code == 422
    assert owner.post("/api/sharing", json={"email": "a@b.co"}, headers=head).status_code == 201
    assert owner.post("/api/sharing", json={"email": "A@B.co"}, headers=head).status_code == 409


def test_sharing_stops_at_the_limit(site, ann, monkeypatch):
    from app import sharing

    monkeypatch.setattr(sharing, "MAX_SHARES", 2)
    owner = admin_browser(site)
    head = tokenised(owner)
    for n in range(2):
        assert owner.post("/api/sharing", json={"email": f"p{n}@b.co"},
                          headers=head).status_code == 201
    assert owner.post("/api/sharing", json={"email": "p9@b.co"}, headers=head).status_code == 409


def test_you_cannot_remove_someone_elses_share(site, ann, friend):
    owner = admin_browser(site)
    share_id = owner.get("/api/sharing", headers=tokenised(owner)).json()["shares"][0]["id"]
    reply = friend.delete(f"/api/sharing/{share_id}", headers=tokenised(friend))
    assert reply.status_code == 404
    with site.app.state.sessions() as s:
        assert s.get(Share, share_id) is not None


def test_a_local_install_has_no_sharing(client):
    assert client.get("/api/sharing").status_code == 404
    assert client.get("/api/shared").status_code == 404


# -- shared with me ---------------------------------------------------------------------------


def test_the_friend_sees_who_has_shared_with_them(site, ann, friend):
    body = friend.get("/api/shared", headers=tokenised(friend)).json()
    assert [t["id"] for t in body["trackers"]] == [ann]
    assert body["trackers"][0]["email"] == ADMIN


def test_someone_nobody_shared_with_sees_nothing_shared(site, ann):
    invite(site, STRANGER)
    other = signed_in(site, STRANGER)
    assert other.get("/api/shared", headers=tokenised(other)).json() == {"trackers": []}


# -- looking at a shared tracker --------------------------------------------------------------


def test_the_friend_sees_the_shared_dashboard_and_applications_but_not_their_own(site, ann, friend):
    head = looking(friend, ann)
    listed = friend.get("/api/applications", headers=head).json()
    assert [a["id"] for a in listed["items"]] == ["owners-app"]
    assert friend.get("/api/dashboard", headers=head).json()["total"] == 1
    assert friend.get("/api/applications/owners-app", headers=head).status_code == 200
    own = friend.get("/api/applications", headers=tokenised(friend)).json()
    assert own["items"] == []  # without the header they are looking at their own tracker


def test_a_shared_view_hides_contacts_and_message_text(site, ann, friend):
    detail = friend.get("/api/applications/owners-app", headers=looking(friend, ann))
    assert detail.status_code == 200
    body = detail.json()
    assert body["contacts"] == [] and body["communications"] == [] and body["followups"] == []
    assert PRIVATE_TEXT not in detail.text and "Ravi" not in detail.text
    assert all(a["payload"] is None for a in body["activity"])


def test_the_status_page_says_whose_tracker_it_is_and_that_it_is_view_only(site, ann, friend):
    status = friend.get("/api/system/status", headers=looking(friend, ann)).json()
    assert status["role"] == "viewer" and status["viewing"] == "Owner"
    assert "google" not in status and "sync" not in status
    own = friend.get("/api/system/status", headers=tokenised(friend)).json()
    assert own["role"] == "owner" and "viewing" not in own


def test_nothing_can_be_changed_through_a_shared_view(site, ann, friend, session_factory):
    head = looking(friend, ann)
    attempts = [
        friend.post("/api/applications/owners-app/status", headers=head,
                    json={"expected": "Applied", "value": "Rejected"}),
        friend.patch("/api/applications/owners-app", headers=head, json={"company": "X"}),
        friend.post("/api/applications", headers=head, json={"company": "Y", "role": "Z"}),
        friend.get("/api/contacts", headers=head),
        friend.get("/api/followups", headers=head),
        friend.get("/api/settings", headers=head),
        friend.get("/api/people", headers=head),
        friend.get("/api/sharing", headers=head),
        friend.post("/api/google/disconnect", headers=head),
    ]
    assert [r.status_code for r in attempts] == [403] * len(attempts)
    with session_factory() as s:
        assert s.get(Application, "owners-app").status == "Applied"
        assert s.scalars(select(Application).where(Application.company == "Y")).first() is None


def test_a_tracker_that_is_not_shared_cannot_be_opened(site, ann, session_factory):
    invite(site, STRANGER)
    other = signed_in(site, STRANGER)
    assert other.get("/api/applications", headers=looking(other, ann)).status_code == 403
    assert other.get("/api/applications", headers=looking(other, "no-such-id")).status_code == 403


def test_you_cannot_open_your_own_tracker_as_a_guest(site, ann, friend, session_factory):
    mine = user_id(session_factory, FRIEND)
    assert friend.get("/api/applications", headers=looking(friend, mine)).status_code == 403


def test_taking_the_share_back_ends_access_at_once(site, ann, friend):
    assert friend.get("/api/applications", headers=looking(friend, ann)).status_code == 200
    owner = admin_browser(site)
    share_id = owner.get("/api/sharing", headers=tokenised(owner)).json()["shares"][0]["id"]
    assert owner.delete(f"/api/sharing/{share_id}", headers=tokenised(owner)).status_code == 200
    assert friend.get("/api/applications", headers=looking(friend, ann)).status_code == 403
    assert friend.get("/api/shared", headers=tokenised(friend)).json() == {"trackers": []}


def test_a_turned_off_sharer_can_no_longer_be_viewed(site, ann, friend, session_factory):
    with session_factory() as s, s.begin():
        s.get(User, ann).disabled_at = datetime(2026, 12, 2, tzinfo=UTC)
    assert friend.get("/api/applications", headers=looking(friend, ann)).status_code == 403
    assert friend.get("/api/shared", headers=tokenised(friend)).json() == {"trackers": []}


def test_the_share_belongs_to_the_address_so_it_follows_a_new_account(site, ann, session_factory):
    """Shared before the friend ever signed in: it is waiting for them."""
    assert share(site, FRIEND).status_code == 201
    browser = signed_in(site, FRIEND)  # not invited, but shared with, so may join
    assert browser.get("/api/applications", headers=looking(browser, ann)).status_code == 200


def test_being_shared_with_lets_you_join_an_invite_only_site(site, ann):
    _, refused = google_sign_in(site, STRANGER)
    assert refused.status_code == 403
    assert share(site, STRANGER).status_code == 201
    _, back = google_sign_in(site, STRANGER)
    assert back.status_code == 200


def test_a_view_only_guest_from_the_older_list_ignores_the_header(hosted, session_factory,
                                                                  make_sync, ann):
    """The older view-only guests are unchanged, and cannot switch to another tracker."""
    from tests.test_viewer_access import GUEST

    guest_site = make_site(dataclasses.replace(hosted, viewer_emails=frozenset({GUEST})),
                           session_factory, make_sync)
    guest = signed_in(guest_site, GUEST)
    reply = guest.get("/api/applications", headers=looking(guest, "someone-else"))
    assert reply.status_code == 200 and reply.json()["items"][0]["id"] == "owners-app"


def test_the_header_means_nothing_on_a_local_install(client):
    assert client.get("/api/applications", headers={VIEW_AS: "anyone"}).status_code == 200
