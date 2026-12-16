"""Turns the values read from Sheet1 (columns A to S) into typed rows. No Google, no database.

The Sheet is the source of truth for columns B to P and R to S. Formula columns A, N and Q are
never read into a row. Old status names are shown under their new names (spec R8); nothing is
ever written back to the Sheet from here.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

SHEET_EPOCH = date(1899, 12, 30)  # day 0 of Google Sheets serial dates
LAST_COLUMN = 19  # S

# 1-based column number -> the header the sync relies on (compared ignoring case and spaces).
REQUIRED_HEADERS = {
    2: "company", 3: "role", 7: "job link", 8: "date applied", 9: "status",
    16: "notes", 18: "app id", 19: "review",
}
COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRS"

LEGACY_STATUS = {
    "Referral Asked": "Referral Requested",
    "Online Assessment": "Assessment",
    "Interview": "Interview Scheduled",
}
DATE_FORMATS = ("%d-%b-%y", "%d-%b-%Y", "%Y-%m-%d", "%d/%m/%Y")
_REVIEW_NOTE = re.compile(r"\[auto [^\]]*\] Needs review: (.*?)(?=; \[auto |$)", re.DOTALL)


class HeaderMismatch(Exception):
    """The Sheet's columns are not where the sync expects them."""


@dataclass(frozen=True)
class SheetRow:
    row_number: int
    app_id: str | None
    company: str
    role: str | None
    location: str | None
    work_mode: str | None
    source: str | None
    job_link: str | None
    applied_on: date | None
    status: str | None
    resume_label: str | None
    legacy_contact: str | None
    last_communication_on: date | None
    next_followup_on: date | None
    salary: str | None
    sheet_notes: str | None
    needs_review: bool
    review_reason: str | None


@dataclass
class ParsedSheet:
    rows: list[SheetRow] = field(default_factory=list)
    without_app_id: list[int] = field(default_factory=list)
    warnings: list[dict[str, Any]] = field(default_factory=list)


def check_headers(header: list[Any]) -> None:
    for column, expected in REQUIRED_HEADERS.items():
        got = header[column - 1] if column - 1 < len(header) else ""
        if " ".join(str(got).lower().split()) != expected:
            raise HeaderMismatch(
                f"Column {COLUMN_LETTERS[column - 1]} should be headed '{expected}' but is "
                f"'{got}'. The columns may have moved; nothing was synced."
            )


def review_reasons(notes: str | None) -> list[str]:
    """Every 'Needs review: <reason>' note the script appended, oldest first."""
    if not notes:
        return []
    return [r.strip() for r in _REVIEW_NOTE.findall(notes) if r.strip()]


def review_reason_from_notes(notes: str | None) -> str | None:
    """The latest 'Needs review: <reason>' note the script appended, if any."""
    found = review_reasons(notes)
    return found[-1] if found else None


def _text(cell: Any) -> str | None:
    if cell is None or isinstance(cell, bool):
        return None
    if isinstance(cell, float) and cell.is_integer():
        cell = int(cell)
    text = str(cell).strip()
    return text or None


def _date(cell: Any, row: int, column: int, warnings: list[dict[str, Any]]) -> date | None:
    if cell is None or cell == "":
        return None
    if isinstance(cell, (int, float)) and not isinstance(cell, bool):
        if 1 <= cell <= 200_000:
            return SHEET_EPOCH + timedelta(days=int(cell))
    elif isinstance(cell, str):
        for fmt in DATE_FORMATS:
            try:
                return datetime.strptime(cell.strip(), fmt).date()
            except ValueError:
                continue
    warnings.append({"type": "unreadable_date", "row": row, "column": COLUMN_LETTERS[column - 1]})
    return None


def parse_sheet(values: list[list[Any]]) -> ParsedSheet:
    """`values` is the Sheet1!A:S read, header row first. Raises HeaderMismatch."""
    if not values:
        raise HeaderMismatch("The Sheet returned no header row; nothing was synced.")
    check_headers(values[0])
    parsed = ParsedSheet()
    for index, raw in enumerate(values[1:], start=2):
        cells = list(raw) + [None] * (LAST_COLUMN - len(raw))  # the API trims trailing blanks
        company = _text(cells[1])
        if company is None:
            continue  # a blank row, or one that holds only formulas
        app_id = _text(cells[17])
        if app_id is None:
            parsed.without_app_id.append(index)
            continue
        status = _text(cells[8])
        notes = _text(cells[15])
        needs_review = str(cells[18] or "").strip().lower() == "needs review"
        parsed.rows.append(SheetRow(
            row_number=index,
            app_id=app_id,
            company=company,
            role=_text(cells[2]),
            location=_text(cells[3]),
            work_mode=_text(cells[4]),
            source=_text(cells[5]),
            job_link=_text(cells[6]),
            applied_on=_date(cells[7], index, 8, parsed.warnings),
            status=LEGACY_STATUS.get(status, status) if status else None,
            resume_label=_text(cells[9]),
            legacy_contact=_text(cells[10]),
            last_communication_on=_date(cells[11], index, 12, parsed.warnings),
            next_followup_on=_date(cells[12], index, 13, parsed.warnings),
            salary=_text(cells[14]),
            sheet_notes=notes,
            needs_review=needs_review,
            review_reason=review_reason_from_notes(notes) if needs_review else None,
        ))
    return parsed
