from datetime import UTC, datetime

import pytest
from sqlalchemy import select

from app.models import Activity, Application, ApplicationContact, Communication, Contact, User

NOW = datetime(2026, 12, 1, 9, 0, tzinfo=UTC)
PHONE = "+15550100123"  # made up


@pytest.fixture
def owner(session_factory) -> str:
    with session_factory() as s, s.begin():
        user = User()
        s.add(user)
        s.flush()
        return user.id


@pytest.fixture
def add_app(session_factory, owner):
    def build(app_id: str, company: str = "Acme", **fields) -> str:
        with session_factory() as s, s.begin():
            s.add(Application(id=app_id, owner_id=owner, company=company, status="Applied",
                              **fields))
        return app_id

    return build


def make(client, **fields):
    body = {"name": "Priya Sharma", **fields}
    return client.post("/api/contacts", json=body)


def activity(session_factory, **where) -> list[Activity]:
    with session_factory() as s:
        rows = s.scalars(select(Activity).order_by(Activity.occurred_at, Activity.id)).all()
        return [a for a in rows if all(getattr(a, k) == v for k, v in where.items())]


# -- create and read ---------------------------------------------------------------------------


def test_the_directory_needs_the_session_token(client):
    assert client.get("/api/contacts", headers={"X-PrepPilot-Token": "wrong"}).status_code == 401
    assert client.post("/api/contacts", json={"name": "A"},
                       headers={"X-PrepPilot-Token": "wrong"}).status_code == 401


def test_an_empty_directory_is_an_empty_list(client):
    assert client.get("/api/contacts").json() == {"total": 0, "items": []}


def test_a_contact_needs_only_a_name(client):
    r = client.post("/api/contacts", json={"name": "  Priya  "})
    assert r.status_code == 201
    body = r.json()
    assert body["name"] == "Priya" and body["email"] is None and body["applications"] == []
    assert client.post("/api/contacts", json={"name": "  "}).status_code == 422
    assert client.post("/api/contacts", json={}).status_code == 422


def test_all_the_profile_fields_are_saved(client):
    r = make(client, email="Priya@Example.com", phone_e164=PHONE,
             linkedin_url="https://www.linkedin.com/in/priya", company="Acme",
             designation="Recruiter", contact_type="recruiter", notes="Met at the fair")
    assert r.status_code == 201
    got = client.get(f"/api/contacts/{r.json()['id']}").json()
    assert got["email"] == "Priya@Example.com" and got["phone_e164"] == PHONE
    assert got["contact_type"] == "recruiter" and got["notes"] == "Met at the fair"
    assert got["company"] == "Acme" and got["designation"] == "Recruiter"


def test_unknown_fields_are_refused(client):
    assert make(client, nickname="P").status_code == 422


@pytest.mark.parametrize("raw", ["+1 (555) 010-0123", "+1.555.010.0123", " +15550100123 "])
def test_a_phone_with_separators_is_stored_as_plain_e164(client, raw):
    assert make(client, phone_e164=raw).json()["phone_e164"] == PHONE


@pytest.mark.parametrize("raw", ["5550100123", "+0123456789", "+1", "phone", "+1555010012345678"])
def test_a_phone_without_a_country_code_is_refused(client, raw):
    r = make(client, phone_e164=raw)
    assert r.status_code == 422 and "country code" in r.json()["detail"]


def test_an_empty_phone_means_none(client):
    assert make(client, phone_e164="  ").json()["phone_e164"] is None


@pytest.mark.parametrize(
    "raw", ["javascript:alert(1)", "ftp://x.com/in/a", "linkedin.com/in/a", "https://"]
)
def test_a_linkedin_address_must_be_a_web_address(client, raw):
    assert make(client, linkedin_url=raw).status_code == 422


def test_a_bad_email_or_type_is_refused(client):
    assert make(client, email="not-an-email").status_code == 422
    assert make(client, contact_type="boss").status_code == 422


def test_the_five_contact_types_are_accepted(client):
    for n, kind in enumerate(["recruiter", "hr", "employee", "hiring_manager",
                              "referral_connection"]):
        assert make(client, name=f"P{n}", contact_type=kind).status_code == 201


def test_a_missing_contact_is_a_404(client):
    assert client.get("/api/contacts/nope").status_code == 404
    assert client.patch("/api/contacts/nope", json={"name": "X"}).status_code == 404


# -- the list ----------------------------------------------------------------------------------


def test_the_list_never_includes_phone_numbers_or_notes(client):
    make(client, phone_e164=PHONE, notes="private")
    item = client.get("/api/contacts").json()["items"][0]
    assert "phone_e164" not in item and "notes" not in item
    assert PHONE not in client.get("/api/contacts").text


def test_the_list_is_searchable_and_filterable_and_sorted_by_name(client):
    make(client, name="zoe", company="Globex", contact_type="hr")
    make(client, name="Amit", email="amit@initech.com", contact_type="recruiter")
    make(client, name="Bela", designation="Engineering Manager", contact_type="recruiter")

    def names(**params):
        return [i["name"] for i in client.get("/api/contacts", params=params).json()["items"]]

    assert names() == ["Amit", "Bela", "zoe"]  # case-insensitive order
    assert names(q="globex") == ["zoe"]
    assert names(q="INITECH") == ["Amit"]
    assert names(q="manager") == ["Bela"]
    assert names(contact_type="recruiter") == ["Amit", "Bela"]
    assert names(q="o", contact_type="hr") == ["zoe"]
    assert names(q="amit", contact_type="hr") == []
    assert client.get("/api/contacts", params={"contact_type": "boss"}).status_code == 422


def test_search_treats_percent_and_underscore_literally(client):
    make(client, name="100% Sure")
    make(client, name="Other")
    names = [i["name"] for i in client.get("/api/contacts", params={"q": "%"}).json()["items"]]
    assert names == ["100% Sure"]


def test_the_list_shows_how_many_applications_each_contact_is_linked_to(client, add_app):
    add_app("a1")
    add_app("a2")
    cid = make(client).json()["id"]
    client.post(f"/api/applications/a1/contacts/{cid}")
    client.post(f"/api/applications/a2/contacts/{cid}")
    assert client.get("/api/contacts").json()["items"][0]["linked_applications"] == 2


# -- duplicates --------------------------------------------------------------------------------


def test_the_same_email_is_a_409_naming_the_existing_contact(client):
    first = make(client, email="Priya@Example.com").json()
    r = make(client, name="Someone else", email="priya@example.COM")
    assert r.status_code == 409
    body = r.json()
    assert body["existing_contact_id"] == first["id"] and body["matched"] == "email"
    assert client.get("/api/contacts").json()["total"] == 1


def test_the_same_linkedin_profile_written_differently_is_a_409(client):
    first = make(client, linkedin_url="https://www.linkedin.com/in/priya/").json()
    r = make(client, name="B", linkedin_url="https://WWW.linkedin.com/in/Priya?trk=x")
    assert r.status_code == 409 and r.json()["existing_contact_id"] == first["id"]
    assert r.json()["matched"] == "linkedin_url"


def test_editing_into_a_duplicate_is_refused_but_saving_your_own_values_is_fine(client):
    a = make(client, name="A", email="a@example.com").json()
    b = make(client, name="B", email="b@example.com").json()
    clash = client.patch(f"/api/contacts/{b['id']}", json={"email": "a@example.com"})
    assert clash.status_code == 409
    same = client.patch(f"/api/contacts/{a['id']}", json={"email": "a@example.com"})
    assert same.status_code == 200
    assert client.get(f"/api/contacts/{b['id']}").json()["email"] == "b@example.com"


# -- edit --------------------------------------------------------------------------------------


def test_an_edit_changes_only_the_fields_sent_and_null_clears(client):
    cid = make(client, email="p@example.com", company="Acme", notes="n").json()["id"]
    r = client.patch(f"/api/contacts/{cid}", json={"company": "Globex", "email": None})
    assert r.status_code == 200
    got = r.json()
    assert got["company"] == "Globex" and got["email"] is None and got["notes"] == "n"
    assert client.patch(f"/api/contacts/{cid}", json={"name": None}).status_code == 422
    assert client.patch(f"/api/contacts/{cid}", json={}).status_code == 422
    assert client.patch(f"/api/contacts/{cid}", json={"phone_e164": "123"}).status_code == 422


def test_the_timeline_records_field_names_never_values(client, session_factory):
    cid = make(client, email="p@example.com").json()["id"]
    client.patch(f"/api/contacts/{cid}", json={"phone_e164": PHONE, "email": "new@example.com"})
    rows = activity(session_factory, contact_id=cid)
    assert [a.type for a in rows] == ["contact_created", "contact_edited"]
    assert rows[1].payload == {"fields": ["email", "phone_e164"]}
    assert PHONE not in str([a.payload for a in rows]) and "new@example.com" not in str(
        [a.payload for a in rows])
    assert all(a.actor == "me" for a in rows)


def test_saving_the_same_values_adds_no_timeline_entry(client, session_factory):
    cid = make(client, company="Acme").json()["id"]
    client.patch(f"/api/contacts/{cid}", json={"company": "Acme"})
    assert [a.type for a in activity(session_factory, contact_id=cid)] == ["contact_created"]


def test_the_contact_page_shows_its_own_timeline_newest_first(client):
    cid = make(client).json()["id"]
    client.patch(f"/api/contacts/{cid}", json={"company": "Acme"})
    types = [a["type"] for a in client.get(f"/api/contacts/{cid}").json()["activity"]]
    assert types == ["contact_edited", "contact_created"]


# -- links -------------------------------------------------------------------------------------


def test_linking_adds_the_contact_to_the_application_with_defaults(client, add_app):
    add_app("a1")
    cid = make(client, email="p@example.com", phone_e164=PHONE).json()["id"]
    r = client.post(f"/api/applications/a1/contacts/{cid}")
    assert r.status_code == 201
    link = r.json()["contacts"][0]
    assert link["contact_id"] == cid and link["name"] == "Priya Sharma"
    assert link["referral_status"] == "none" and link["connection_status"] == "none"
    assert link["role_on_application"] is None
    assert "phone_e164" not in link and PHONE not in r.text  # the application never carries it


def test_a_link_can_start_with_a_role_and_statuses(client, add_app):
    add_app("a1")
    cid = make(client).json()["id"]
    r = client.post(f"/api/applications/a1/contacts/{cid}", json={
        "role_on_application": " Referrer ", "referral_status": "requested",
        "connection_status": "connected"})
    link = r.json()["contacts"][0]
    assert link["role_on_application"] == "Referrer"
    assert link["referral_status"] == "requested" and link["connection_status"] == "connected"


def test_linking_twice_is_a_409_and_unknown_ids_are_404s(client, add_app):
    add_app("a1")
    cid = make(client).json()["id"]
    assert client.post(f"/api/applications/a1/contacts/{cid}").status_code == 201
    assert client.post(f"/api/applications/a1/contacts/{cid}").status_code == 409
    assert client.post(f"/api/applications/zzz/contacts/{cid}").status_code == 404
    assert client.post("/api/applications/a1/contacts/zzz").status_code == 404


def test_one_contact_can_link_to_many_applications_and_shows_the_link_fields(client, add_app):
    add_app("a1", "Acme", role="Engineer")
    add_app("a2", "Globex")
    cid = make(client).json()["id"]
    client.post(f"/api/applications/a1/contacts/{cid}", json={"referral_status": "agreed"})
    client.post(f"/api/applications/a2/contacts/{cid}", json={"role_on_application": "Recruiter"})
    apps = client.get(f"/api/contacts/{cid}").json()["applications"]
    assert [a["company"] for a in apps] == ["Acme", "Globex"]
    assert apps[0]["referral_status"] == "agreed" and apps[0]["role"] == "Engineer"
    assert apps[1]["role_on_application"] == "Recruiter"


def test_the_link_fields_are_edited_on_the_link_not_the_contact(client, add_app):
    add_app("a1")
    add_app("a2")
    cid = make(client).json()["id"]
    client.post(f"/api/applications/a1/contacts/{cid}")
    client.post(f"/api/applications/a2/contacts/{cid}")
    r = client.patch(f"/api/applications/a1/contacts/{cid}",
                     json={"referral_status": "submitted", "role_on_application": "Referrer"})
    assert r.status_code == 200
    assert r.json()["contacts"][0]["referral_status"] == "submitted"
    other = client.get("/api/applications/a2").json()["contacts"][0]
    assert other["referral_status"] == "none" and other["role_on_application"] is None
    # an empty role clears it, an empty status is refused
    cleared = client.patch(f"/api/applications/a1/contacts/{cid}", json={"role_on_application": ""})
    assert cleared.json()["contacts"][0]["role_on_application"] is None
    assert client.patch(f"/api/applications/a1/contacts/{cid}",
                        json={"referral_status": None}).status_code == 422
    assert client.patch(f"/api/applications/a1/contacts/{cid}",
                        json={"referral_status": "maybe"}).status_code == 422
    assert client.patch(f"/api/applications/a1/contacts/{cid}", json={}).status_code == 422


def test_editing_a_link_that_does_not_exist_is_a_404(client, add_app):
    add_app("a1")
    cid = make(client).json()["id"]
    r = client.patch(f"/api/applications/a1/contacts/{cid}", json={"referral_status": "agreed"})
    assert r.status_code == 404


def test_unlinking_removes_only_the_link(client, add_app, session_factory, owner):
    add_app("a1")
    cid = make(client).json()["id"]
    client.post(f"/api/applications/a1/contacts/{cid}")
    with session_factory() as s, s.begin():
        s.add(Communication(owner_id=owner, application_id="a1", contact_id=cid, channel="email",
                            direction="outbound", occurred_at=NOW, original_text="hello",
                            source="manual"))
    r = client.delete(f"/api/applications/a1/contacts/{cid}")
    assert r.status_code == 200 and r.json()["contacts"] == []
    assert client.get(f"/api/contacts/{cid}").status_code == 200
    with session_factory() as s:
        assert s.scalars(select(ApplicationContact)).all() == []
        assert len(s.scalars(select(Communication)).all()) == 1
        assert s.scalars(select(Contact)).one().id == cid
    assert client.delete(f"/api/applications/a1/contacts/{cid}").status_code == 404


def test_link_changes_appear_on_the_application_and_the_contact_timelines(client, add_app,
                                                                           session_factory):
    add_app("a1")
    cid = make(client).json()["id"]
    client.post(f"/api/applications/a1/contacts/{cid}")
    client.patch(f"/api/applications/a1/contacts/{cid}", json={"referral_status": "agreed"})
    client.delete(f"/api/applications/a1/contacts/{cid}")
    app_types = [a["type"] for a in client.get("/api/applications/a1").json()["activity"]]
    assert app_types == ["contact_unlinked", "contact_link_edited", "contact_linked"]
    contact_types = [a["type"] for a in client.get(f"/api/contacts/{cid}").json()["activity"]]
    assert contact_types == ["contact_unlinked", "contact_link_edited", "contact_linked",
                             "contact_created"]
    edited = activity(session_factory, type="contact_link_edited")[0]
    assert edited.payload == {"contact_name": "Priya Sharma", "fields": ["referral_status"]}


def test_a_failed_request_leaves_nothing_behind(client, add_app, session_factory):
    add_app("a1")
    cid = make(client).json()["id"]
    client.post(f"/api/applications/a1/contacts/{cid}")
    before = len(activity(session_factory))
    assert client.post(f"/api/applications/a1/contacts/{cid}").status_code == 409
    assert make(client, name="X", phone_e164="bad").status_code == 422
    assert len(activity(session_factory)) == before
    assert client.get("/api/contacts").json()["total"] == 1
