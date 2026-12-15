"""Builders for Sheet values, shaped like the Sheets API's UNFORMATTED_VALUE read of A:S."""

from __future__ import annotations

from datetime import date

HEADER = ["#", "Company", "Role", "Location", "Work Mode", "Source", "Job Link", "Date Applied",
          "Status", "Resume Version", "Contact / Recruiter", "Last Contact", "Next Follow-up",
          "Days Since Applied", "Salary / CTC", "Notes", "Follow-up?", "App ID", "Review"]


def serial(d: date) -> int:
    return (d - date(1899, 12, 30)).days


def row(n: int = 1, company: str = "Acme Corp", **f) -> list:
    """One Sheet row. Formula columns A, N and Q hold values the sync must never keep."""
    cells: list = [""] * 19
    cells[0] = n  # A: a formula, read back as a number
    cells[1] = company
    cells[2] = f.get("role", "Backend Engineer")
    cells[3] = f.get("location", "")
    cells[4] = f.get("work_mode", "")
    cells[5] = f.get("source", "LinkedIn")
    cells[6] = f.get("link", "")
    cells[7] = serial(f["applied"]) if f.get("applied") else ""
    cells[8] = f.get("status", "Applied")
    cells[9] = f.get("resume", "")
    cells[10] = f.get("contact", "")
    cells[11] = serial(f["last"]) if f.get("last") else ""
    cells[12] = serial(f["next"]) if f.get("next") else ""
    cells[13] = 34  # N: a formula
    cells[14] = f.get("salary", "")
    cells[15] = f.get("notes", "")
    cells[16] = "FORMULA-FLAG"  # Q: a formula
    cells[17] = f.get("app_id", f"app-{n}")
    cells[18] = f.get("review", "")
    return cells


def sheet(*rows: list, header: list | None = None) -> list[list]:
    return [header or HEADER, *rows]
