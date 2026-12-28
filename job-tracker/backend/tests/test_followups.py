from datetime import UTC, date, datetime

import pytest
from sqlalchemy import select

from app import dashboard, followups
from app.models import (
    Activity,
    Application,
    ApplicationContact,
    Communication,
    Contact,
    Followup,
    User,
)

NOW = datetime(2026, 12, 17, 10, 0, tzinfo=UTC)  # 17 Dec in India
TODAY = date(2026, 12, 17)


@pytest.fixture(autouse=True)
def clock(monkeypatch):
    monkeypatch.setattr(followups, "_now", lambda: NOW)
    monkeypatch.setattr(dashboard, "_now", lambda: NOW)


@pytest.fixture
def owner(session_factory) -> str:
    with session_factory() as s, s.begin():
        user = User()
        s.add(user)
        s.flush()
        return user.id


@pytest.fixture
def world(session_factory, owner):
    """a1 Applied (Priya linked), a2 Rejected, a3 Applied with a Sheet date; Ben is unlinked."""
    with session_factory() as s, s.begin():
        s.add_all([
            Application(id="a1", owner_id=owner, company="Acme", status="Applied"),
            Application(id="a2", owner_id=owner, company="Globex", status="Rejected"),
            Application(id="a3", owner_id=owner, company="Initech", status="Applied",
                        next_followup_on=date(2026, 12, 10)),
            Contact(id="c1", owner_id=owner, name="Priya Sharma"),
            Contact(id="c2", owner_id=owner, name="Ben Hall"),
        ])
        s.flush()
        s.add(ApplicationContact(id="l1", owner_id=owner, application_id="a1", contact_id="c1"))


def add(client, app="a1", **body):
    return client.post(f"/api/applications/{app}/followups", json=body)


def listed(client, state="open", **params):
    q = "&".join(f"{k}={v}" for k, v in {"state": state, **params}.items())
    return client.get(f"/api/followups?{q}").json()["items"]


def rows(session_factory):
    with session_factory() as s:
        return s.scalars(select(Followup).order_by(Followup.created_at, Followup.id)).all()


def inbound(client, **fields):
    body = {"application_id": "a1", "contact_id": "c1", "channel": "email",
            "direction": "inbound", "occurred_at": "2026-12-16T09:00:00Z",
            "original_text": "reply", **fields}
    return client.post("/api/communications", json=body)


# -- scheduling --------------------------------------------------------------------------------


def test_followups_need_the_session_token(client, world):
    wrong = {"X-PrepPilot-Token": "wrong"}
    assert client.get("/api/followups", headers=wrong).status_code == 401
    assert client.post("/api/applications/a1/followups", json={}, headers=wrong).status_code == 401


def test_the_default_is_seven_days_from_today_in_india(client, world):
    r = add(client)
    assert r.status_code == 201
    body = r.json()
    assert body["due_on"] == "2026-12-24" and body["interval_days"] == 7
    assert body["state"] == "scheduled" and body["display_state"] == "scheduled"
    assert body["company"] == "Acme" and body["contact_id"] is None


def test_a_late_evening_utc_is_already_tomorrow_in_india(client, world, monkeypatch):
    monkeypatch.setattr(followups, "_now", lambda: datetime(2026, 12, 17, 20, 0, tzinfo=UTC))
    assert add(client).json()["due_on"] == "2026-12-25"  # 18 Dec in India, plus 7


def test_the_global_default_can_be_changed(client, world):
    assert client.get("/api/followup-settings").json() == {"default_interval_days": 7}
    assert client.put("/api/followup-settings", json={"default_interval_days": 3}).json() == {
        "default_interval_days": 3}
    assert client.get("/api/followup-settings").json() == {"default_interval_days": 3}
    assert add(client).json()["due_on"] == "2026-12-20"


@pytest.mark.parametrize("value", [0, -1, 366, "x", None])
def test_a_bad_global_interval_is_refused(client, world, value):
    assert client.put("/api/followup-settings", json={"default_interval_days": value}
                      ).status_code == 422
    assert client.get("/api/followup-settings").json() == {"default_interval_days": 7}


def test_the_interval_comes_from_the_link_then_the_application_then_the_global_default(
        client, world):
    client.put("/api/followup-settings", json={"default_interval_days": 10})
    global_level = add(client).json()
    assert global_level["interval_days"] == 10
    client.post(f"/api/followups/{global_level['id']}:cancel")
    assert client.put("/api/applications/a1/followup-interval", json={"interval_days": 5}
                      ).json() == {"application_id": "a1", "followup_interval_days": 5}
    app_level = add(client).json()
    client.post(f"/api/followups/{app_level['id']}:cancel")
    assert app_level["interval_days"] == 5 and app_level["due_on"] == "2026-12-22"
    r = client.patch("/api/applications/a1/contacts/c1", json={"followup_interval_days": 3})
    assert r.status_code == 200
    with_link = add(client, contact_id="c1").json()
    assert with_link["interval_days"] == 3 and with_link["due_on"] == "2026-12-20"
    assert add(client, app="a3", interval_days=2).json()["interval_days"] == 2
    # An interval in the request beats all three.
    client.post(f"/api/followups/{with_link['id']}:cancel")
    assert add(client, contact_id="c1", interval_days=9).json()["interval_days"] == 9


def test_clearing_an_override_falls_back(client, world):
    client.put("/api/applications/a1/followup-interval", json={"interval_days": 5})
    client.put("/api/applications/a1/followup-interval", json={"interval_days": None})
    assert add(client).json()["interval_days"] == 7
    client.patch("/api/applications/a1/contacts/c1", json={"followup_interval_days": 3})
    r = client.patch("/api/applications/a1/contacts/c1", json={"followup_interval_days": None})
    assert r.status_code == 200
    assert r.json()["contacts"][0]["followup_interval_days"] is None


@pytest.mark.parametrize("value", [0, 366, "soon"])
def test_a_bad_override_is_refused(client, world, value):
    assert client.put("/api/applications/a1/followup-interval",
                      json={"interval_days": value}).status_code == 422
    assert client.patch("/api/applications/a1/contacts/c1",
                        json={"followup_interval_days": value}).status_code == 422


def test_an_override_on_an_unknown_application_is_a_404(client, world):
    assert client.put("/api/applications/nope/followup-interval",
                      json={"interval_days": 3}).status_code == 404


def test_a_given_date_is_used_as_it_is(client, world):
    assert add(client, due_on="2026-12-30").json()["due_on"] == "2026-12-30"


def test_a_finished_application_has_no_followups(client, world):
    r = add(client, app="a2")
    assert r.status_code == 422 and "Rejected" in r.json()["detail"]


def test_an_unknown_application_or_a_contact_that_is_not_linked_is_refused(client, world):
    assert add(client, app="nope").status_code == 404
    r = add(client, contact_id="c2")
    assert r.status_code == 422 and r.json()["field"] == "contact_id"


def test_one_open_followup_per_application_and_per_contact(client, world):
    first = add(client).json()
    again = add(client)
    assert again.status_code == 409 and again.json()["existing_followup_id"] == first["id"]
    assert add(client, contact_id="c1").status_code == 201  # a different subject
    assert add(client, contact_id="c1").status_code == 409
    client.post(f"/api/followups/{first['id']}:cancel")
    assert add(client).status_code == 201  # the old one is finished


def test_a_bad_request_body_is_refused(client, world):
    assert add(client, interval_days=0).status_code == 422
    assert add(client, surprise=1).status_code == 422
    assert add(client, due_on="not a date").status_code == 422


# -- reading -----------------------------------------------------------------------------------


def test_due_means_today_or_earlier_and_overdue_days_are_counted(client, world):
    add(client, app="a1", due_on="2026-12-14")
    add(client, app="a3", due_on="2026-12-17")
    got = listed(client, "due")
    assert [(i["company"], i["display_state"], i["overdue_days"]) for i in got] == [
        ("Acme", "overdue", 3), ("Initech", "due", 0)]


def test_upcoming_and_open_and_application_filters(client, world):
    add(client, app="a1", due_on="2026-12-20")
    add(client, app="a3", due_on="2026-12-18")
    assert [i["company"] for i in listed(client, "upcoming")] == ["Initech", "Acme"]
    assert listed(client, "due") == []
    assert len(listed(client, "open")) == 2
    only = listed(client, "open", application_id="a1")
    assert [i["company"] for i in only] == ["Acme"]


def test_finished_applications_have_no_due_reminders(client, world, session_factory, owner):
    with session_factory() as s, s.begin():
        s.add(Followup(owner_id=owner, application_id="a2", due_on=date(2026, 12, 1),
                       interval_days=7, state="scheduled"))
    assert listed(client, "due") == []
    assert len(listed(client, "open")) == 1  # still listed when asked for by state open


def test_a_bad_state_is_refused(client, world):
    assert client.get("/api/followups?state=bogus").status_code == 422


# -- changing ----------------------------------------------------------------------------------


def test_reschedule_and_change_the_interval(client, world):
    item = add(client).json()
    r = client.patch(f"/api/followups/{item['id']}", json={"due_on": "2026-12-19"})
    assert r.status_code == 200 and r.json()["due_on"] == "2026-12-19"
    r = client.patch(f"/api/followups/{item['id']}", json={"interval_days": 14})
    assert r.json()["interval_days"] == 14 and r.json()["due_on"] == "2026-12-19"


def test_a_change_needs_something_to_change(client, world):
    item = add(client).json()
    assert client.patch(f"/api/followups/{item['id']}", json={}).status_code == 422
    assert client.patch(f"/api/followups/{item['id']}", json={"due_on": None}).status_code == 422
    assert client.patch("/api/followups/nope", json={"due_on": "2026-12-19"}).status_code == 404


def test_a_finished_followup_cannot_be_changed(client, world):
    item = add(client).json()
    client.post(f"/api/followups/{item['id']}:cancel")
    r = client.patch(f"/api/followups/{item['id']}", json={"due_on": "2026-12-30"})
    assert r.status_code == 409 and r.json()["state"] == "cancelled"
    assert client.post(f"/api/followups/{item['id']}:cancel").status_code == 409


# -- completing --------------------------------------------------------------------------------


def done(client, fid, **fields):
    return client.post(f"/api/followups/{fid}:complete",
                       json={"channel": "email", "original_text": "Following up", **fields})


def test_completing_logs_the_send_keeps_history_and_schedules_the_next(
        client, world, session_factory):
    item = add(client, contact_id="c1").json()
    r = done(client, item["id"], original_text="  Hi Priya,\n  just checking in.  ")
    assert r.status_code == 200
    body = r.json()
    assert body["completed"]["state"] == "done" and body["completed"]["channel_used"] == "email"
    assert body["completed"]["communication_id"] == body["communication"]["id"]
    assert body["communication"]["original_text"] == "  Hi Priya,\n  just checking in.  "
    assert body["communication"]["direction"] == "outbound"
    assert body["communication"]["contact_id"] == "c1"
    assert body["communication"]["application_id"] == "a1"
    assert body["next"]["state"] == "scheduled" and body["next"]["due_on"] == "2026-12-24"
    assert body["next"]["contact_id"] == "c1"
    assert [f.state for f in rows(session_factory)] == ["done", "scheduled"]
    with session_factory() as s:
        assert s.scalar(select(ApplicationContact.last_communication_at)) is not None
    history = listed(client, "history")
    assert [h["id"] for h in history] == [item["id"]]


def test_the_next_date_can_be_chosen_or_skipped(client, world):
    first = add(client).json()
    nxt = done(client, first["id"], next_due_on="2027-01-05", interval_days=30).json()["next"]
    assert nxt["due_on"] == "2027-01-05" and nxt["interval_days"] == 30
    last = done(client, nxt["id"], schedule_next=False).json()
    assert last["next"] is None
    assert listed(client, "open") == []


def test_the_next_interval_follows_the_one_it_replaces(client, world):
    first = add(client, interval_days=4).json()
    assert done(client, first["id"]).json()["next"]["due_on"] == "2026-12-21"


def test_a_refused_completion_changes_nothing(client, world, session_factory):
    item = add(client).json()
    assert done(client, item["id"], next_due_on="2026-12-01").status_code == 422
    assert done(client, item["id"], original_text="   ").status_code == 422
    assert done(client, item["id"], channel="telegram").status_code == 422
    with session_factory() as s:
        assert s.scalar(select(Communication.id)) is None
    assert [f.state for f in rows(session_factory)] == ["scheduled"]


def test_a_finished_followup_cannot_be_completed_again(client, world):
    item = add(client).json()
    done(client, item["id"])
    assert done(client, item["id"]).status_code == 409
    assert done(client, "nope").status_code == 404


def test_cancel_keeps_the_row_as_history(client, world, session_factory):
    item = add(client).json()
    r = client.post(f"/api/followups/{item['id']}:cancel")
    assert r.json()["state"] == "cancelled"
    assert [f.state for f in rows(session_factory)] == ["cancelled"]
    assert listed(client, "open") == []


# -- replies (FR-21) ---------------------------------------------------------------------------


def make_sent(client, text="sent", when="2026-12-10T09:00:00Z"):
    return client.post("/api/communications", json={
        "application_id": "a1", "contact_id": "c1", "channel": "email", "direction": "outbound",
        "occurred_at": when, "original_text": text})


def test_a_reply_after_the_last_message_sent_pauses_that_contacts_followup(client, world):
    item = add(client, contact_id="c1", due_on="2026-12-15").json()
    make_sent(client)
    assert inbound(client).status_code == 201
    got = listed(client, "paused")
    assert [g["id"] for g in got] == [item["id"]]
    assert got[0]["display_state"] == "paused_reply_received"
    assert listed(client, "due") == []  # no reminder while paused


def test_a_reply_older_than_the_last_message_sent_does_not_pause(client, world):
    add(client, contact_id="c1", due_on="2026-12-15")
    make_sent(client, when="2026-12-15T09:00:00Z")
    inbound(client, occurred_at="2026-12-14T09:00:00Z")
    assert listed(client, "paused") == []


def test_with_nothing_sent_a_reply_must_come_after_the_followup_was_made(
        client, world, session_factory, owner):
    with session_factory() as s, s.begin():
        s.add(Followup(owner_id=owner, application_id="a1", application_contact_id="l1",
                       due_on=date(2026, 12, 15), interval_days=7, state="scheduled",
                       created_at=datetime(2026, 12, 10, 9, 0, tzinfo=UTC)))
    inbound(client, occurred_at="2026-12-09T09:00:00Z")  # before the follow-up existed
    assert listed(client, "paused") == []
    inbound(client, occurred_at="2026-12-12T09:00:00Z")  # after it
    assert len(listed(client, "paused")) == 1


def test_only_a_reply_from_the_linked_contact_on_that_application_counts(client, world):
    add(client, contact_id="c1", due_on="2026-12-15")  # a link follow-up
    add(client, app="a3", due_on="2026-12-15")
    make_sent(client)
    # A message we sent is not a reply, and a note with no contact is not a reply.
    client.post("/api/communications", json={
        "application_id": "a1", "contact_id": "c1", "channel": "email", "direction": "outbound",
        "occurred_at": "2026-12-16T09:00:00Z", "original_text": "x"})
    inbound(client, contact_id=None)
    inbound(client, direction="unknown")
    assert listed(client, "paused") == []


def test_an_application_level_followup_is_not_paused_by_a_reply(client, world):
    add(client, due_on="2026-12-15")  # no contact
    make_sent(client)
    inbound(client)
    assert listed(client, "paused") == []


def test_resume_puts_a_paused_followup_back_and_it_can_be_completed_while_paused(client, world):
    item = add(client, contact_id="c1", due_on="2026-12-15").json()
    make_sent(client)
    inbound(client)
    assert client.post(f"/api/followups/{item['id']}:resume").json()["state"] == "scheduled"
    assert [i["id"] for i in listed(client, "due")] == [item["id"]]
    assert client.post(f"/api/followups/{item['id']}:resume").status_code == 409  # not paused now
    make_sent(client, when="2026-12-16T12:00:00Z")
    inbound(client, occurred_at="2026-12-16T15:00:00Z")
    assert done(client, item["id"]).status_code == 200  # paused ones can still be completed


def test_a_paused_followup_can_be_cancelled(client, world):
    item = add(client, contact_id="c1", due_on="2026-12-15").json()
    make_sent(client)
    inbound(client)
    assert client.post(f"/api/followups/{item['id']}:cancel").json()["state"] == "cancelled"


# -- the dashboard and the application's own fields --------------------------------------------


def dash(client):
    return client.get("/api/dashboard").json()


def test_followups_decide_the_dashboard_once_an_application_has_any(client, world):
    # a3 has an old Sheet date (10 Dec). With no follow-up it still shows as overdue.
    assert [i["company"] for i in dash(client)["followups"]["items"]] == ["Initech"]
    assert dash(client)["followups"]["items"][0]["followup_due_on"] == "2026-12-10"
    add(client, app="a3", due_on="2026-12-30")  # the table takes over: not due yet
    assert dash(client)["followups"]["items"] == []
    assert dash(client)["followups"]["overdue"] == 0


def test_a_cancelled_followup_does_not_bring_the_old_sheet_date_back(client, world):
    item = add(client, app="a3", due_on="2026-12-30").json()
    client.post(f"/api/followups/{item['id']}:cancel")
    assert dash(client)["followups"]["items"] == []


def test_the_dashboard_counts_due_today_and_overdue_from_the_followups(client, world):
    add(client, app="a1", due_on="2026-12-17")
    add(client, app="a3", due_on="2026-12-12")
    f = dash(client)["followups"]
    assert (f["total"], f["due_today"], f["overdue"]) == (2, 1, 1)
    assert [i["company"] for i in f["items"]] == ["Initech", "Acme"]


def test_the_dashboard_lists_paused_replies_for_review_and_skips_them_as_reminders(client, world):
    add(client, contact_id="c1", due_on="2026-12-15")
    make_sent(client)
    inbound(client)
    d = dash(client)
    assert [i["company"] for i in d["reply_received"]["items"]] == ["Acme"]
    assert d["reply_received"]["items"][0]["reply_received"] is True
    assert "Acme" not in [i["company"] for i in d["followups"]["items"]]


def test_the_applications_carry_the_deciding_date_and_leave_the_sheet_date_alone(client, world):
    add(client, app="a3", due_on="2026-12-30")
    items = {i["id"]: i for i in client.get("/api/applications").json()["items"]}
    assert items["a3"]["followup_due_on"] == "2026-12-30"
    assert items["a3"]["next_followup_on"] == "2026-12-10"  # column M, untouched
    assert items["a1"]["followup_due_on"] is None and items["a1"]["reply_received"] is False
    detail = client.get("/api/applications/a3").json()
    assert detail["followup_due_on"] == "2026-12-30" and detail["next_followup_on"] == "2026-12-10"
    assert [f["due_on"] for f in detail["followups"]] == ["2026-12-30"]


def test_the_list_can_be_sorted_by_the_deciding_date(client, world):
    add(client, app="a1", due_on="2026-12-30")
    add(client, app="a3", due_on="2026-12-20")
    ids = [i["id"] for i in client.get("/api/applications?sort=followup_due_on").json()["items"]]
    assert ids[:2] == ["a3", "a1"]
    ids = [i["id"] for i in client.get("/api/applications?sort=-followup_due_on").json()["items"]]
    assert ids[:2] == ["a1", "a3"]


# -- unlinking and the timeline ----------------------------------------------------------------


def test_unlinking_a_contact_ends_their_open_followups_and_keeps_history(
        client, world, session_factory):
    open_one = add(client, contact_id="c1").json()
    finished = add(client, app="a1").json()
    done(client, finished["id"], schedule_next=False)
    r = client.delete("/api/applications/a1/contacts/c1")
    assert r.status_code == 200
    states = {f.id: (f.state, f.application_contact_id) for f in rows(session_factory)}
    assert states[open_one["id"]] == ("cancelled", None)
    assert states[finished["id"]][0] == "done"


def test_the_timeline_records_dates_and_ids_but_never_message_text(
        client, world, session_factory):
    secret = "call me on +15550100123 about the 12 lakh offer"
    item = add(client, contact_id="c1").json()
    client.patch(f"/api/followups/{item['id']}", json={"due_on": "2026-12-19"})
    done(client, item["id"], original_text=secret)
    with session_factory() as s:
        kinds = [a.type for a in s.scalars(select(Activity).order_by(Activity.occurred_at,
                                                                      Activity.id))]
        payloads = " ".join(str(a.payload) for a in s.scalars(select(Activity)))
    assert {"followup_scheduled", "followup_rescheduled", "followup_completed"} <= set(kinds)
    assert secret not in payloads and "15550100123" not in payloads


# -- clearing overdue ----------------------------------------------------------------------------


def _overdue_world(session_factory, owner):
    """a1: one overdue and one future; a2 (Rejected): an overdue one; a3: only a Sheet date."""
    with session_factory() as s, s.begin():
        s.add_all([
            Followup(id="f-late", owner_id=owner, application_id="a1", due_on=date(2026, 12, 10),
                     state="scheduled"),
            Followup(id="f-soon", owner_id=owner, application_id="a1", due_on=date(2026, 12, 24),
                     state="scheduled"),
            Followup(id="f-closed", owner_id=owner, application_id="a2", due_on=date(2026, 12, 1),
                     state="scheduled"),
        ])


def test_clearing_overdue_cancels_late_follow_ups_and_keeps_everything_else(
        client, world, session_factory, owner):
    _overdue_world(session_factory, owner)
    assert client.get("/api/dashboard").json()["followups"]["overdue"] == 2  # a1 and a3
    r = client.post("/api/followups:cancel-overdue")
    assert r.status_code == 200
    assert r.json() == {"cleared": 2, "followups": 1, "sheet_dates": 1}
    with session_factory() as s:
        state = {f.id: f.state for f in s.scalars(select(Followup)).all()}
        assert state["f-late"] == "cancelled" and state["f-soon"] == "scheduled"
        assert state["f-closed"] == "scheduled"  # a finished application is not touched
        legacy = s.scalars(select(Followup).where(Followup.application_id == "a3")).one()
        assert legacy.state == "cancelled" and legacy.due_on == date(2026, 12, 10)
        assert s.get(Application, "a3").next_followup_on == date(2026, 12, 10)  # column M untouched
        logged = s.scalars(select(Activity).where(Activity.type == "followup_cancelled")).all()
        assert {a.application_id for a in logged} == {"a1", "a3"}
        assert all(a.payload["reason"] == "overdue_cleared" for a in logged)
    dash = client.get("/api/dashboard").json()["followups"]
    assert dash["overdue"] == 0
    assert [i["id"] for i in dash["items"]] == []  # a1's next one is in the future


def test_clearing_overdue_twice_changes_nothing_the_second_time(
        client, world, session_factory, owner):
    _overdue_world(session_factory, owner)
    client.post("/api/followups:cancel-overdue")
    again = client.post("/api/followups:cancel-overdue")
    assert again.json() == {"cleared": 0, "followups": 0, "sheet_dates": 0}
    with session_factory() as s:
        cancelled = select(Activity).where(Activity.type == "followup_cancelled")
        assert len(s.scalars(cancelled).all()) == 2


def test_clearing_overdue_leaves_due_today_and_paused_follow_ups(
        client, world, session_factory, owner):
    with session_factory() as s, s.begin():
        s.add_all([
            Followup(id="f-today", owner_id=owner, application_id="a1", due_on=TODAY,
                     state="scheduled"),
            Followup(id="f-paused", owner_id=owner, application_id="a3", due_on=date(2026, 12, 1),
                     state="paused_reply_received"),
        ])
    assert client.post("/api/followups:cancel-overdue").json()["cleared"] == 0
    with session_factory() as s:
        assert {f.id: f.state for f in s.scalars(select(Followup)).all()} == {
            "f-today": "scheduled", "f-paused": "paused_reply_received"}


def test_clearing_overdue_needs_the_session_token(client, world):
    assert client.post("/api/followups:cancel-overdue", headers={"X-PrepPilot-Token": "wrong"}
                       ).status_code == 401
