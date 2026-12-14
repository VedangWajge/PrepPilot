"""Keeps the topic bank honest: 11 sections, 20 numbered topics each."""

import re
from pathlib import Path

TOPICS = Path(__file__).resolve().parent.parent / "topics"
ROW = re.compile(r"^\|\s*(\d+)\s*\|", re.MULTILINE)


def section_files():
    return sorted(TOPICS.glob("[0-9][0-9]-*.md"))


def test_eleven_sections():
    assert len(section_files()) == 11


def test_each_section_has_twenty_topics():
    for path in section_files():
        numbers = [int(n) for n in ROW.findall(path.read_text(encoding="utf-8"))]
        assert numbers == list(range(1, 21)), f"{path.name}: {numbers}"


def test_each_row_has_four_columns():
    for path in section_files():
        for line in path.read_text(encoding="utf-8").splitlines():
            if ROW.match(line):
                assert line.count("|") == 5, f"{path.name}: {line[:40]}"


def test_index_links_every_section():
    index = (TOPICS / "README.md").read_text(encoding="utf-8")
    for path in section_files():
        assert f"({path.name})" in index, f"README.md does not link {path.name}"
