"""The duplicate rule, against the cases shared with the Apps Script tests."""

import json
from datetime import date
from pathlib import Path

import pytest

from app.duplicates import Listing, duplicate_check, norm, norm_url

VECTORS = json.loads(
    (Path(__file__).resolve().parents[2] / "apps-script" / "tests" / "fixtures"
     / "duplicate-rule.json").read_text(encoding="utf-8")
)


def listing(r: dict) -> Listing:
    applied = date.fromisoformat(r["applied"]) if r["applied"] else None
    return Listing(r["company"], r["role"], r["link"], applied)


@pytest.mark.parametrize("text,expected", VECTORS["norm"])
def test_norm(text, expected):
    assert norm(text) == expected


@pytest.mark.parametrize("url,expected", VECTORS["norm_url"])
def test_norm_url(url, expected):
    assert norm_url(url) == expected


@pytest.mark.parametrize("case", VECTORS["duplicate_check"], ids=lambda c: c["name"])
def test_duplicate_check(case):
    rows = [listing(r) for r in case["rows"]]
    result = duplicate_check(rows, listing(case["candidate"]))
    assert result.kind == case["expect"]["kind"]
    expected = case["expect"]["row"]
    assert (None if result.match is None else rows.index(result.match)) == expected


def test_a_candidate_with_no_date_never_matches_by_date():
    rows = [Listing("Acme Corp", "Backend Engineer", "", date(2026, 12, 15))]
    assert duplicate_check(rows, Listing("Acme Corp", "Backend Engineer", "", None)).kind == "new"
