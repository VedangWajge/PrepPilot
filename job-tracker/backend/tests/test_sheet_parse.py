from datetime import date

import pytest

from app.sheet_parse import HeaderMismatch, check_headers, parse_sheet, review_reason_from_notes
from tests.sheet_helpers import HEADER, row, serial, sheet

D = date(2026, 12, 1)


def test_the_headers_are_checked_ignoring_case_and_spacing():
    check_headers([h.upper() + "  " for h in HEADER])
    check_headers(HEADER)


def test_a_moved_column_is_refused_and_named():
    moved = list(HEADER)
    moved[8], moved[9] = moved[9], moved[8]  # Status and Resume swapped
    with pytest.raises(HeaderMismatch, match="Column I should be headed 'status'"):
        check_headers(moved)


def test_a_sheet_without_the_new_columns_is_refused():
    with pytest.raises(HeaderMismatch, match="Column R"):
        check_headers(HEADER[:17])


def test_no_values_at_all_is_refused():
    with pytest.raises(HeaderMismatch):
        parse_sheet([])


def test_a_row_is_read_into_typed_fields():
    parsed = parse_sheet(sheet(row(1, "Acme Corp", role="Backend Engineer", applied=D,
                                   last=date(2026, 12, 3), next=date(2026, 12, 8), salary=1200000,
                                   location="Pune", work_mode="Hybrid", link="https://a.example/1",
                                   resume="Backend v3", contact="Pat, recruiter")))
    r = parsed.rows[0]
    assert (r.row_number, r.app_id, r.company, r.role) == (
        2, "app-1", "Acme Corp", "Backend Engineer")
    assert (r.applied_on, r.last_communication_on, r.next_followup_on) == (
        D, date(2026, 12, 3), date(2026, 12, 8))
    assert r.salary == "1200000"
    assert (r.location, r.work_mode, r.job_link) == ("Pune", "Hybrid", "https://a.example/1")
    assert (r.resume_label, r.legacy_contact, r.source) == (
        "Backend v3", "Pat, recruiter", "LinkedIn")


def test_formula_columns_are_never_kept():
    r = parse_sheet(sheet(row(1))).rows[0]
    assert "FORMULA-FLAG" not in repr(r)  # Q
    assert 34 not in r.__dict__.values()  # N


def test_old_status_names_show_as_the_new_ones():
    names = ["Referral Asked", "Online Assessment", "Interview", "Applied", "Ghosted"]
    rows = [row(i + 1, f"Co {i}", status=s) for i, s in enumerate(names)]
    got = [r.status for r in parse_sheet(sheet(*rows)).rows]
    assert got == ["Referral Requested", "Assessment", "Interview Scheduled", "Applied", "Ghosted"]


def test_an_unknown_status_is_kept_as_it_is():
    assert parse_sheet(sheet(row(1, status="Maybe Later"))).rows[0].status == "Maybe Later"


def test_blank_rows_and_formula_only_rows_are_skipped():
    blank = [""] * 19
    formula_only = [5] + [""] * 12 + [34]  # a short row: A and N only
    parsed = parse_sheet(sheet(row(1), blank, formula_only, row(4, "Globex")))
    assert [r.company for r in parsed.rows] == ["Acme Corp", "Globex"]
    assert parsed.without_app_id == []


def test_rows_without_an_app_id_are_listed_by_row_number():
    parsed = parse_sheet(sheet(row(1), row(2, "Globex", app_id=""), row(3, "Initech", app_id="  ")))
    assert [r.company for r in parsed.rows] == ["Acme Corp"]
    assert parsed.without_app_id == [3, 4]


def test_short_rows_are_padded_because_the_api_trims_trailing_blanks():
    short = row(1)[:9]  # ends at Status
    short.extend([])
    parsed = parse_sheet(sheet(short))
    assert parsed.rows == [] and parsed.without_app_id == [2]
    full_but_trimmed = row(1)
    while full_but_trimmed and full_but_trimmed[-1] == "":
        full_but_trimmed.pop()
    assert parse_sheet(sheet(full_but_trimmed)).rows[0].needs_review is False


def test_text_dates_are_understood_and_garbage_is_reported():
    r1 = row(1)
    r1[7] = "11-Nov-26"
    r2 = row(2, "Globex")
    r2[7] = "next Tuesday"
    parsed = parse_sheet(sheet(r1, r2))
    assert parsed.rows[0].applied_on == date(2026, 11, 11)
    assert parsed.rows[1].applied_on is None
    assert parsed.warnings == [{"type": "unreadable_date", "row": 3, "column": "H"}]


def test_serial_dates_match_the_sheets_calendar():
    assert serial(date(2026, 11, 11)) == 46337
    r = row(1)
    r[7] = 46337.0
    assert parse_sheet(sheet(r)).rows[0].applied_on == date(2026, 11, 11)


def test_needs_review_is_read_with_its_latest_reason():
    notes = ("[auto 11-Nov-26] Needs review: job title missing; Called Pat; "
             "[auto 12-Dec-26] Needs review: Possible duplicate: Indeed confirmation")
    r = parse_sheet(sheet(row(1, review="Needs Review", notes=notes))).rows[0]
    assert r.needs_review is True
    assert r.review_reason == "Possible duplicate: Indeed confirmation"


def test_a_cleared_review_has_no_reason():
    notes = "[auto 11-Nov-26] Needs review: job title missing"
    r = parse_sheet(sheet(row(1, review="", notes=notes))).rows[0]
    assert r.needs_review is False and r.review_reason is None


def test_review_reason_from_notes():
    assert review_reason_from_notes(None) is None
    assert review_reason_from_notes("just my own note") is None
    assert review_reason_from_notes("[auto 1-Jan-26] Needs review: x; [auto 2-Jan-26] Offer") == "x"
