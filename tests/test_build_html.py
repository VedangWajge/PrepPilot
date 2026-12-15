"""The study pages are generated from the markdown banks; keep them in sync."""

from pathlib import Path

import pytest

from scripts import build_html

ROOT = Path(__file__).resolve().parent.parent


@pytest.mark.parametrize("page", build_html.PAGES, ids=lambda p: p["out"])
def test_page_has_one_tab_per_section(page):
    out = build_html.build_page(page)
    sections = list((ROOT / page["folder"]).glob("[0-9][0-9]-*.md"))
    assert out.count('class="tab"') == len(sections) + 1  # plus the overview tab
    assert out.count("<section ") == len(sections) + 1


@pytest.mark.parametrize("page", build_html.PAGES, ids=lambda p: p["out"])
def test_every_topic_becomes_a_card(page):
    out = build_html.build_page(page)
    sections = list((ROOT / page["folder"]).glob("[0-9][0-9]-*.md"))
    assert out.count('<article class="card"') == 20 * len(sections)


def test_topics_page_shows_answers():
    page = next(p for p in build_html.PAGES if p["out"].endswith("topics.html"))
    out = build_html.build_page(page)
    assert out.count('<details class="qa">') >= 250  # at least one per topic (220)
    assert "<pre><code>" in out  # code blocks render
    assert "**Q:" not in out  # no raw markdown left behind


def test_parse_answers_groups_by_topic():
    lines = [
        "### 1. First",
        "**Q: Why?**",
        "Because.",
        "```python",
        "### 2. not a heading inside a fence",
        "```",
        "### 2. Second",
        "**Q: How?**",
        "Like this.",
    ]
    result = build_html.parse_answers(lines, "s01")
    assert set(result) == {"s01:1", "s01:2"}
    assert result["s01:1"][0][0] == "Why?"
    assert "<pre><code>" in result["s01:1"][0][1]


def test_inline_markdown_is_escaped_and_converted():
    assert build_html.inline("`a < b` and **bold**") == "<code>a &lt; b</code> and <b>bold</b>"
    assert build_html.inline("[x](y.md)") == "x"


def test_questions_split_into_bullets():
    out = build_html.questions("What is X? Why Y? Explain Z.")
    assert out.count("<li>") == 3
