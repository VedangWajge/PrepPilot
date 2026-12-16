from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models import Activity, Application, IntakeSuggestion, User
from app.sheet_parse import parse_sheet
from app.sync import apply_rows
from tests.sheet_helpers import row, sheet

NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
D = date(2026, 12, 1)


@pytest.fixture
def owner(session_factory) -> str:
    with session_factory() as s, s.begin():
        user = User()
        s.add(user)
        s.flush()
        return user.id


@pytest.fixture
def add(session_factory, owner):
    def build(app_id: str, company: str = "Acme", **fields) -> str:
        fields.setdefault("status", "Applied")
        with session_factory() as s, s.begin():
            s.add(Application(id=app_id, owner_id=owner, company=company, **fields))
        return app_id

    return build


@pytest.fixture
def suggest(session_factory, owner):
    def build(app_id: str, field: str, app_value, sheet_value, state="pending") -> str:
        with session_factory() as s, s.begin():
            item = IntakeSuggestion(owner_id=owner, application_id=app_id, sheet_app_id=app_id,
                                    field=field, app_value=app_value, sheet_value=sheet_value,
                                    state=state)
            s.add(item)
            s.flush()
            return item.id

    return build


def db_app(session_factory, app_id: str) -> Application:
    with session_factory() as s:
        found = s.get(Application, app_id)
        s.expunge(found)
        return found


def activity(session_factory, app_id: str | None = None) -> list[Activity]:
    with session_factory() as s:
        q = select(Activity).order_by(Activity.occurred_at, Activity.type)
        if app_id:
            q = q.where(Activity.application_id == app_id)
        found = list(s.scalars(q))
        s.expunge_all()
        return found


def kinds(session_factory, app_id: str | None = None) -> list[str]:
    return [a.type for a in activity(session_factory, app_id)]


# -- Quick Add ---------------------------------------------------------------------------------


def test_quick_add_needs_only_company_and_job_title(client, session_factory):
    r = client.post("/api/applications", json={"company": "  Acme  ", "role": "SDE"})
    assert r.status_code == 201
    body = r.json()
    assert (body["company"], body["role"], body["status"], body["needs_review"]) == (
        "Acme", "SDE", "Applied", False)
    a = db_app(session_factory, body["id"])
    assert a.sheet_synced_at is None and a.sheet_row_hint is None
    [entry] = activity(session_factory, body["id"])
    assert (entry.type, entry.actor, entry.payload) == ("created", "me", {"source": "quick_add"})


def test_quick_add_takes_a_status_and_the_optional_fields(client):
    r = client.post("/api/applications", json={
        "company": "Acme", "role": "SDE", "status": "Wishlist", "applied_on": "2026-12-01",
        "job_link": "https://jobs.example/1", "salary": "12 LPA", "notes_long": "my notes"})
    assert r.status_code == 201
    body = r.json()
    assert (body["status"], body["applied_on"], body["salary"], body["notes_long"]) == (
        "Wishlist", "2026-12-01", "12 LPA", "my notes")


@pytest.mark.parametrize("body", [
    {"role": "SDE"},
    {"company": "Acme"},
    {"company": "  ", "role": "SDE"},
    {"company": "Acme", "role": "  "},
    {"company": "Acme", "role": "SDE", "status": "Maybe"},
    {"company": "Acme", "role": "SDE", "applied_on": "not a date"},
    {"company": "Acme", "role": "SDE", "unknown_field": 1},
    {"company": "A" * 301, "role": "SDE"},
])
def test_quick_add_rejects_bad_input(client, session_factory, body):
    r = client.post("/api/applications", json=body)
    assert r.status_code == 422
    assert r.headers["content-type"].startswith("application/problem+json")
    assert db_app_count(session_factory) == 0


def db_app_count(session_factory) -> int:
    with session_factory() as s:
        return len(s.scalars(select(Application)).all())


def test_quick_add_refuses_a_job_link_that_is_already_there(client, add, session_factory):
    add("a1", "Globex", role="Backend", job_link="https://jobs.example/42?ref=x")
    r = client.post("/api/applications", json={
        "company": "Acme", "role": "SDE", "job_link": "http://www.jobs.example/42/"})
    assert r.status_code == 409
    assert r.json()["existing_application_id"] == "a1"
    assert "Globex, Backend" in r.json()["detail"]
    assert db_app_count(session_factory) == 1


def test_quick_add_flags_a_possible_duplicate_and_keeps_both(client, add, session_factory):
    add("a1", "Acme Corp", role="Backend Engineer", applied_on=D)
    r = client.post("/api/applications", json={
        "company": "Acme Corp Pvt Ltd", "role": "backend engineer", "applied_on": "2026-12-03"})
    assert r.status_code == 201
    body = r.json()
    assert (body["needs_review"], body["review_reason"]) == (
        True, "Possible duplicate of Acme Corp, Backend Engineer")
    assert db_app_count(session_factory) == 2
    assert not db_app(session_factory, "a1").needs_review  # the existing one is left alone
    assert kinds(session_factory, body["id"]) == ["created", "possible_duplicate",
                                                  "review_flagged"]


def test_quick_add_does_not_flag_a_different_job(client, add):
    add("a1", "Acme", role="Backend Engineer", applied_on=D)
    r = client.post("/api/applications", json={
        "company": "Acme", "role": "Data Engineer", "applied_on": "2026-12-01"})
    assert r.status_code == 201 and r.json()["needs_review"] is False


# -- edit --------------------------------------------------------------------------------------


def patch(client, app_id, **changes):
    return client.patch(f"/api/applications/{app_id}", json={"changes": changes})


def test_an_edit_saves_the_fields_and_records_old_and_new(client, add, session_factory):
    add("a1", "Acme", role="SDE", location="Pune", applied_on=D)
    r = patch(client, "a1",
              location={"expected": "Pune", "value": "Mumbai"},
              applied_on={"expected": "2026-12-01", "value": "2026-12-05"},
              notes_long={"expected": None, "value": "called them"})
    assert r.status_code == 200
    assert (r.json()["location"], r.json()["applied_on"], r.json()["notes_long"]) == (
        "Mumbai", "2026-12-05", "called them")
    [entry] = [a for a in activity(session_factory, "a1") if a.type == "edited"]
    assert entry.actor == "me"
    assert entry.payload == {"changes": {
        "location": {"from": "Pune", "to": "Mumbai"},
        "applied_on": {"from": "2026-12-01", "to": "2026-12-05"},
        "notes_long": {"from": None, "to": "called them"}}}


def test_an_empty_value_clears_an_optional_field(client, add):
    add("a1", "Acme", location="Pune")
    r = patch(client, "a1", location={"expected": "Pune", "value": "  "})
    assert r.status_code == 200 and r.json()["location"] is None


def test_a_stale_edit_is_a_conflict_that_changes_nothing(client, add, session_factory):
    add("a1", "Acme", location="Pune", salary="10 LPA")
    r = patch(client, "a1",
              salary={"expected": "10 LPA", "value": "12 LPA"},
              location={"expected": "Delhi", "value": "Mumbai"})
    assert r.status_code == 409
    assert r.json()["conflicts"] == [{"field": "location", "expected": "Delhi",
                                      "current": "Pune"}]
    a = db_app(session_factory, "a1")
    assert (a.location, a.salary) == ("Pune", "10 LPA")  # all or nothing
    assert "edited" not in kinds(session_factory)


def test_an_edit_that_changes_nothing_writes_no_activity(client, add, session_factory):
    add("a1", "Acme", location="Pune")
    r = patch(client, "a1", location={"expected": "Pune", "value": "Pune"})
    assert r.status_code == 200
    assert kinds(session_factory) == []


@pytest.mark.parametrize("field,value", [
    ("company", ""),
    ("company", "A" * 301),
    ("location", 5),
    ("applied_on", "2026-13-45"),
    ("applied_on", 5),
    ("status", "Rejected"),  # has its own call
    ("legacy_contact", "x"),  # the old read-only Sheet column
    ("needs_review", False),
    ("id", "other"),
])
def test_an_edit_with_a_bad_field_or_value_is_rejected(client, add, field, value):
    add("a1", "Acme")
    r = patch(client, "a1", **{field: {"expected": None, "value": value}})
    assert r.status_code == 422


def test_an_edit_needs_at_least_one_change(client, add):
    add("a1")
    assert client.patch("/api/applications/a1", json={"changes": {}}).status_code == 422


def test_editing_an_unknown_application_is_a_404(client):
    assert patch(client, "nope", role={"expected": None, "value": "x"}).status_code == 404


def test_editing_the_link_does_not_check_for_duplicates(client, add):
    add("a1", "Acme", job_link="https://jobs.example/1")
    add("a2", "Globex")
    r = patch(client, "a2", job_link={"expected": None, "value": "https://jobs.example/1"})
    assert r.status_code == 200 and r.json()["needs_review"] is False


# -- status ------------------------------------------------------------------------------------


def set_status(client, app_id, expected, value, **extra):
    return client.post(f"/api/applications/{app_id}/status",
                       json={"expected": expected, "value": value, **extra})


@pytest.mark.parametrize("start,end", [
    ("Applied", "Assessment"),
    ("Rejected", "Applied"),  # any status to any other
    ("Offer", "Interview Scheduled"),
    ("Technical Interview", "On Hold"),
])
def test_any_status_can_move_to_any_other(client, add, session_factory, start, end):
    add("a1", status=start)
    r = set_status(client, "a1", start, end)
    assert r.status_code == 200 and r.json()["status"] == end
    a = db_app(session_factory, "a1")
    assert a.status_manual_at is not None
    [entry] = activity(session_factory, "a1")
    assert (entry.type, entry.actor, entry.payload) == (
        "status_changed", "me", {"from": start, "to": end, "source": "app"})


@pytest.mark.parametrize("end", ["Accepted", "Rejected", "Withdrawn"])
def test_the_final_statuses_need_confirmation(client, add, session_factory, end):
    add("a1", status="Applied")
    r = set_status(client, "a1", "Applied", end)
    assert r.status_code == 409
    assert (r.json()["confirmation_required"], r.json()["confirm_status"]) == (True, end)
    assert db_app(session_factory, "a1").status == "Applied"
    assert activity(session_factory) == []
    r = set_status(client, "a1", "Applied", end, confirm=True)
    assert r.status_code == 200 and r.json()["status"] == end


def test_confirmation_is_not_needed_for_other_statuses(client, add):
    add("a1", status="Applied")
    assert set_status(client, "a1", "Applied", "Technical Interview").status_code == 200


def test_an_unknown_status_is_rejected(client, add):
    add("a1")
    assert set_status(client, "a1", "Applied", "Maybe later").status_code == 422
    assert set_status(client, "a1", "Applied", "applied").status_code == 422


def test_a_stale_status_change_is_a_conflict(client, add, session_factory):
    add("a1", status="Assessment")
    r = set_status(client, "a1", "Applied", "Shortlisted")
    assert r.status_code == 409
    assert r.json()["conflicts"] == [{"field": "status", "expected": "Applied",
                                      "current": "Assessment"}]
    assert db_app(session_factory, "a1").status == "Assessment"


def test_setting_the_same_status_changes_nothing(client, add, session_factory):
    add("a1", status="Applied")
    assert set_status(client, "a1", "Applied", "Applied").status_code == 200
    assert activity(session_factory) == []
    assert db_app(session_factory, "a1").status_manual_at is None


def test_the_status_of_an_unknown_application_is_a_404(client):
    assert set_status(client, "nope", None, "Applied").status_code == 404


# -- clear review ------------------------------------------------------------------------------


def test_clearing_review_keeps_the_status(client, add, session_factory):
    add("a1", status="Offer", needs_review=True, review_reason="Offer to verify",
        review_set_at=NOW)
    r = client.post("/api/applications/a1/review:clear")
    assert r.status_code == 200
    assert (r.json()["needs_review"], r.json()["review_reason"], r.json()["status"]) == (
        False, None, "Offer")
    a = db_app(session_factory, "a1")
    assert a.review_set_at is None
    [entry] = activity(session_factory, "a1")
    assert (entry.type, entry.actor, entry.payload) == (
        "review_cleared", "me", {"reason": "Offer to verify"})


def test_clearing_review_twice_writes_one_entry(client, add, session_factory):
    add("a1", needs_review=True, review_reason="x")
    client.post("/api/applications/a1/review:clear")
    assert client.post("/api/applications/a1/review:clear").status_code == 200
    assert kinds(session_factory) == ["review_cleared"]


def test_clearing_review_on_an_unknown_application_is_a_404(client):
    assert client.post("/api/applications/nope/review:clear").status_code == 404


# -- suggestions -------------------------------------------------------------------------------


def accept(client, app_id, suggestion_id, **body):
    return client.post(f"/api/applications/{app_id}/suggestions/{suggestion_id}/accept",
                       json=body or None)


def dismiss(client, app_id, suggestion_id):
    return client.post(f"/api/applications/{app_id}/suggestions/{suggestion_id}/dismiss")


def test_accepting_a_suggestion_applies_the_sheet_value(client, add, suggest, session_factory):
    add("a1", location="Mumbai")
    sid = suggest("a1", "location", "Mumbai", "Bengaluru")
    r = accept(client, "a1", sid)
    assert r.status_code == 200
    assert r.json()["location"] == "Bengaluru"
    assert r.json()["pending_suggestions"] == 0 and r.json()["suggestions"] == []
    with session_factory() as s:
        done = s.get(IntakeSuggestion, sid)
        assert (done.state, done.resolved_at is not None) == ("accepted", True)
    [entry] = activity(session_factory, "a1")
    assert (entry.type, entry.actor, entry.payload) == (
        "suggestion_accepted", "me", {"field": "location", "from": "Mumbai", "to": "Bengaluru"})


def test_accepting_a_date_suggestion_stores_a_date(client, add, suggest):
    add("a1", next_followup_on=D)
    sid = suggest("a1", "next_followup_on", "2026-12-01", "2026-12-09")
    assert accept(client, "a1", sid).json()["next_followup_on"] == "2026-12-09"


def test_accepting_a_status_suggestion_follows_the_status_rules(client, add, suggest,
                                                               session_factory):
    add("a1", status="Technical Interview")  # locked: the sync could only suggest
    sid = suggest("a1", "status", "Technical Interview", "Assessment")
    r = accept(client, "a1", sid)
    assert r.status_code == 200 and r.json()["status"] == "Assessment"
    assert db_app(session_factory, "a1").status_manual_at is not None
    assert kinds(session_factory, "a1") == ["status_changed", "suggestion_accepted"]


def test_accepting_a_final_status_needs_confirmation_and_stays_pending(client, add, suggest,
                                                                       session_factory):
    add("a1", status="Offer")
    sid = suggest("a1", "status", "Offer", "Rejected")
    r = accept(client, "a1", sid)
    assert r.status_code == 409 and r.json()["confirmation_required"] is True
    assert db_app(session_factory, "a1").status == "Offer"
    with session_factory() as s:
        assert s.get(IntakeSuggestion, sid).state == "pending"
    assert accept(client, "a1", sid, confirm=True).json()["status"] == "Rejected"


def test_a_status_that_is_not_one_of_the_14_cannot_be_accepted(client, add, suggest,
                                                               session_factory):
    add("a1", status="Applied")
    sid = suggest("a1", "status", "Applied", "Maybe later")
    assert accept(client, "a1", sid, confirm=True).status_code == 422
    assert db_app(session_factory, "a1").status == "Applied"
    assert dismiss(client, "a1", sid).status_code == 200  # but it can be dismissed


def test_a_sheet_value_the_app_cannot_hold_is_rejected_and_stays_pending(client, add, suggest,
                                                                         session_factory):
    add("a1", company="Acme")
    sid = suggest("a1", "company", "Acme", None)  # the Sheet cleared the company
    assert accept(client, "a1", sid).status_code == 422
    with session_factory() as s:
        assert s.get(IntakeSuggestion, sid).state == "pending"
        assert s.get(Application, "a1").company == "Acme"


def test_dismissing_keeps_the_app_value(client, add, suggest, session_factory):
    add("a1", location="Mumbai")
    sid = suggest("a1", "location", "Mumbai", "Bengaluru")
    r = dismiss(client, "a1", sid)
    assert r.status_code == 200
    assert (r.json()["location"], r.json()["pending_suggestions"]) == ("Mumbai", 0)
    with session_factory() as s:
        assert s.get(IntakeSuggestion, sid).state == "dismissed"
    [entry] = activity(session_factory, "a1")
    assert (entry.type, entry.payload["field"]) == ("suggestion_dismissed", "location")


@pytest.mark.parametrize("act", [accept, dismiss])
def test_a_resolved_suggestion_cannot_be_resolved_again(client, add, suggest, act):
    add("a1", location="Mumbai")
    sid = suggest("a1", "location", "Mumbai", "Bengaluru", state="dismissed")
    assert act(client, "a1", sid).status_code == 409


@pytest.mark.parametrize("act", [accept, dismiss])
def test_a_suggestion_of_another_application_is_a_404(client, add, suggest, act):
    add("a1")
    add("a2")
    sid = suggest("a2", "location", None, "Pune")
    assert act(client, "a1", sid).status_code == 404
    assert act(client, "a1", "nope").status_code == 404
    assert act(client, "nope", sid).status_code == 404


def test_a_dismissed_suggestion_returns_only_when_the_sheet_changes_again(
        client, session_factory, make_sync, reader):
    """The whole path: sync, dismiss, sync again, then the Sheet changes."""
    from tests.test_sync import ready  # noqa: PLC0415

    ready(session_factory)
    reader.values = sheet(row(1, location="Pune"))
    make_sync().run()
    assert patch(client, "app-1",
                 location={"expected": "Pune", "value": "Mumbai"}).status_code == 200
    reader.values = sheet(row(1, location="Bengaluru"))
    make_sync().run()
    [pending] = client.get("/api/applications/app-1").json()["suggestions"]
    assert dismiss(client, "app-1", pending["id"]).status_code == 200
    make_sync().run()  # the Sheet is unchanged: nothing comes back
    assert client.get("/api/applications/app-1").json()["suggestions"] == []
    reader.values = sheet(row(1, location="Remote"))
    make_sync().run()
    [again] = client.get("/api/applications/app-1").json()["suggestions"]
    assert (again["app_value"], again["sheet_value"]) == ("Mumbai", "Remote")


def test_an_edit_after_the_sheet_changed_still_syncs_cleanly(session_factory, client):
    """The write API and the intake agree on what the baseline is."""
    with session_factory() as s:
        apply_rows(s, parse_sheet(sheet(row(1, location="Pune"))), NOW)
        s.commit()
    assert patch(client, "app-1", location={"expected": "Pune", "value": "Mumbai"}
                 ).status_code == 200
    with session_factory() as s:
        counts, _ = apply_rows(s, parse_sheet(sheet(row(1, location="Pune"))),
                               NOW + timedelta(hours=1))
        s.commit()
        assert (counts.updated, counts.suggested) == (0, 0)
        assert s.get(Application, "app-1").location == "Mumbai"


# -- protection --------------------------------------------------------------------------------


@pytest.mark.parametrize("method,path,body", [
    ("post", "/api/applications", {"company": "A", "role": "B"}),
    ("patch", "/api/applications/a1", {"changes": {"role": {"expected": None, "value": "x"}}}),
    ("post", "/api/applications/a1/status", {"expected": None, "value": "Applied"}),
    ("post", "/api/applications/a1/review:clear", None),
])
def test_writes_need_the_session_token(client, add, session_factory, method, path, body):
    add("a1")
    r = getattr(client, method)(path, json=body, headers={"X-PrepPilot-Token": "wrong"})
    assert r.status_code in (401, 403)
    assert kinds(session_factory) == []
