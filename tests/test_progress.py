from pathlib import Path

import pytest

from scripts.progress import (
    ROOT,
    TRACKERS,
    bar,
    parse,
    parse_sections,
    render,
    update_readme,
)

SAMPLE = """# Tracker

**Status:** Working on module 1

- [x] done one
- [X] done two
  - [ ] nested open
* [ ] star bullet open
Not a task: [ ] no bullet
"""


def test_parse_counts_checkboxes_and_status():
    assert parse(SAMPLE) == (2, 4, "Working on module 1")


def test_parse_without_status_or_tasks():
    assert parse("nothing here") == (0, 0, "No status set")


def test_bar_scales_and_handles_empty():
    assert bar(0, 0) == "░" * 20
    assert bar(10, 20) == "█" * 10 + "░" * 10
    assert bar(20, 20) == "█" * 20


def test_render_contains_counts_and_link():
    text = render("interview-prep", 5, 20, "On track")
    assert "5/20 tasks (25%)" in text
    assert "Status: On track" in text
    assert "progress/interview-prep.md" in text


SECTIONED = """# T
**Status:** go

## Setup
- [x] a
- [ ] b

## Topics
### 1. Python
- [x] study
- [x] practise

### 2. SQL <- in progress
- [x] study
- [ ] practise
"""


def test_parse_sections_counts_per_heading():
    assert parse_sections(SECTIONED) == [
        ("Setup", 1, 2, False),
        ("1. Python", 2, 2, False),
        ("2. SQL", 1, 2, True),
    ]


def test_render_includes_breakdown_table():
    text = render("interview-prep", 4, 6, "go", parse_sections(SECTIONED))
    assert "Breakdown by section" in text
    assert "| 1. Python | done |" in text
    assert "| 2. SQL (in progress) | 1/2 |" in text


def test_update_readme_replaces_only_its_block():
    readme = (
        "intro\n"
        "<!-- progress:interview-prep:start -->\nold\n<!-- progress:interview-prep:end -->\n"
        "<!-- progress:job-automation:start -->\nkeep\n<!-- progress:job-automation:end -->\n"
    )
    out = update_readme(readme, "interview-prep", "NEW \\1 BLOCK")
    assert "NEW \\1 BLOCK" in out
    assert "old" not in out
    assert "keep" in out


def test_update_readme_requires_markers():
    with pytest.raises(ValueError):
        update_readme("no markers", "interview-prep", "x")


@pytest.mark.parametrize("name", sorted(TRACKERS))
def test_real_trackers_and_readme_markers(name):
    tracker = Path(ROOT) / "progress" / f"{name}.md"
    done, total, _ = parse(tracker.read_text(encoding="utf-8"))
    assert total > 0 and 0 <= done <= total
    readme = (Path(ROOT) / "README.md").read_text(encoding="utf-8")
    assert f"<!-- progress:{name}:start -->" in readme
    assert f"<!-- progress:{name}:end -->" in readme
