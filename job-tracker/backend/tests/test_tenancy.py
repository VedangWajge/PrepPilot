"""Several people share one database (decision C13): nobody may read or change another's rows.

Everything here is made up. Two people, Ann and Ben, each have their own data."""

import dataclasses
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import delete, func, select, update

from app import auth, tenancy
from app.db import get_or_create_owner
from app.google.auth import SERVICE, TOKEN_KEY
from app.main import create_app
from app.models import (
    Application,
    Contact,
    Followup,
    Setting,
    SheetBaseline,
    SyncRun,
    User,
)
from app.secret_store import DbSecrets, ScopedSecrets, adopt_unscoped_secrets
from app.settings_store import SHEET_ID, get_setting, set_setting
from app.sync import SyncFailed, SyncService
from tests.sheet_helpers import row, sheet
from tests.test_hosted_login import SECRET, SITE, page_token, stored_hash  # noqa: F401

KEY = "k" * 48


@pytest.fixture
def people(session_factory) -> tuple[str, str]:
    """Ann (the first user) and Ben, each with an application, a contact and a Sheet setting."""
    ids = []
    with session_factory() as s, s.begin():
        for name, company in (("Ann", "Acme"), ("Ben", "Globex")):
            user = User(display_name=name)
            s.add(user)
            s.flush()
            ids.append(user.id)
            s.add(Application(id=f"app-{name}", owner_id=user.id, company=company,
                              status="Applied"))
            s.add(Contact(id=f"c-{name}", owner_id=user.id, name=f"{name}'s contact"))
            s.add(Setting(owner_id=user.id, key=SHEET_ID, value=f"sheet-{name}"))
    return ids[0], ids[1]


# -- the database sessions --------------------------------------------------------------------


def test_reads_only_see_the_acting_persons_rows(session_factory, people):
    ann, ben = people
    with session_factory() as s:
        assert {a.company for a in s.scalars(select(Application))} == {"Acme", "Globex"}  # no one
        with tenancy.acting_as(ann):
            assert [a.company for a in s.scalars(select(Application))] == ["Acme"]
            assert s.scalar(select(func.count()).select_from(Contact)) == 1
            assert s.execute(select(Application.status, func.count())
                             .group_by(Application.status)).all() == [("Applied", 1)]
        with tenancy.acting_as(ben):
            assert [a.company for a in s.scalars(select(Application))] == ["Globex"]


def test_looking_a_row_up_by_id_never_finds_someone_elses(session_factory, people):
    ann, ben = people
    with session_factory() as s, tenancy.acting_as(ann):
        assert s.get(Application, "app-Ann") is not None
        assert s.get(Application, "app-Ben") is None
        assert s.scalars(select(Application).where(Application.id == "app-Ben")).first() is None


def test_updates_and_deletes_reach_only_the_acting_persons_rows(session_factory, people):
    ann, ben = people
    with session_factory() as s, s.begin(), tenancy.acting_as(ann):
        s.execute(update(Application).values(status="Rejected"))
        s.execute(delete(Contact))
    with session_factory() as s:
        statuses = {a.company: a.status for a in s.scalars(select(Application))}
        assert statuses == {"Acme": "Rejected", "Globex": "Applied"}
        assert [c.name for c in s.scalars(select(Contact))] == ["Ben's contact"]


def test_a_row_for_someone_else_is_refused_before_it_is_written(session_factory, people):
    ann, ben = people
    with session_factory() as s, tenancy.acting_as(ann):
        s.add(Application(id="sneaky", owner_id=ben, company="Evil"))
        with pytest.raises(tenancy.TenantViolation):
            s.flush()
    with session_factory() as s:
        assert s.get(Application, "sneaky") is None


def test_the_acting_person_is_the_owner_of_what_is_saved(session_factory, people):
    ann, ben = people
    with session_factory() as s, s.begin(), tenancy.acting_as(ben):
        assert get_or_create_owner(s).id == ben
        set_setting(s, "note", "hello")
    with session_factory() as s, tenancy.acting_as(ann):
        assert get_setting(s, "note") is None
        assert get_setting(s, SHEET_ID) == "sheet-Ann"
    with session_factory() as s, tenancy.acting_as(ben):
        assert get_setting(s, "note") == "hello" and get_setting(s, SHEET_ID) == "sheet-Ben"


def test_an_account_that_no_longer_exists_cannot_act(session_factory, people):
    with session_factory() as s, tenancy.acting_as("gone"), pytest.raises(tenancy.TenantViolation):
        get_or_create_owner(s)


def test_with_no_one_acting_the_single_user_app_behaves_as_before(session_factory, people):
    ann, _ = people
    with session_factory() as s:
        assert get_or_create_owner(s).id == ann  # the first user
        assert tenancy.current_user_id() is None


def test_the_acting_person_resets_after_the_block(people):
    ann, ben = people
    with tenancy.acting_as(ann):
        with tenancy.acting_as(ben):
            assert tenancy.current_user_id() == ben
        assert tenancy.current_user_id() == ann
    assert tenancy.current_user_id() is None


def test_the_same_sheet_row_id_or_mail_id_can_exist_for_two_people(session_factory, people):
    ann, ben = people
    with session_factory() as s, s.begin():
        for owner in (ann, ben):
            s.add(SheetBaseline(owner_id=owner, sheet_app_id="shared-id",
                                application_id=f"app-{'Ann' if owner == ann else 'Ben'}"))


# -- secrets ----------------------------------------------------------------------------------


def test_each_person_has_their_own_copy_of_every_secret(session_factory, people):
    ann, ben = people
    store = ScopedSecrets(DbSecrets(session_factory, KEY))
    with tenancy.acting_as(ann):
        store.set_password(SERVICE, TOKEN_KEY, "ann-token")
    with tenancy.acting_as(ben):
        assert store.get_password(SERVICE, TOKEN_KEY) is None
        store.set_password(SERVICE, TOKEN_KEY, "ben-token")
    with tenancy.acting_as(ann):
        assert store.get_password(SERVICE, TOKEN_KEY) == "ann-token"
        store.delete_password(SERVICE, TOKEN_KEY)
        assert store.get_password(SERVICE, TOKEN_KEY) is None
    with tenancy.acting_as(ben):
        assert store.get_password(SERVICE, TOKEN_KEY) == "ben-token"


def test_secrets_saved_before_accounts_move_to_the_first_user(session_factory, people):
    ann, ben = people
    raw = DbSecrets(session_factory, KEY)
    raw.set_password(SERVICE, TOKEN_KEY, "old-token")
    assert adopt_unscoped_secrets(session_factory, raw, [(SERVICE, TOKEN_KEY),
                                                         (SERVICE, "gemini-api-key")]) == 1
    scoped = ScopedSecrets(raw)
    assert raw.get_password(SERVICE, TOKEN_KEY) is None
    with tenancy.acting_as(ann):
        assert scoped.get_password(SERVICE, TOKEN_KEY) == "old-token"
    with tenancy.acting_as(ben):
        assert scoped.get_password(SERVICE, TOKEN_KEY) is None
    assert adopt_unscoped_secrets(session_factory, raw, [(SERVICE, TOKEN_KEY)]) == 0  # once only


# -- the Sheet sync ---------------------------------------------------------------------------


class SheetsByID:
    """Each Sheet id has its own rows, like two people's Sheets."""

    def __init__(self, sheets: dict[str, list]) -> None:
        self.sheets = sheets
        self.calls: list[str] = []

    def read_values(self, sheet_id: str):
        self.calls.append(sheet_id)
        return self.sheets[sheet_id]


def test_the_background_sync_reads_each_persons_own_sheet(session_factory, people):
    ann, ben = people
    reader = SheetsByID({"sheet-Ann": sheet(row(1, "Acme Corp", app_id="ann-1")),
                         "sheet-Ben": sheet(row(1, "Globex", app_id="ben-1"))})
    service = SyncService(session_factory, reader, is_connected=lambda: True)
    service.run_for_everyone([ann, ben])
    assert reader.calls == ["sheet-Ann", "sheet-Ben"]
    with session_factory() as s:
        assert {a.id: a.owner_id for a in s.scalars(select(Application))
                if a.id.endswith("-1")} == {"ann-1": ann, "ben-1": ben}
        runs = {r.owner_id for r in s.scalars(select(SyncRun))}
        assert runs == {ann, ben}


def test_one_persons_failed_sync_does_not_stop_the_next(session_factory, people):
    ann, ben = people

    class Flaky(SheetsByID):
        def read_values(self, sheet_id):
            if sheet_id == "sheet-Ann":
                raise RuntimeError("Google is down")
            return super().read_values(sheet_id)

    reader = Flaky({"sheet-Ben": sheet(row(1, "Globex", app_id="ben-1"))})
    SyncService(session_factory, reader, is_connected=lambda: True).run_for_everyone([ann, ben])
    with session_factory() as s:
        assert s.get(Application, "ben-1") is not None


def test_a_sync_never_updates_someone_elses_application(session_factory, people):
    """Ben's Sheet names an App ID that is really Ann's. It must not touch Ann's row."""
    ann, ben = people
    reader = SheetsByID({"sheet-Ben": sheet(row(1, "Hacked Inc", app_id="app-Ann"))})
    service = SyncService(session_factory, reader, is_connected=lambda: True)
    with tenancy.acting_as(ben):
        with pytest.raises(SyncFailed):  # the id is taken, so the row is refused
            service.run()
    with session_factory() as s:
        assert s.get(Application, "app-Ann").company == "Acme"


# -- over HTTP --------------------------------------------------------------------------------


@pytest.fixture
def site(settings, stored_hash, people, make_google, session_factory, make_sync):  # noqa: F811
    hosted = dataclasses.replace(settings, public_url=SITE, password_hash=stored_hash,
                                 session_secret=SECRET, encryption_key=KEY, host="0.0.0.0",
                                 port=10000)
    app = create_app(hosted, token="local", google=make_google()[0],
                     session_factory=session_factory, sync=make_sync())
    return TestClient(app, base_url=SITE, follow_redirects=False)


def browser_for(site: TestClient, user_id: str) -> TestClient:
    browser = TestClient(site.app, base_url=SITE, follow_redirects=False)
    cookie = auth.new_session(SECRET, user_id=user_id)
    browser.cookies.set(auth.COOKIE, cookie, domain="preppilot-test.example", path="/")
    return browser


def headers(browser: TestClient) -> dict:
    return {"X-PrepPilot-Token": page_token(browser), "Origin": SITE}


def test_each_person_sees_only_their_own_applications(site, people):
    ann, ben = people
    for user, mine, theirs in ((ann, "app-Ann", "app-Ben"), (ben, "app-Ben", "app-Ann")):
        browser = browser_for(site, user)
        listed = browser.get("/api/applications", headers=headers(browser)).json()
        assert [a["id"] for a in listed["items"]] == [mine]
        assert browser.get(f"/api/applications/{mine}", headers=headers(browser)).status_code == 200
        assert browser.get(f"/api/applications/{theirs}",
                           headers=headers(browser)).status_code == 404


def test_one_person_cannot_change_anothers_application_over_http(site, people):
    ann, ben = people
    browser = browser_for(site, ben)
    reply = browser.post("/api/applications/app-Ann/status",
                         json={"expected": "Applied", "value": "Rejected"},
                         headers=headers(browser))
    assert reply.status_code == 404
    with site.app.state.sessions() as s:
        assert s.get(Application, "app-Ann").status == "Applied"


def test_a_new_application_belongs_to_the_person_who_made_it(site, people):
    ann, ben = people
    browser = browser_for(site, ben)
    made = browser.post("/api/applications",
                        json={"company": "Initech", "role": "SDE", "status": "Applied"},
                        headers=headers(browser))
    assert made.status_code == 201, made.text
    with site.app.state.sessions() as s:
        assert s.get(Application, made.json()["id"]).owner_id == ben
    other = browser_for(site, ann)
    assert "Initech" not in other.get("/api/applications", headers=headers(other)).text


def test_the_dashboard_counts_only_the_signed_in_persons_data(site, people):
    ann, ben = people
    browser = browser_for(site, ben)
    body = browser.get("/api/dashboard", headers=headers(browser)).json()
    assert body["total"] == 1


def test_a_session_for_a_deleted_account_is_signed_out(site, people):
    browser = browser_for(site, "no-such-user")
    assert browser.get("/api/applications").status_code == 401


def test_the_password_sign_in_still_opens_the_first_users_data(site, people, stored_hash):  # noqa: F811
    ann, _ = people
    from tests.test_hosted_login import sign_in

    assert sign_in(site).status_code == 303
    listed = site.get("/api/applications", headers=headers(site)).json()
    assert [a["id"] for a in listed["items"]] == ["app-Ann"]


def test_a_followup_made_by_one_person_is_invisible_to_the_other(site, people, session_factory):
    ann, ben = people
    with session_factory() as s, s.begin():
        s.add(Followup(owner_id=ann, application_id="app-Ann", due_on=date(2026, 12, 1)))
    mine = browser_for(site, ann)
    assert "app-Ann" in mine.get("/api/followups", headers=headers(mine)).text
    other = browser_for(site, ben)
    assert "app-Ann" not in other.get("/api/followups", headers=headers(other)).text
