"""The migration, the models and the database rules. Uses a real SQLite file per test."""

import os
from datetime import UTC, date, datetime, timedelta, timezone

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import inspect, select, text
from sqlalchemy.exc import IntegrityError

from app.db import get_or_create_owner, make_engine, make_session_factory
from app.migrate import downgrade, upgrade
from app.models import (
    Activity,
    Application,
    ApplicationContact,
    Base,
    Communication,
    Contact,
    Followup,
    ImmutableError,
    Resume,
    Setting,
)


@pytest.fixture
def session(engine):
    with make_session_factory(engine)() as s:
        yield s


@pytest.fixture
def owner(session):
    o = get_or_create_owner(session)
    session.commit()
    return o


def app_row(owner, **kw):
    return Application(owner_id=owner.id, company="Acme Corp", **kw)


# -- migration -------------------------------------------------------------------------------


def test_the_migration_matches_the_models(engine):
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn, opts={"compare_type": True}),
                                Base.metadata)
    assert diff == []


def test_the_migration_has_every_check_constraint_the_models_declare(engine):
    # compare_metadata() ignores CHECK constraints, so compare their names here.
    inspector = inspect(engine)
    for table in Base.metadata.sorted_tables:
        declared = {c.name for c in table.constraints if c.__class__.__name__ == "CheckConstraint"}
        built = {c["name"] for c in inspector.get_check_constraints(table.name)}
        assert built == declared, table.name


def test_every_table_in_the_spec_exists(engine):
    tables = set(inspect(engine).get_table_names()) - {"alembic_version"}
    assert tables == {
        "user", "application", "resume", "contact", "application_contact", "communication",
        "communication_summary", "followup", "draft", "activity", "setting", "sync_run",
        "sheet_baseline", "intake_suggestion", "secret", "invite", "share",
    }


def test_upgrading_twice_changes_nothing(url, engine, session, owner):
    session.add(app_row(owner))
    session.commit()
    upgrade(url)
    assert session.scalars(select(Application)).all()


def test_downgrade_removes_every_table(url, engine):
    engine.dispose()
    downgrade(url)
    check = make_engine(url)
    assert set(inspect(check).get_table_names()) <= {"alembic_version"}
    check.dispose()


@pytest.mark.skipif(bool(os.environ.get("TEST_DATABASE_URL")), reason="needs a SQLite file")
def test_the_database_lives_in_the_data_directory(settings, engine):
    assert settings.database_path.exists()


@pytest.mark.skipif(bool(os.environ.get("TEST_DATABASE_URL")), reason="needs a SQLite file")
def test_foreign_keys_and_wal_are_on(engine):
    with engine.connect() as conn:
        assert conn.execute(text("PRAGMA foreign_keys")).scalar() == 1
        assert conn.execute(text("PRAGMA journal_mode")).scalar() == "wal"


# -- rules -----------------------------------------------------------------------------------


def test_the_owner_is_created_once(session):
    first = get_or_create_owner(session)
    session.commit()
    assert get_or_create_owner(session).id == first.id
    assert first.timezone == "Asia/Kolkata"


def test_an_application_keeps_the_app_id_it_is_given(session, owner):
    app_id = "8c3f1d2e-1111-4222-8333-444455556666"
    session.add(app_row(owner, id=app_id, status="Some Unknown Status"))
    session.commit()
    row = session.get(Application, app_id)
    assert row.status == "Some Unknown Status"  # the Sheet is the source of truth
    assert row.needs_review is False


def test_a_resume_label_is_unique_per_owner(session, owner):
    session.add_all([Resume(owner_id=owner.id, label="Backend v3"),
                     Resume(owner_id=owner.id, label="Backend v3")])
    with pytest.raises(IntegrityError):
        session.commit()


def test_a_foreign_key_to_nothing_is_refused(session, owner):
    session.add(ApplicationContact(owner_id=owner.id, application_id="nope", contact_id="nope"))
    with pytest.raises(IntegrityError):
        session.commit()


def test_a_contact_links_to_an_application_once(session, owner):
    a, c = app_row(owner), Contact(owner_id=owner.id, name="Pat Example")
    session.add_all([a, c])
    session.flush()
    link = dict(owner_id=owner.id, application_id=a.id, contact_id=c.id)
    session.add_all([ApplicationContact(**link), ApplicationContact(**link)])
    with pytest.raises(IntegrityError):
        session.commit()


def test_deleting_an_application_removes_its_contact_links_only(session, owner):
    a, c = app_row(owner), Contact(owner_id=owner.id, name="Pat Example")
    session.add_all([a, c])
    session.flush()
    session.add(ApplicationContact(owner_id=owner.id, application_id=a.id, contact_id=c.id))
    session.commit()
    session.execute(text("DELETE FROM application WHERE id = :i"), {"i": a.id})
    session.commit()
    assert session.scalars(select(ApplicationContact)).all() == []
    assert session.get(Contact, c.id) is not None


def test_defaults_for_a_link(session, owner):
    a, c = app_row(owner), Contact(owner_id=owner.id, name="Pat Example")
    session.add_all([a, c])
    session.flush()
    link = ApplicationContact(owner_id=owner.id, application_id=a.id, contact_id=c.id)
    session.add(link)
    session.commit()
    assert (link.referral_status, link.connection_status) == ("none", "none")


@pytest.mark.parametrize("field,value", [
    ("referral_status", "maybe"), ("connection_status", "friends"), ("followup_interval_days", 0),
])
def test_a_link_refuses_bad_values(session, owner, field, value):
    a, c = app_row(owner), Contact(owner_id=owner.id, name="Pat Example")
    session.add_all([a, c])
    session.flush()
    session.add(ApplicationContact(owner_id=owner.id, application_id=a.id, contact_id=c.id,
                                   **{field: value}))
    with pytest.raises(IntegrityError):
        session.commit()


def test_a_contact_type_must_be_one_of_the_five(session, owner):
    session.add(Contact(owner_id=owner.id, name="Pat Example", contact_type="friend"))
    with pytest.raises(IntegrityError):
        session.commit()
    session.rollback()
    for kind in ("recruiter", "hr", "employee", "hiring_manager", "referral_connection", None):
        session.add(Contact(owner_id=owner.id, name="Pat Example", contact_type=kind))
    session.commit()


def comm(owner, **kw):
    base = dict(owner_id=owner.id, channel="email", original_text="Hello",
                occurred_at=datetime(2026, 12, 1, 9, 0, tzinfo=UTC))
    return Communication(**{**base, **kw})


def test_a_communication_needs_an_application_or_a_contact(session, owner):
    session.add(comm(owner))
    with pytest.raises(IntegrityError):
        session.commit()
    session.rollback()
    a = app_row(owner)
    session.add(a)
    session.flush()
    session.add(comm(owner, application_id=a.id))
    session.commit()


def test_a_communication_refuses_a_bad_channel(session, owner):
    c = Contact(owner_id=owner.id, name="Pat Example")
    session.add(c)
    session.flush()
    session.add(comm(owner, contact_id=c.id, channel="carrier-pigeon"))
    with pytest.raises(IntegrityError):
        session.commit()


def test_a_gmail_message_is_stored_once(session, owner):
    c = Contact(owner_id=owner.id, name="Pat Example")
    session.add(c)
    session.flush()
    session.add_all([comm(owner, contact_id=c.id, gmail_message_id="m1"),
                     comm(owner, contact_id=c.id, gmail_message_id="m1")])
    with pytest.raises(IntegrityError):
        session.commit()


def test_many_communications_without_a_gmail_id_are_fine(session, owner):
    c = Contact(owner_id=owner.id, name="Pat Example")
    session.add(c)
    session.flush()
    session.add_all([comm(owner, contact_id=c.id), comm(owner, contact_id=c.id)])
    session.commit()


def test_the_original_text_of_a_communication_never_changes(session, owner):
    c = Contact(owner_id=owner.id, name="Pat Example")
    session.add(c)
    session.flush()
    m = comm(owner, contact_id=c.id)
    session.add(m)
    session.commit()
    m.direction = "inbound"  # other fields may change
    session.commit()
    m.original_text = "Edited"
    with pytest.raises(ImmutableError):
        session.commit()


def test_activity_is_append_only(session, owner):
    row = Activity(owner_id=owner.id, type="status_changed", actor="me", payload={"to": "Applied"})
    session.add(row)
    session.commit()
    assert row.payload == {"to": "Applied"}
    row.type = "other"
    with pytest.raises(ImmutableError):
        session.commit()
    session.rollback()
    session.delete(row)
    with pytest.raises(ImmutableError):
        session.commit()


def test_a_done_followup_needs_a_completed_time(session, owner):
    a = app_row(owner)
    session.add(a)
    session.commit()  # so the rollback below doesn't undo the application
    session.add(Followup(owner_id=owner.id, application_id=a.id, due_on=date(2026, 12, 20),
                         state="done"))
    with pytest.raises(IntegrityError):
        session.commit()
    session.rollback()
    session.add(Followup(owner_id=owner.id, application_id=a.id, due_on=date(2026, 12, 20),
                         state="done", completed_at=datetime(2026, 12, 21, tzinfo=UTC)))
    session.commit()


def test_a_followup_defaults_to_scheduled_every_7_days(session, owner):
    a = app_row(owner)
    session.add(a)
    session.flush()
    f = Followup(owner_id=owner.id, application_id=a.id, due_on=date(2026, 12, 20))
    session.add(f)
    session.commit()
    assert (f.state, f.interval_days) == ("scheduled", 7)


def test_settings_are_unique_per_key(session, owner):
    session.add_all([Setting(owner_id=owner.id, key="ghosted_days", value=45),
                     Setting(owner_id=owner.id, key="ghosted_days", value=30)])
    with pytest.raises(IntegrityError):
        session.commit()


def test_times_come_back_as_utc_and_naive_times_are_refused(session, owner):
    ist = timezone(timedelta(hours=5, minutes=30))
    a = app_row(owner, status_manual_at=datetime(2026, 12, 15, 14, 30, tzinfo=ist))
    session.add(a)
    session.commit()
    session.expire_all()
    got = session.get(Application, a.id).status_manual_at
    assert got == datetime(2026, 12, 15, 9, 0, tzinfo=UTC)
    assert got.utcoffset() == timedelta(0)
    session.add(app_row(owner, status_manual_at=datetime(2026, 12, 15, 9, 0)))
    with pytest.raises(Exception, match="timezone-aware"):
        session.commit()


def test_timestamps_are_set_and_updated_at_moves(session, owner):
    a = app_row(owner)
    session.add(a)
    session.commit()
    first = a.updated_at
    assert a.created_at is not None
    a.company = "Acme Corporation"
    session.commit()
    assert a.updated_at >= first
