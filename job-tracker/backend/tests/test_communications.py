from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models import (
    Activity,
    Application,
    ApplicationContact,
    Communication,
    CommunicationSummary,
    Contact,
    ImmutableError,
    User,
)

PAST = "2026-12-01T09:00:00Z"


@pytest.fixture
def owner(session_factory) -> str:
    with session_factory() as s, s.begin():
        user = User()
        s.add(user)
        s.flush()
        return user.id


@pytest.fixture
def world(session_factory, owner):
    """Two applications and two contacts; Priya is linked to a1 only."""
    with session_factory() as s, s.begin():
        s.add_all([
            Application(id="a1", owner_id=owner, company="Acme", status="Applied"),
            Application(id="a2", owner_id=owner, company="Globex", status="Applied"),
            Contact(id="c1", owner_id=owner, name="Priya Sharma"),
            Contact(id="c2", owner_id=owner, name="Ben Hall"),
        ])
        s.flush()
        s.add(ApplicationContact(owner_id=owner, application_id="a1", contact_id="c1"))


def log(client, **fields):
    body = {"application_id": "a1", "channel": "email", "occurred_at": PAST,
            "original_text": "Hello", **fields}
    return client.post("/api/communications", json=body)


def link_time(session_factory):
    with session_factory() as s:
        return s.scalar(select(ApplicationContact.last_communication_at))


# -- logging -----------------------------------------------------------------------------------


def test_the_log_needs_the_session_token(client, world):
    wrong = {"X-PrepPilot-Token": "wrong"}
    assert client.get("/api/communications?application_id=a1", headers=wrong).status_code == 401
    assert client.post("/api/communications", json={}, headers=wrong).status_code == 401


def test_an_entry_on_an_application_is_saved_and_listed(client, world):
    r = log(client, direction="outbound", channel="linkedin")
    assert r.status_code == 201
    body = r.json()
    assert body["application_id"] == "a1" and body["contact_id"] is None
    assert body["channel"] == "linkedin" and body["direction"] == "outbound"
    assert body["source"] == "manual" and body["summaries"] == []
    listed = client.get("/api/communications?application_id=a1").json()
    assert listed["total"] == 1 and listed["items"][0]["id"] == body["id"]


def test_the_direction_defaults_to_unknown(client, world):
    assert log(client).json()["direction"] == "unknown"


def test_an_entry_on_a_contact_alone_is_allowed(client, world):
    r = log(client, application_id=None, contact_id="c2")
    assert r.status_code == 201
    assert r.json()["contact_name"] == "Ben Hall"


def test_an_entry_needs_an_application_or_a_contact(client, world):
    r = log(client, application_id=None)
    assert r.status_code == 422 and r.json()["field"] == "application_id"


def test_the_text_is_stored_word_for_word(client, world, session_factory):
    text = "  Hi Priya,\r\n\r\n   thanks!  \n\n"
    body = log(client, original_text=text).json()
    assert body["original_text"] == text
    with session_factory() as s:
        assert s.scalar(select(Communication.original_text)) == text


@pytest.mark.parametrize("text", ["", "   ", "\n\t "])
def test_a_blank_entry_is_refused(client, world, text):
    r = log(client, original_text=text)
    assert r.status_code == 422 and r.json()["field"] == "original_text"


def test_a_very_long_entry_is_refused(client, world):
    assert log(client, original_text="x" * 20_001).status_code == 422
    assert log(client, original_text="x" * 20_000).status_code == 201


def test_an_unknown_channel_or_direction_is_refused(client, world):
    assert log(client, channel="telegram").status_code == 422
    assert log(client, direction="sideways").status_code == 422


def test_an_unknown_field_is_refused_so_nothing_is_silently_dropped(client, world):
    assert log(client, source="gmail").status_code == 422


def test_an_unknown_application_or_contact_is_a_404(client, world):
    assert log(client, application_id="nope").status_code == 404
    assert log(client, application_id=None, contact_id="nope").status_code == 404


def test_a_future_date_is_refused(client, world):
    soon = (datetime.now(UTC) + timedelta(days=1)).isoformat()
    r = log(client, occurred_at=soon)
    assert r.status_code == 422 and r.json()["field"] == "occurred_at"


def test_a_clock_a_few_minutes_fast_is_not_the_future(client, world):
    fast = (datetime.now(UTC) + timedelta(minutes=2)).isoformat()
    assert log(client, occurred_at=fast).status_code == 201


def test_a_date_without_a_zone_is_taken_as_utc(client, world):
    body = log(client, occurred_at="2026-12-01T09:00:00").json()
    assert body["occurred_at"].startswith("2026-12-01T09:00:00")


# -- both subjects -----------------------------------------------------------------------------


def test_an_entry_with_both_needs_the_contact_to_be_linked(client, world, session_factory):
    r = log(client, contact_id="c2")
    assert r.status_code == 422 and r.json()["field"] == "contact_id"
    assert log(client, application_id="a2", contact_id="c1").status_code == 422
    with session_factory() as s:
        assert s.scalar(select(Communication.id)) is None  # nothing was saved


def test_an_entry_with_both_updates_the_links_last_communication(client, world, session_factory):
    assert link_time(session_factory) is None
    log(client, contact_id="c1", occurred_at="2026-12-05T10:00:00Z")
    assert link_time(session_factory).day == 5
    log(client, contact_id="c1", occurred_at="2026-12-02T10:00:00Z")  # older: no change
    assert link_time(session_factory).day == 5
    log(client, contact_id="c1", occurred_at="2026-12-07T10:00:00Z")
    assert link_time(session_factory).day == 7


def test_an_entry_on_one_subject_leaves_the_link_alone(client, world, session_factory):
    log(client)
    log(client, application_id=None, contact_id="c1")
    assert link_time(session_factory) is None


# -- listing: newest first, once each ----------------------------------------------------------


def test_the_list_is_newest_first(client, world):
    log(client, original_text="old", occurred_at="2026-12-01T09:00:00Z")
    log(client, original_text="new", occurred_at="2026-12-09T09:00:00Z")
    log(client, original_text="mid", occurred_at="2026-12-05T09:00:00Z")
    items = client.get("/api/communications?application_id=a1").json()["items"]
    assert [i["original_text"] for i in items] == ["new", "mid", "old"]


def test_an_entry_on_both_shows_once_on_each_and_once_in_a_combined_list(client, world):
    log(client, contact_id="c1")
    log(client, application_id=None, contact_id="c1", original_text="contact only")
    log(client, original_text="application only")
    assert client.get("/api/communications?application_id=a1").json()["total"] == 2
    assert client.get("/api/communications?contact_id=c1").json()["total"] == 2
    both = client.get("/api/communications?application_id=a1&contact_id=c1").json()
    ids = [i["id"] for i in both["items"]]
    assert both["total"] == 3 and len(set(ids)) == 3  # the shared entry appears once


def test_other_peoples_entries_do_not_leak_into_a_list(client, world):
    log(client, application_id="a2", original_text="for a2")
    log(client, application_id=None, contact_id="c2", original_text="for c2")
    assert client.get("/api/communications?application_id=a1").json()["total"] == 0
    assert client.get("/api/communications?contact_id=c1").json()["total"] == 0


def test_a_list_needs_a_filter(client, world):
    assert client.get("/api/communications").status_code == 422


def test_the_application_and_the_contact_both_carry_their_entries(client, world):
    log(client, contact_id="c1", original_text="shared")
    app = client.get("/api/applications/a1").json()
    contact = client.get("/api/contacts/c1").json()
    assert [m["original_text"] for m in app["communications"]] == ["shared"]
    assert [m["original_text"] for m in contact["communications"]] == ["shared"]
    assert app["communications"][0]["contact_name"] == "Priya Sharma"


# -- immutability and corrections (FR-16) ------------------------------------------------------


def test_there_is_no_route_that_changes_or_deletes_an_entry(client, world):
    entry = log(client).json()
    url = f"/api/communications/{entry['id']}"
    for method in ("PATCH", "PUT", "DELETE", "POST"):
        r = client.request(method, url, json={"original_text": "changed"})
        assert r.status_code in (404, 405), method
    assert client.put("/api/communications", json={}).status_code == 405
    got = client.get("/api/communications?application_id=a1").json()["items"][0]
    assert got["original_text"] == "Hello"
    # And by inspection: the only routes under /communications are the list, the log, and saving
    # an AI summary beside an entry (spec 9). None of them touches the entry's own text.
    paths = client.app.openapi()["paths"]
    routes = {(m.upper(), p) for p, ops in paths.items() if "communications" in p for m in ops}
    assert routes == {("GET", "/api/communications"), ("POST", "/api/communications"),
                      ("POST", "/api/communications/{communication_id}/summary")}


def test_the_model_refuses_a_change_to_the_original_text(world, session_factory):
    with session_factory() as s, s.begin():
        owner = s.scalar(select(User.id))
        s.add(Communication(id="m1", owner_id=owner, application_id="a1", channel="email",
                            occurred_at=datetime(2026, 12, 1, tzinfo=UTC), original_text="Hello"))
    with pytest.raises(ImmutableError), session_factory() as s, s.begin():
        s.get(Communication, "m1").original_text = "Changed"


def test_a_correction_is_a_new_entry_that_points_at_the_original(client, world):
    first = log(client, original_text="Typo here").json()
    fix = log(client, original_text="Typo fixed", corrects_id=first["id"]).json()
    assert fix["corrects_id"] == first["id"] and fix["id"] != first["id"]
    items = client.get("/api/communications?application_id=a1").json()["items"]
    assert {i["original_text"] for i in items} == {"Typo here", "Typo fixed"}


def test_a_correction_inherits_where_the_original_belonged(client, world):
    first = log(client, contact_id="c1").json()
    fix = client.post("/api/communications", json={
        "channel": "email", "occurred_at": PAST, "original_text": "fixed",
        "corrects_id": first["id"]}).json()
    assert fix["application_id"] == "a1" and fix["contact_id"] == "c1"


def test_a_correction_of_nothing_is_a_404(client, world):
    r = log(client, corrects_id="nope")
    assert r.status_code == 404 and r.json()["field"] == "corrects_id"


# -- the timeline and privacy ------------------------------------------------------------------


def test_logging_adds_a_timeline_entry_without_the_text(client, world, session_factory):
    secret = "My salary expectation is 12 lakh, call me on +15550100123"
    log(client, contact_id="c1", direction="inbound", original_text=secret)
    with session_factory() as s:
        rows = s.scalars(select(Activity).where(Activity.type == "communication_logged")).all()
    assert len(rows) == 1
    a = rows[0]
    assert a.application_id == "a1" and a.contact_id == "c1" and a.actor == "me"
    assert a.payload == {"channel": "email", "direction": "inbound", "correction": False}
    assert secret not in str(a.payload)


def test_a_refused_entry_leaves_no_timeline_entry(client, world, session_factory):
    log(client, original_text=" ")
    log(client, contact_id="c2")
    with session_factory() as s:
        assert s.scalars(select(Activity)).all() == []


def test_summaries_are_listed_with_their_state(client, world, session_factory, owner):
    entry = log(client).json()
    with session_factory() as s, s.begin():
        s.add(CommunicationSummary(owner_id=owner, communication_id=entry["id"], text="Who: Priya",
                                   provider="gemini", state="pending"))
    got = client.get("/api/communications?application_id=a1").json()["items"][0]
    assert [(x["text"], x["state"]) for x in got["summaries"]] == [("Who: Priya", "pending")]


def test_the_phone_number_is_never_in_a_communication_answer(client, world, session_factory):
    with session_factory() as s, s.begin():
        s.get(Contact, "c1").phone_e164 = "+15550100123"
    log(client, contact_id="c1")
    assert "15550100123" not in client.get("/api/communications?contact_id=c1").text
    assert "15550100123" not in client.get("/api/applications/a1").text
