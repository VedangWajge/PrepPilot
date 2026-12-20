from datetime import UTC, date, datetime

import pytest

from app.models import (
    Activity,
    Actor,
    Application,
    ApplicationContact,
    Communication,
    Contact,
    IntakeSuggestion,
    User,
)

NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)


@pytest.fixture
def owner(session_factory) -> str:
    with session_factory() as s, s.begin():
        user = User()
        s.add(user)
        s.flush()
        return user.id


@pytest.fixture
def add(session_factory, owner):
    """Adds one application row. Returns its id."""

    def build(app_id: str, company: str, **fields) -> str:
        with session_factory() as s, s.begin():
            s.add(Application(id=app_id, owner_id=owner, company=company, **fields))
        return app_id

    return build


def names(response) -> list[str]:
    return [item["company"] for item in response.json()["items"]]


def test_an_empty_database_gives_an_empty_list(client):
    assert client.get("/api/applications").json() == {"total": 0, "items": []}


def test_the_list_needs_the_session_token(client):
    r = client.get("/api/applications", headers={"X-PrepPilot-Token": "wrong"})
    assert r.status_code == 401


def test_the_list_has_the_table_fields(client, add):
    add("a1", "Acme", role="Engineer", location="Pune", work_mode="Hybrid", status="Applied",
        applied_on=date(2026, 11, 2), next_followup_on=date(2026, 11, 9), needs_review=True,
        review_reason="Missing title", sheet_notes="private note", job_description="long text")
    item = client.get("/api/applications").json()["items"][0]
    assert item["id"] == "a1" and item["company"] == "Acme" and item["role"] == "Engineer"
    assert item["applied_on"] == "2026-11-02" and item["next_followup_on"] == "2026-11-09"
    assert item["needs_review"] is True and item["review_reason"] == "Missing title"
    # The long text belongs to the detail view only.
    assert "sheet_notes" not in item and "job_description" not in item


def test_filter_by_one_or_more_statuses(client, add):
    add("a", "A", status="Applied")
    add("b", "B", status="Interview")
    add("c", "C", status="Rejected")
    assert names(client.get("/api/applications", params={"status": "Applied"})) == ["A"]
    both = client.get("/api/applications", params={"status": ["Applied", "Interview"],
                                                   "sort": "company"})
    assert names(both) == ["A", "B"] and both.json()["total"] == 2


def test_exclude_status_hides_those_but_keeps_applications_with_no_status(client, add):
    add("a", "A", status="Applied")
    add("b", "B", status="Ghosted")
    add("c", "C", status=None)
    add("d", "D", status="Rejected")
    r = client.get("/api/applications", params={"exclude_status": "Ghosted", "sort": "company"})
    assert names(r) == ["A", "C", "D"] and r.json()["total"] == 3
    both = client.get(
        "/api/applications", params={"exclude_status": ["Ghosted", "Rejected"], "sort": "company"}
    )
    assert names(both) == ["A", "C"]


def test_exclude_status_combines_with_the_other_filters(client, add):
    add("a", "A", status="Applied", needs_review=True)
    add("b", "B", status="Ghosted", needs_review=True)
    add("c", "C", status="Applied", needs_review=False)
    r = client.get(
        "/api/applications", params={"exclude_status": "Ghosted", "needs_review": "true"}
    )
    assert names(r) == ["A"]
    # Asking for a status you also exclude gives nothing, not an error.
    r = client.get("/api/applications", params={"status": "Ghosted", "exclude_status": "Ghosted"})
    assert names(r) == [] and r.json()["total"] == 0


def test_filter_needs_review_only(client, add):
    add("a", "A", needs_review=True)
    add("b", "B", needs_review=False)
    assert names(client.get("/api/applications", params={"needs_review": "true"})) == ["A"]
    assert names(client.get("/api/applications", params={"needs_review": "false"})) == ["B"]


def test_search_matches_company_role_and_location_ignoring_case(client, add):
    add("a", "Globex", role="Backend Engineer", location="Pune")
    add("b", "Initech", role="Frontend Developer", location="Remote")
    assert names(client.get("/api/applications", params={"q": "GLOB"})) == ["Globex"]
    assert names(client.get("/api/applications", params={"q": "front"})) == ["Initech"]
    assert names(client.get("/api/applications", params={"q": "pune"})) == ["Globex"]


@pytest.mark.parametrize("text", ["%", "_", "\\", "100%", "a_b"])
def test_search_wildcards_match_literally(client, add, text):
    add("a", "Acme", role="Engineer")
    add("b", "Real%Co", role="Dev_Ops")
    add("c", "Back\\Slash")
    got = names(client.get("/api/applications", params={"q": text}))
    # "%" and "_" must not match everything; each matches only the rows that contain it.
    expected = {"%": ["Real%Co"], "_": ["Real%Co"], "\\": ["Back\\Slash"],
                "100%": [], "a_b": []}[text]
    assert got == expected


def test_sort_puts_empty_values_last_in_both_directions(client, add):
    add("a", "A", applied_on=date(2026, 10, 1))
    add("b", "B", applied_on=None)
    add("c", "C", applied_on=date(2026, 11, 1))
    asc = names(client.get("/api/applications", params={"sort": "applied_on"}))
    desc = names(client.get("/api/applications", params={"sort": "-applied_on"}))
    assert asc == ["A", "C", "B"]
    assert desc == ["C", "A", "B"]


def test_equal_values_keep_a_stable_order(client, add):
    for i in "dcba":
        add(i, f"Co-{i}", status="Applied")
    def ids() -> list[str]:
        r = client.get("/api/applications", params={"sort": "status"})
        return [i["id"] for i in r.json()["items"]]

    # They were added d, c, b, a; ties are broken by id, so the order never depends on that.
    assert ids() == ids() == ["a", "b", "c", "d"]


def test_an_unknown_sort_is_refused(client):
    r = client.get("/api/applications", params={"sort": "company; DROP TABLE application"})
    assert r.status_code == 422
    assert r.headers["content-type"].startswith("application/problem+json")


@pytest.mark.parametrize("params", [{"limit": 0}, {"limit": 1001}, {"offset": -1}])
def test_bad_paging_is_refused(client, params):
    assert client.get("/api/applications", params=params).status_code == 422


def test_paging_reports_the_total_of_all_matches(client, add):
    for i in range(5):
        add(f"id{i}", f"Co{i}")
    page = client.get("/api/applications", params={"sort": "company", "limit": 2, "offset": 2})
    assert page.json()["total"] == 5 and names(page) == ["Co2", "Co3"]


def test_rows_that_left_the_sheet_are_kept_and_marked(client, add):
    # C10 (spec 14.4): the app is the source of truth, so a removed Sheet row stays visible.
    add("a", "Here")
    add("b", "Gone", deleted_in_sheet_at=NOW)
    items = {i["id"]: i for i in client.get("/api/applications").json()["items"]}
    assert set(items) == {"a", "b"}
    assert items["a"]["removed_from_sheet_at"] is None
    assert items["b"]["removed_from_sheet_at"] is not None
    assert client.get("/api/applications/b").json()["removed_from_sheet_at"] is not None


def test_pending_suggestions_are_counted_and_listed(client, add, session_factory, owner):
    add("a", "Acme")
    add("b", "Globex")
    with session_factory() as s, s.begin():
        for field, state in (("status", "pending"), ("location", "pending"),
                             ("salary", "dismissed")):
            s.add(IntakeSuggestion(owner_id=owner, application_id="a", sheet_app_id="a",
                                   field=field, app_value="x", sheet_value="y", state=state))
    items = {i["id"]: i for i in client.get("/api/applications").json()["items"]}
    assert (items["a"]["pending_suggestions"], items["b"]["pending_suggestions"]) == (2, 0)
    detail = client.get("/api/applications/a").json()
    assert detail["pending_suggestions"] == 2
    assert sorted(x["field"] for x in detail["suggestions"]) == ["location", "status"]


def test_the_detail_of_an_unknown_application_is_a_404_problem(client):
    r = client.get("/api/applications/nope")
    assert r.status_code == 404
    assert r.headers["content-type"].startswith("application/problem+json")


def test_the_detail_has_everything_for_the_full_page(client, add, session_factory, owner):
    add("a1", "Acme", role="Engineer", sheet_notes="from P", notes_long="my notes",
        job_description="the JD", legacy_contact="Jo (recruiter)", sheet_synced_at=NOW)
    with session_factory() as s, s.begin():
        jo = Contact(owner_id=owner, name="Jo Recruiter", email="jo@example.com",
                     phone_e164="+15550100", contact_type="recruiter")
        s.add(jo)
        s.flush()
        s.add(ApplicationContact(owner_id=owner, application_id="a1", contact_id=jo.id,
                                 referral_status="requested"))
        s.add(Communication(owner_id=owner, application_id="a1", channel="email",
                            direction="inbound", occurred_at=NOW, original_text="Hello"))
        s.add(Communication(owner_id=owner, application_id="a1", channel="linkedin",
                            direction="outbound", occurred_at=NOW.replace(day=5),
                            original_text="Later"))
        s.add(Activity(owner_id=owner, application_id="a1", type="imported_from_sheet",
                       actor=Actor.SYNC, payload={"row": 7}, occurred_at=NOW))

    d = client.get("/api/applications/a1").json()
    assert d["company"] == "Acme" and d["sheet_notes"] == "from P"
    assert d["notes_long"] == "my notes" and d["job_description"] == "the JD"
    assert d["legacy_contact"] == "Jo (recruiter)"
    assert d["contacts"][0]["name"] == "Jo Recruiter"
    assert d["contacts"][0]["referral_status"] == "requested"
    # Newest first.
    assert [m["original_text"] for m in d["communications"]] == ["Later", "Hello"]
    assert d["activity"][0]["type"] == "imported_from_sheet"
    assert d["activity"][0]["payload"] == {"row": 7}


def test_the_phone_number_is_never_in_the_detail(client, add, session_factory, owner):
    add("a1", "Acme")
    with session_factory() as s, s.begin():
        c = Contact(owner_id=owner, name="Jo", phone_e164="+15550100")
        s.add(c)
        s.flush()
        s.add(ApplicationContact(owner_id=owner, application_id="a1", contact_id=c.id))
    assert "15550100" not in client.get("/api/applications/a1").text


def test_other_applications_data_does_not_leak_into_the_detail(client, add, session_factory, owner):
    add("a1", "One")
    add("a2", "Two")
    with session_factory() as s, s.begin():
        s.add(Communication(owner_id=owner, application_id="a2", channel="email",
                            occurred_at=NOW, original_text="for two"))
        s.add(Activity(owner_id=owner, application_id="a2", type="x", actor=Actor.ME,
                       occurred_at=NOW))
    d = client.get("/api/applications/a1").json()
    assert d["communications"] == [] and d["activity"] == []
