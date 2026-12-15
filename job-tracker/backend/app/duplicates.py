"""The shared duplicate rule (spec 6.4, Q8). A Python copy of `duplicateCheck` in
apps-script/Code.js; both are tested against apps-script/tests/fixtures/duplicate-rule.json.

Checked in order, the first match decides:
  1. the same job URL                                             -> duplicate
  2. the same company and title (both present), within 3 days     -> duplicate
  3. a title missing on either side, same company, within 3 days  -> possible (any source)
  4. anything else                                                -> new
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from typing import Literal

NEAR_DAYS = 3

# re.ASCII so that \b means what it means in JavaScript, and the two copies agree.
_COMPANY_NOISE = re.compile(
    r"\b(private|pvt|ltd|limited|inc|llp|technologies|technology|solutions)\b", re.ASCII
)
_NOT_ALNUM = re.compile(r"[^a-z0-9]")
_SCHEME = re.compile(r"^https?://")
_WWW = re.compile(r"^www\.")
_QUERY_OR_FRAGMENT = re.compile(r"[?#].*$")
_TRAILING_SLASHES = re.compile(r"/+$")


def norm(text: object) -> str:
    """A company or title reduced for comparison: lower case, no company suffixes or punctuation."""
    return _NOT_ALNUM.sub("", _COMPANY_NOISE.sub("", str(text).lower()))


def is_unknown_company(company: object) -> bool:
    """True for the "(Company not in email – <source>)" placeholder older versions wrote."""
    return norm(company).startswith("companynotinemail")


def norm_url(url: object) -> str:
    """A job URL without scheme, www, query, fragment or trailing slash, lower case. '' if none."""
    s = str(url or "").strip().lower()
    if not s:
        return ""
    s = _SCHEME.sub("", s)
    s = _WWW.sub("", s)
    s = _QUERY_OR_FRAGMENT.sub("", s)
    return _TRAILING_SLASHES.sub("", s)


@dataclass(frozen=True)
class Listing:
    """What the rule looks at in an application, whether it is a Sheet row or a new candidate."""

    company: str
    role: str | None
    link: str | None
    applied: date | None
    key: object = None  # whatever the caller wants back, for example an App ID


@dataclass(frozen=True)
class DuplicateResult:
    kind: Literal["duplicate", "possible", "new"]
    match: Listing | None


def duplicate_check(existing: Sequence[Listing], candidate: Listing) -> DuplicateResult:
    url = norm_url(candidate.link)
    if url:
        for row in existing:
            if norm_url(row.link) == url:
                return DuplicateResult("duplicate", row)
    if is_unknown_company(candidate.company):
        return DuplicateResult("new", None)
    company = norm(candidate.company)
    near = [
        row
        for row in existing
        if not is_unknown_company(row.company)
        and norm(row.company) == company
        and row.applied is not None
        and candidate.applied is not None
        and abs((row.applied - candidate.applied).days) <= NEAR_DAYS
    ]
    for row in near:
        if row.role and candidate.role and norm(row.role) == norm(candidate.role):
            return DuplicateResult("duplicate", row)
    for row in near:
        if not row.role or not candidate.role:
            return DuplicateResult("possible", row)
    return DuplicateResult("new", None)
