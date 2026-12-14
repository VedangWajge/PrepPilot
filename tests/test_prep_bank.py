"""Keeps the question bank honest: 10 sections, 20 numbered topics each."""

import re
from pathlib import Path

PREP = Path(__file__).resolve().parent.parent / "prep"
ROW = re.compile(r"^\|\s*(\d+)\s*\|", re.MULTILINE)


def section_files():
    return sorted(p for p in PREP.glob("[0-9][0-9]-*.md"))


def test_ten_sections():
    assert len(section_files()) == 10


def test_each_section_has_twenty_topics():
    for path in section_files():
        numbers = [int(n) for n in ROW.findall(path.read_text(encoding="utf-8"))]
        assert numbers == list(range(1, 21)), f"{path.name}: {numbers}"


def test_index_links_every_section():
    index = (PREP / "README.md").read_text(encoding="utf-8")
    for path in section_files():
        assert f"({path.name})" in index, f"README.md does not link {path.name}"
