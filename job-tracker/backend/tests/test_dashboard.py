from datetime import UTC, date, datetime, timedelta

import pytest

from app import dashboard
from app.models import Activity, Actor, Application, User

# 10:00 in India on 17 Dec 2026.
NOW = datetime(2026, 12, 17, 4, 30, tzinfo=UTC)
TODAY = date(2026, 12, 17)


@pytest.fixture(autouse=True)
def fixed_clock(monkeypatch):
    monkeypatch.setattr(dashboard, "_now", lambda: NOW)


@pytest.fixture
def owner(session_factory) -> str:
    with session_factory() as s, s.begin():
        user = User()
        s.add(user)
        s.flush()
        return user.id


@pytest.fixture
def add(session_factory, owner):
    def build(app_id: str, company: str = "Co", **fields) -> str:
        with session_factory() as s, s.begin():
            s.add(Application(id=app_id, owner_id=owner, company=company, **fields))
        return app_id

    return build


def get(client):
    r = client.get("/api/dashboard")
    assert r.status_code == 200
    return r.json()


def ids(section) -> list[str]:
    return [i["id"] for i in section["items"]]


def test_it_needs_the_session_token(client):
    assert client.get("/api/dashboard", headers={"X-PrepPilot-Token": "wrong"}).status_code == 401


def test_an_empty_database_gives_zeros_and_empty_lists(client):
    d = get(client)
    assert d["today"] == "2026-12-17"
    assert d["total"] == 0 and d["added_this_week"] == 0 and d["other_status"] == 0
    assert [s["count"] for s in d["by_status"]] == [0] * 14
    assert d["followups"] == {"total": 0, "items": [], "due_today": 0, "overdue": 0}
    assert d["upcoming"] == {"total": 0, "items": []}
    assert d["needs_review"] == {"total": 0, "items": []}
    assert d["recent_activity"] == []


def test_today_is_the_india_date_not_the_utc_date(client, monkeypatch):
    monkeypatch.setattr(dashboard, "_now", lambda: datetime(2026, 12, 17, 20, 0, tzinfo=UTC))
    assert get(client)["today"] == "2026-12-18"  # 01:30 the next morning in India


def test_counts_by_status_follow_the_pipeline_order_with_zeros(client, add):
    add("a1", status="Applied")
    add("a2", status="Applied")
    add("a3", status="Offer")
    add("a4", status=None)
    add("a5", status="Not a real status")
    d = get(client)
    names = [s["status"] for s in d["by_status"]]
    assert names[:3] == ["Wishlist", "Applied", "Referral Requested"] and names[-1] == "Ghosted"
    assert len(names) == 14
    by = {s["status"]: s["count"] for s in d["by_status"]}
    assert by["Applied"] == 2 and by["Offer"] == 1 and by["Wishlist"] == 0
    assert d["total"] == 5 and d["other_status"] == 2


def test_added_this_week_counts_the_last_seven_days_including_today(client, add):
    add("today", applied_on=TODAY)
    add("edge", applied_on=TODAY - timedelta(days=6))
    add("old", applied_on=TODAY - timedelta(days=7))
    add("future", applied_on=TODAY + timedelta(days=1))
    add("undated")
    assert get(client)["added_this_week"] == 2


def test_followups_include_today_and_overdue_but_not_future_or_finished(client, add):
    add("overdue", "B", status="Applied", next_followup_on=TODAY - timedelta(days=3))
    add("today", "A", status="Assessment", next_followup_on=TODAY)
    add("nostatus", "C", status=None, next_followup_on=TODAY - timedelta(days=1))
    add("future", status="Applied", next_followup_on=TODAY + timedelta(days=1))
    add("none", status="Applied")
    for closed in ("Accepted", "Rejected", "Withdrawn", "Ghosted"):
        add(closed, status=closed, next_followup_on=TODAY - timedelta(days=9))
    f = get(client)["followups"]
    assert f["due_today"] == 1 and f["overdue"] == 2 and f["total"] == 3
    assert ids(f) == ["overdue", "nostatus", "today"]  # oldest date first


def test_upcoming_lists_interview_and_assessment_stages_soonest_first_undated_last(client, add):
    add("hr", "H", status="HR Interview", next_followup_on=TODAY + timedelta(days=5))
    add("tech", "T", status="Technical Interview", next_followup_on=TODAY + timedelta(days=1))
    add("undated", "U", status="Assessment")
    add("sched", "S", status="Interview Scheduled", next_followup_on=TODAY + timedelta(days=3))
    add("applied", status="Applied", next_followup_on=TODAY)
    add("offer", status="Offer")
    u = get(client)["upcoming"]
    assert u["total"] == 4 and ids(u) == ["tech", "sched", "hr", "undated"]


def test_needs_review_lists_flagged_applications_with_their_reason(client, add):
    add("flag", "F", needs_review=True, review_reason="Missing job title")
    add("ok", "O")
    r = get(client)["needs_review"]
    assert r["total"] == 1 and ids(r) == ["flag"]
    assert r["items"][0]["review_reason"] == "Missing job title"


def test_lists_are_cut_to_twenty_but_the_total_stays_whole(client, add):
    for n in range(25):
        add(f"r{n:02}", f"C{n:02}", needs_review=True)
    r = get(client)["needs_review"]
    assert r["total"] == 25 and len(r["items"]) == 20


def test_recent_activity_is_the_last_twenty_newest_first_with_the_company(
    client, add, session_factory, owner
):
    add("a1", "Acme", role="Engineer")
    with session_factory() as s, s.begin():
        for n in range(22):
            s.add(Activity(
                id=f"x{n:02}", owner_id=owner, application_id="a1", type="status_changed",
                actor=Actor.ME, occurred_at=NOW - timedelta(hours=22 - n),
                payload={"from": "Applied", "to": "Offer"},
            ))
        s.add(Activity(id="loose", owner_id=owner, application_id=None, type="contact_added",
                       actor=Actor.ME, occurred_at=NOW + timedelta(minutes=1), payload={}))
    items = get(client)["recent_activity"]
    assert len(items) == 20 and items[0]["id"] == "loose" and items[1]["id"] == "x21"
    assert items[0]["company"] is None and items[0]["payload"] is None
    assert items[1]["company"] == "Acme" and items[1]["role"] == "Engineer"
    assert items[1]["payload"] == {"from": "Applied", "to": "Offer"}
