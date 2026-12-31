import threading
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import delete, select

from app.models import Activity, Application, IntakeSuggestion, SheetBaseline, SyncRun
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


def test_notes_and_review_are_copied_and_only_the_app_clears_review(session):
    # C10 (spec 14.4): the flag is cleared only in the app. Clearing S in the Sheet is ignored.
    note = "[auto 11-Dec-26] Needs review: job title missing"
    sync_once(session, row(1, notes=note, review="Needs Review"))
    a = apps(session)["app-1"]
    assert (a.needs_review, a.review_reason, a.sheet_notes, a.review_set_at) == (
        True, "job title missing", note, T0)
    sync_once(session, row(1, notes=note, review=""), now=T0 + timedelta(hours=1))
    a = apps(session)["app-1"]
    assert (a.needs_review, a.review_reason, a.review_set_at) == (True, "job title missing", T0)
    assert "review_cleared" not in kinds(session)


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


def test_duplicate_looking_rows_in_one_read_are_listed_linked_or_flagged(session):
    # The owner's rule (2026-12-16): every new row is checked against every application.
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
    a = apps(session)
    # row 4 has row 3's job link: linked to it, not created
    assert set(a) == {"app-1", "app-2", "app-3", "app-5"}
    # row 2 is the same company and job title two days later: created and flagged
    assert (a["app-2"].needs_review, a["app-2"].review_reason) == (
        True, "Possible duplicate of Acme Corp, Backend Engineer")
    assert not a["app-1"].needs_review and not a["app-5"].needs_review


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
    held = service._locks.setdefault("", threading.Lock())  # the one person of the local app
    assert held.acquire(blocking=False)
    try:
        with pytest.raises(SyncBusy):
            service.run()
        assert service.run_if_ready() is None
    finally:
        held.release()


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


# -- C10 intake (spec 14.4) -------------------------------------------------------------------

LATER = T0 + timedelta(hours=1)


def suggestions(session, state="pending"):
    return session.scalars(select(IntakeSuggestion).where(IntakeSuggestion.state == state)).all()


def edit(session, app_id="app-1", **fields):
    """A change the owner made in the app."""
    a = apps(session)[app_id]
    for k, v in fields.items():
        setattr(a, k, v)
    session.commit()


def test_a_sheet_change_the_app_has_not_touched_is_applied(session):
    sync_once(session, row(1, status="Applied", location=""))
    counts, _ = sync_once(session, row(1, status="Assessment", location="Pune"), now=LATER)
    a = apps(session)["app-1"]
    assert (a.status, a.location) == ("Assessment", "Pune")
    assert (counts.updated, counts.suggested) == (1, 0)
    assert a.sheet_synced_at == LATER
    st = session.scalars(select(Activity).where(Activity.type == "status_changed")).one()
    assert st.payload == {"from": "Applied", "to": "Assessment"}
    assert "sheet_change_applied" in kinds(session)
    assert suggestions(session) == []


def test_a_sheet_change_to_a_field_the_owner_edited_becomes_a_suggestion(session):
    sync_once(session, row(1, location="Pune"))
    edit(session, location="Mumbai")
    counts, _ = sync_once(session, row(1, location="Bengaluru"), now=LATER)
    assert apps(session)["app-1"].location == "Mumbai"
    [s] = suggestions(session)
    assert (s.application_id, s.field, s.app_value, s.sheet_value) == (
        "app-1", "location", "Mumbai", "Bengaluru")
    assert (counts.suggested, counts.updated) == (1, 0)
    # the Sheet changes again: the waiting suggestion is updated, not duplicated
    sync_once(session, row(1, location="Remote"), now=LATER + timedelta(hours=1))
    [s] = suggestions(session)
    assert s.sheet_value == "Remote"


def test_an_unchanged_sheet_field_never_overwrites_the_app(session):
    sync_once(session, row(1, location="Pune"))
    edit(session, location="Mumbai", status="Rejected")
    counts, _ = sync_once(session, row(1, location="Pune"), now=LATER)
    a = apps(session)["app-1"]
    assert (a.location, a.status) == ("Mumbai", "Rejected")
    assert (counts.updated, counts.suggested) == (0, 0)
    assert suggestions(session) == []


def test_a_sheet_change_the_app_already_has_does_nothing(session):
    sync_once(session, row(1, location="Pune"))
    edit(session, location="Mumbai")
    counts, _ = sync_once(session, row(1, location="Mumbai"), now=LATER)
    assert (counts.updated, counts.suggested) == (0, 0)
    assert suggestions(session) == []


@pytest.mark.parametrize("locked", ["On Hold", "Technical Interview", "HR Interview", "Offer",
                                    "Accepted", "Withdrawn"])
def test_a_locked_status_is_never_changed_by_the_sheet(session, locked):
    sync_once(session, row(1, status=locked))
    sync_once(session, row(1, status="Rejected"), now=LATER)
    assert apps(session)["app-1"].status == locked
    [s] = suggestions(session)
    assert (s.field, s.app_value, s.sheet_value) == ("status", locked, "Rejected")


def test_an_unknown_status_is_suggested_not_applied(session):
    sync_once(session, row(1, status="Applied"))
    sync_once(session, row(1, status="Maybe later"), now=LATER)
    assert apps(session)["app-1"].status == "Applied"
    [s] = suggestions(session)
    assert s.sheet_value == "Maybe later"


def test_a_date_change_is_applied_as_a_date(session):
    sync_once(session, row(1, applied=D))
    sync_once(session, row(1, applied=D, next=D + timedelta(days=7)), now=LATER)
    assert apps(session)["app-1"].next_followup_on == D + timedelta(days=7)


def test_a_new_needs_review_note_flags_the_app_with_its_reason(session):
    first = "[auto 10-Dec-26] Needs review: job title missing"
    sync_once(session, row(1, notes=first))
    edit(session, needs_review=False, review_reason=None, review_set_at=None)
    # an unrelated note doesn't flag it
    second = first + "; [auto 11-Dec-26] Status changed by email"
    sync_once(session, row(1, notes=second), now=LATER)
    a = apps(session)["app-1"]
    assert (a.needs_review, a.sheet_notes) == (False, second)
    third = second + "; [auto 12-Dec-26] Needs review: Possible duplicate"
    sync_once(session, row(1, notes=third), now=LATER + timedelta(hours=1))
    a = apps(session)["app-1"]
    assert (a.needs_review, a.review_reason) == (True, "Possible duplicate")
    assert a.review_set_at == LATER + timedelta(hours=1)


def test_review_set_in_the_sheet_flags_an_app_the_owner_cleared(session):
    sync_once(session, row(1))
    sync_once(session, row(1, review="Needs Review"), now=LATER)
    a = apps(session)["app-1"]
    assert (a.needs_review, a.review_reason) == (True, "Flagged in the Sheet")
    edit(session, needs_review=False, review_reason=None, review_set_at=None)
    # S still says Needs Review, but it didn't change: the owner's clear stands
    sync_once(session, row(1, review="Needs Review"), now=LATER + timedelta(hours=1))
    assert apps(session)["app-1"].needs_review is False


def test_a_sheet_row_for_an_app_made_in_the_app_is_linked_not_created(session):
    sync_once(session, row(1, "Globex"))
    session.add(Application(id="local-1", owner_id=apps(session)["app-1"].owner_id,
                            company="Acme Corp", role="Backend Engineer", status="Applied",
                            job_link="https://jobs.example/42"))
    session.commit()
    counts, _ = sync_once(session, row(1, "Globex"),
                          row(2, "Acme", link="https://jobs.example/42/", status="Applied"),
                          now=LATER)
    assert (counts.created, counts.linked) == (0, 1)
    assert set(apps(session)) == {"app-1", "local-1"}
    base = session.scalars(select(SheetBaseline).where(SheetBaseline.sheet_app_id == "app-2")).one()
    assert base.application_id == "local-1"
    assert "sheet_row_linked" in kinds(session)
    # the linked row's later changes reach the app
    sync_once(session, row(1, "Globex"),
              row(2, "Acme", link="https://jobs.example/42/", status="Shortlisted"),
              now=LATER + timedelta(hours=1))
    assert apps(session)["local-1"].status == "Shortlisted"


def test_a_linked_row_with_a_different_status_suggests_it(session):
    sync_once(session, row(1, "Globex"))
    session.add(Application(id="local-1", owner_id=apps(session)["app-1"].owner_id,
                            company="Acme Corp", role="Backend Engineer", status="Applied",
                            job_link="https://jobs.example/42"))
    session.commit()
    sync_once(session, row(1, "Globex"),
              row(2, "Acme", link="https://jobs.example/42", status="Assessment", location="Pune"),
              now=LATER)
    a = apps(session)["local-1"]
    # an empty app field takes the Sheet's value; a different status waits for the owner
    assert (a.status, a.location, a.company) == ("Applied", "Pune", "Acme Corp")
    [s] = suggestions(session)
    assert (s.field, s.app_value, s.sheet_value) == ("status", "Applied", "Assessment")


def add_local(session, app_id, **fields):
    """An application created in the app."""
    owner = apps(session)["app-1"].owner_id
    session.add(Application(id=app_id, owner_id=owner, status="Applied", **fields))
    session.commit()


@pytest.mark.parametrize("role", ["Backend Engineer", "backend engineer", ""])
def test_a_possible_duplicate_is_created_and_flagged_not_merged(session, role):
    sync_once(session, row(1, "Globex"))
    add_local(session, "local-1", company="Acme Corp", role="Backend Engineer",
              applied_on=D)
    counts, _ = sync_once(session, row(1, "Globex"),
                          row(2, "Acme Corp Pvt Ltd", role=role, applied=D + timedelta(days=3)),
                          now=LATER)
    assert (counts.created, counts.linked, counts.possible) == (1, 0, 1)
    a = apps(session)
    assert a["local-1"].needs_review is False  # the existing application is left alone
    assert (a["app-2"].needs_review, a["app-2"].review_reason) == (
        True, "Possible duplicate of Acme Corp, Backend Engineer")
    act = session.scalars(select(Activity).where(Activity.type == "possible_duplicate")).one()
    assert (act.application_id, act.payload) == ("app-2", {"matches": ["local-1"]})


@pytest.mark.parametrize("change", [
    {"role": "Data Engineer"},  # a different job title
    {"applied": D + timedelta(days=4)},  # outside the 3-day window
    {"company": "Initech"},
])
def test_a_row_that_does_not_match_is_created_unflagged(session, change):
    sync_once(session, row(1, "Globex"))
    add_local(session, "local-1", company="Acme Corp", role="Backend Engineer", applied_on=D)
    fields = {"role": "Backend Engineer", "applied": D, **change}
    company = fields.pop("company", "Acme Corp")
    counts, _ = sync_once(session, row(1, "Globex"), row(2, company, **fields), now=LATER)
    assert (counts.created, counts.possible) == (1, 0)
    assert apps(session)["app-2"].needs_review is False


def test_several_matches_are_never_merged(session):
    sync_once(session, row(1, "Globex"))
    add_local(session, "local-1", company="Acme", role="SDE", job_link="https://jobs.example/9")
    add_local(session, "local-2", company="Acme", role="SDE 1", job_link="https://jobs.example/9")
    counts, _ = sync_once(session, row(1, "Globex"), row(2, "Acme", link="https://jobs.example/9"),
                          now=LATER)
    assert (counts.created, counts.linked, counts.possible) == (1, 0, 1)
    a = apps(session)["app-2"]
    assert a.review_reason == "Possible duplicate of Acme, SDE; Acme, SDE 1"
    act = session.scalars(select(Activity).where(Activity.type == "possible_duplicate")).one()
    assert act.payload == {"matches": ["local-1", "local-2"]}


def test_rows_imported_before_c10_get_a_baseline_from_the_app(session):
    sync_once(session, row(1, location="Pune"))
    session.execute(delete(SheetBaseline))  # as if imported by the older sync
    session.commit()
    edit(session, location="Mumbai")
    sync_once(session, row(1, location="Bengaluru"), now=LATER)
    # the app's value is the baseline, so the Sheet change counts as a change and is applied
    assert apps(session)["app-1"].location == "Bengaluru"
    assert session.scalars(select(SheetBaseline)).one().sheet_values["location"] == "Bengaluru"


def test_a_removed_row_is_kept_and_its_baseline_marked(session):
    sync_once(session, row(1), row(2, "Globex"))
    sync_once(session, row(2, "Globex"), now=LATER)
    assert "app-1" in apps(session)
    base = session.scalars(select(SheetBaseline).where(SheetBaseline.sheet_app_id == "app-1")).one()
    assert base.removed_at == LATER
    sync_once(session, row(1), row(2, "Globex"), now=LATER + timedelta(hours=1))
    assert base.removed_at is None


def test_the_intake_is_idempotent_with_suggestions_and_links(session):
    sync_once(session, row(1, location="Pune"))
    edit(session, location="Mumbai")
    rows = (row(1, location="Bengaluru", notes="Needs review: x", review="Needs Review"),)
    sync_once(session, *rows, now=LATER)
    before, acts = snapshot(session), kinds(session)
    pending = [(s.field, s.sheet_value) for s in suggestions(session)]
    counts, _ = sync_once(session, *rows, now=LATER + timedelta(hours=1))
    assert (counts.created, counts.updated, counts.suggested, counts.linked) == (0, 0, 0, 0)
    assert snapshot(session) == before
    assert kinds(session) == acts
    assert [(s.field, s.sheet_value) for s in suggestions(session)] == pending


def test_a_later_sheet_row_with_an_imported_rows_link_is_linked_to_it(session):
    # Every application is checked, imported ones too (a row re-added to the Sheet, say).
    sync_once(session, row(1, link="https://jobs.example/42"))
    counts, _ = sync_once(session, row(1, link="https://jobs.example/42"),
                          row(2, link="https://jobs.example/42/"), now=LATER)
    assert (counts.created, counts.linked) == (0, 1)
    assert set(apps(session)) == {"app-1"}


def test_an_application_linked_to_two_rows_stays_in_the_sheet_while_one_is(session):
    sync_once(session, row(1, link="https://jobs.example/42"))
    sync_once(session, row(1, link="https://jobs.example/42"),
              row(2, link="https://jobs.example/42"), now=LATER)
    counts, _ = sync_once(session, row(2, link="https://jobs.example/42"),
                          now=LATER + timedelta(hours=1))
    assert counts.removed == 0
    assert apps(session)["app-1"].deleted_in_sheet_at is None
    counts, _ = sync_once(session, row(3, "Globex"), now=LATER + timedelta(hours=2))
    assert counts.removed == 1
    assert apps(session)["app-1"].deleted_in_sheet_at == LATER + timedelta(hours=2)


def test_a_run_lists_what_the_intake_did(make_sync, session_factory, reader):
    ready(session_factory)
    reader.values = sheet(row(1, applied=D, link="https://jobs.example/1"),
                          row(2, applied=D + timedelta(days=1)))
    out = make_sync().run()
    assert {"type": "possible_duplicates", "count": 1} in out["conflicts"]
    reader.values = sheet(row(1, applied=D, link="https://jobs.example/1"),
                          row(2, applied=D + timedelta(days=1)),
                          row(3, link="https://jobs.example/1"))
    out = make_sync().run()
    assert {"type": "linked_rows", "count": 1} in out["conflicts"]
