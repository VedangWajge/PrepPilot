"""The owner's duplicate rule for a new application (spec 14.4, decided 2026-12-16).

Used by the Sheet intake and by Quick Add, so both treat a new application the same way.
"""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date
from typing import Literal

from app.duplicates import NEAR_DAYS, is_unknown_company, norm, norm_url
from app.models import Application

MatchKind = Literal["duplicate", "possible", "new"]


def find_matches(
    apps: Iterable[Application],
    *,
    company: str,
    role: str | None,
    job_link: str | None,
    applied_on: date | None,
) -> tuple[MatchKind, list[Application]]:
    """Compares a new application with every existing one:
    - the same job link as exactly one application: "duplicate";
    - the same job link as several, or the same company and job title (or a missing title)
      with applied dates within NEAR_DAYS: "possible", with every match;
    - otherwise "new".
    Nothing is merged here: the caller decides what to do with the matches."""
    apps = list(apps)
    url = norm_url(job_link)
    if url:
        same = [a for a in apps if norm_url(a.job_link) == url]
        if len(same) == 1:
            return "duplicate", same
        if same:
            return "possible", same
    if is_unknown_company(company) or applied_on is None:
        return "new", []
    wanted_company, wanted_role = norm(company), norm(role or "")
    near = [
        a for a in apps
        if not is_unknown_company(a.company) and norm(a.company) == wanted_company
        and a.applied_on is not None and abs((a.applied_on - applied_on).days) <= NEAR_DAYS
        and (not wanted_role or not a.role or norm(a.role) == wanted_role)
    ]
    return ("possible", near) if near else ("new", [])


def possible_duplicate_note(found: Iterable[Application]) -> tuple[list[str], str]:
    """The ids of the matches and the review reason that names them."""
    ordered = sorted(found, key=lambda a: a.id)
    listed = "; ".join(f"{a.company}, {a.role or 'no job title'}" for a in ordered)
    return [a.id for a in ordered], f"Possible duplicate of {listed}"
