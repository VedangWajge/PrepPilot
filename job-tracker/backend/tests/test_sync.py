from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import select

from app.models import Activity, Application, SyncRun
from app.settings_store import SHEET_ID, get_setting, set_setting
from app.sheet_parse import parse_sheet
from app.sync import SyncBusy, SyncFailed, SyncNotReady, apply_rows
from tests.sheet_helpers import HEADER, row, sheet

T0 = datetime(2026, 12, 15, 9, 0, tzinfo=UTC)
D = date(2026, 12, 1)


def sync_once(session, *rows, now=T0):
    counts, conflicts = apply_rows(session, parse_sheet(sheet(*rows)), now)
    session.commit()
    return counts, conflicts


def apps(session):
    return {a.id: a for a in session.scalars(select(Application))}


def snapshot(session):
    return {i: (a.updated_at, a.sheet_synced_at, a.review_set_at) for i, a in apps(session).items()}


def kinds(session):
    rows = session.scalars(select(Activity).order_by(Activity.occurred_at, Activity.type))
    return [a.type for a in rows]


@pytest.fixture
def session(session_factory):
    with session_factory() as s:
        yield s


def test_the_first_sync_creates_every_row(session):
    counts, conflicts = sync_once(session, row(1, applied=D), row(2, "Globex", applied=D))
    assert (counts.rows_seen, counts.created, counts.updated, counts.removed) == (2, 2, 0, 0)
    assert conflicts == []
    a = apps(session)["app-1"]
    assert (a.company, a.role, a.applied_on, a.status, a.sheet_row_hint) == (
        "Acme Corp", "Backend Engineer", D, "Applied", 2)
    assert a.sheet_synced_at == T0


def test_syncing_twice_changes_nothing(session):
    rows = (row(1, applied=D, notes="hello"), row(2, "Globex", applied=D, review="Needs Review"))
    sync_once(session, *rows)
    before = snapshot(session)
    activity_before = kinds(session)
    counts, _ = sync_once(session, *rows, now=T0 + timedelta(minutes=10))
    assert (counts.created, counts.updated, counts.removed) == (0, 0, 0)
    after = snapshot(session)
    assert after == before
    assert kinds(session) == activity_before


def test_a_changed_field_updates_only_that_row(session):
    sync_once(session, row(1, applied=D), row(2, "Globex", applied=D))
    later = T0 + timedelta(hours=1)
    counts, _ = sync_once(
        session, row(1, applied=D, status="Assessment"), row(2, "Globex", applied=D), now=later)
    assert counts.updated == 1
    a = apps(session)
    assert (a["app-1"].status, a["app-1"].sheet_synced_at) == ("Assessment", later)
    assert a["app-2"].sheet_synced_at == T0
    change = session.scalars(select(Activity).where(Activity.type == "status_changed")).one()
    assert change.payload == {"from": "Applied", "to": "Assessment"}
    assert change.actor == "sync"


def test_old_status_names_are_stored_as_the_new_ones(session):
    sync_once(session, row(1, status="Interview"))
    assert apps(session)["app-1"].status == "Interview Scheduled"


def test_an_unknown_status_is_stored_not_rejected(session):
    sync_once(session, row(1, status="Maybe Later"))
    assert apps(session)["app-1"].status == "Maybe Later"


def test_notes_and_review_are_copied_and_cleared(session):
    note = "[auto 11-Dec-26] Needs review: job title missing"
    sync_once(session, row(1, notes=note, review="Needs Review"))
    a = apps(session)["app-1"]
    assert (a.needs_review, a.review_reason, a.sheet_notes, a.review_set_at) == (
        True, "job title missing", note, T0)
    sync_once(session, row(1, notes=note, review=""), now=T0 + timedelta(hours=1))
    a = apps(session)["app-1"]
    assert (a.needs_review, a.review_reason, a.review_set_at) == (False, None, None)
    assert "review_cleared" in kinds(session)


def test_flagging_an_existing_row_is_recorded(session):
    sync_once(session, row(1))
    assert "review_flagged" not in kinds(session)
    note = "[auto 12-Dec-26] Needs review: Possible duplicate"
    sync_once(session, row(1, notes=note, review="Needs Review"), now=T0 + timedelta(hours=1))
    a = apps(session)["app-1"]
    assert (a.needs_review, a.review_reason, a.review_set_at) == (
        True, "Possible duplicate", T0 + timedelta(hours=1))
    assert "review_flagged" in kinds(session)


def test_a_row_taken_out_of_the_sheet_is_marked_not_deleted(session):
    sync_once(session, row(1), row(2, "Globex"))
    counts, _ = sync_once(session, row(2, "Globex"), now=T0 + timedelta(hours=1))
    assert counts.removed == 1
    a = apps(session)
    assert a["app-1"].deleted_in_sheet_at == T0 + timedelta(hours=1)
    assert a["app-2"].deleted_in_sheet_at is None
    # a second sync doesn't mark it again
    counts, _ = sync_once(session, row(2, "Globex"), now=T0 + timedelta(hours=2))
    assert counts.removed == 0
    assert apps(session)["app-1"].deleted_in_sheet_at == T0 + timedelta(hours=1)


def test_a_row_that_comes_back_is_restored(session):
    sync_once(session, row(1), row(2, "Globex"))
    sync_once(session, row(2, "Globex"), now=T0 + timedelta(hours=1))
    counts, _ = sync_once(session, row(1), row(2, "Globex"), now=T0 + timedelta(hours=2))
    assert counts.updated == 2  # app-1 restored; app-2's row position moved back
    assert apps(session)["app-1"].deleted_in_sheet_at is None
    assert "returned_to_sheet" in kinds(session)


def test_a_moved_row_updates_the_row_hint_only(session):
    sync_once(session, row(1), row(2, "Globex"))
    sync_once(session, row(2, "Globex"), row(1), now=T0 + timedelta(hours=1))
    assert apps(session)["app-1"].sheet_row_hint == 3
    assert "status_changed" not in kinds(session)


def test_rows_without_an_app_id_are_reported_and_not_created(session):
    counts, conflicts = sync_once(session, row(1), row(2, "Globex", app_id=""))
    assert counts.created == 1
    assert conflicts == [{"type": "missing_app_id", "row": 3}]
    assert list(apps(session)) == ["app-1"]


def test_a_copied_app_id_is_a_conflict_and_the_first_row_wins(session):
    _, conflicts = sync_once(session, row(1, "Acme Corp", app_id="same"),
                             row(2, "Globex", app_id="same"))
    assert conflicts == [{"type": "duplicate_app_id", "row": 3, "app_id": "same"}]
    assert apps(session)["same"].company == "Acme Corp"


def test_an_empty_read_is_refused_instead_of_removing_everything(session):
    sync_once(session, row(1), row(2, "Globex"))
    with pytest.raises(SyncFailed, match="no application rows"):
        apply_rows(session, parse_sheet(sheet()), T0)
    session.rollback()
    assert all(a.deleted_in_sheet_at is None for a in apps(session).values())


def test_duplicate_looking_rows_are_listed_not_changed(session):
    _, conflicts = sync_once(
        session,
        row(1, "Acme Corp", role="Backend Engineer", applied=D),
        row(2, "Acme Corp Pvt Ltd", role="backend engineer", applied=D + timedelta(days=1)),
        row(3, "Globex", role="Backend Engineer", applied=D, link="https://g.example/1?x=1"),
        row(4, "Initech", role="Data Engineer", applied=D, link="http://www.g.example/1/"),
        row(5, "Hooli", role="Sales", applied=D),
    )
    assert {"type": "duplicate_rows", "rows": [2, 3]} in conflicts
    assert {"type": "duplicate_rows", "rows": [4, 5]} in conflicts
    assert len([c for c in conflicts if c["type"] == "duplicate_rows"]) == 2
    assert len(apps(session)) == 5


def test_rows_with_no_known_company_are_not_called_duplicates(session):
    placeholder = "(Company not in email \u2013 Indeed)"
    _, conflicts = sync_once(
        session,
        row(1, placeholder, role="Frontend Developer", applied=D),
        row(2, placeholder, role="Front End Developer", applied=D),
        row(3, placeholder, role="Frontend Developer", applied=D),
    )
    assert [c for c in conflicts if c["type"] == "duplicate_rows"] == []


def test_nothing_from_the_formula_columns_is_stored(session):
    sync_once(session, row(1, applied=D))
    a = apps(session)["app-1"]
    values = [getattr(a, c.name) for c in Application.__table__.columns]
    assert "FORMULA-FLAG" not in values and 34 not in values


# -- the service: runs, failures, readiness --------------------------------------------------


@pytest.fixture
def service(make_sync):
    return make_sync()


def ready(session_factory):
    with session_factory() as s, s.begin():
        set_setting(s, SHEET_ID, "sheet-id-" + "x" * 20)


def test_not_ready_without_google_or_a_sheet(make_sync, session_factory):
    assert make_sync(connected=False).readiness() == "Google isn't connected."
    assert make_sync().readiness() == "No Sheet has been set."
    with pytest.raises(SyncNotReady, match="No Sheet"):
        make_sync().run()
    assert make_sync().run_if_ready() is None
    ready(session_factory)
    assert make_sync().readiness() is None


def test_a_run_is_recorded_with_its_counts(make_sync, session_factory, reader):
    ready(session_factory)
    reader.values = sheet(row(1, applied=D), row(2, "Globex", app_id=""))
    out = make_sync().run()
    assert (out["rows_seen"], out["created"], out["updated"], out["error"]) == (1, 1, 0, None)
    assert out["conflicts"] == [{"type": "missing_app_id", "row": 3}]
    assert reader.calls == ["sheet-id-" + "x" * 20]
    with session_factory() as s:
        assert s.scalars(select(SyncRun)).one().finished_at is not None


def test_a_failed_read_changes_nothing_and_is_recorded(make_sync, session_factory, reader):
    ready(session_factory)
    reader.values = sheet(row(1, applied=D))
    make_sync().run()
    reader.error = RuntimeError("quota exceeded")
    with pytest.raises(SyncFailed, match="quota exceeded"):
        make_sync().run()
    with session_factory() as s:
        assert list(apps(s)) == ["app-1"] and apps(s)["app-1"].deleted_in_sheet_at is None
        last = s.scalars(select(SyncRun).order_by(SyncRun.started_at.desc())).first()
        assert "quota exceeded" in last.error


def test_moved_columns_stop_the_sync_with_a_clear_message(make_sync, session_factory, reader):
    ready(session_factory)
    moved = list(HEADER)
    moved[7], moved[8] = moved[8], moved[7]
    reader.values = sheet(row(1), header=moved)
    with pytest.raises(SyncFailed, match="Column H should be headed"):
        make_sync().run()
    with session_factory() as s:
        assert apps(s) == {}


def test_a_failure_halfway_leaves_the_data_untouched(
    make_sync, session_factory, reader, monkeypatch
):
    ready(session_factory)
    reader.values = sheet(row(1, applied=D))
    make_sync().run()
    reader.values = sheet(row(1, applied=D, status="Offer"), row(2, "Globex"))
    import app.sync as sync_module

    def boom(*a, **k):
        raise RuntimeError("disk full")

    monkeypatch.setattr(sync_module, "_duplicate_rows", boom)
    with pytest.raises(SyncFailed, match="disk full"):
        make_sync().run()
    with session_factory() as s:
        assert list(apps(s)) == ["app-1"] and apps(s)["app-1"].status == "Applied"


def test_only_one_sync_runs_at_a_time(make_sync, session_factory):
    ready(session_factory)
    service = make_sync()
    assert service._lock.acquire(blocking=False)
    try:
        with pytest.raises(SyncBusy):
            service.run()
        assert service.run_if_ready() is None
    finally:
        service._lock.release()


def test_old_runs_are_pruned(make_sync, session_factory, reader, monkeypatch):
    import app.sync as sync_module

    monkeypatch.setattr(sync_module, "KEEP_RUNS", 3)
    ready(session_factory)
    reader.values = sheet(row(1))
    service = make_sync()
    for _ in range(5):
        service.run()
    assert len(service.runs(limit=50)) == 3


def test_the_sheet_id_setting_round_trips(session_factory):
    with session_factory() as s, s.begin():
        set_setting(s, SHEET_ID, "a")
        set_setting(s, SHEET_ID, "b")
    with session_factory() as s:
        assert get_setting(s, SHEET_ID) == "b"
        assert get_setting(s, "missing", "dflt") == "dflt"
