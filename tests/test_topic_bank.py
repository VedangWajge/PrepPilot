"""Keeps the topic bank honest: 11 sections, 20 numbered topics each."""

import re
from pathlib import Path

TOPICS = Path(__file__).resolve().parent.parent / "interview-prep" / "topics"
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


def test_every_topic_has_answers():
    heading = re.compile(r"^###\s+(\d+)\.", re.MULTILINE)
    for path in section_files():
        text = path.read_text(encoding="utf-8")
        assert "\n## Answers\n" in text, f"{path.name}: no Answers section"
        answers = text.split("\n## Answers\n", 1)[1]
        numbers = [int(n) for n in heading.findall(answers)]
        assert numbers == list(range(1, 21)), f"{path.name}: answer headings {numbers}"
        blocks = re.split(r"^###\s+\d+\..*$", answers, flags=re.MULTILINE)[1:]
        for number, block in enumerate(blocks, start=1):
            assert "**Q:" in block, f"{path.name}: topic {number} has no answered question"


def test_index_links_every_section():
    index = (TOPICS / "README.md").read_text(encoding="utf-8")
    for path in section_files():
        assert f"({path.name})" in index, f"README.md does not link {path.name}"
