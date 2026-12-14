"""Build the two study pages from the markdown banks.

    python scripts/build_html.py

topics/*.md -> topics.html  (software topics, one tab per section)
prep/*.md   -> prep.html    (experience-based prep, one tab per section)

Each page is one self-contained file: tabs, search, a "done" checkbox per topic
(saved in the browser), progress counts and dark mode.
"""

from __future__ import annotations

import html
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

PAGES = [
    {
        "out": "topics.html",
        "folder": "topics",
        "title": "Software topics: interview prep",
        "intro": "Pure software topics. Tick a topic when you can explain it aloud.",
    },
    {
        "out": "prep.html",
        "folder": "prep",
        "title": "Experience-based interview prep",
        "intro": "Sections an interviewer may pick from the resume. Tick a topic when you are ready.",
    },
]

SECTION_FILE = re.compile(r"^\d\d-.*\.md$")
ROW = re.compile(r"^\|\s*\d+\s*\|")
SENTENCE_SPLIT = re.compile(r"(?<=[?.])\s+(?=[A-Z`])")


# ---------- inline and block markdown (small subset) ----------

def inline(text: str) -> str:
    text = html.escape(text, quote=False)
    text = re.sub(r"`([^`]+)`", r"<code>\1</code>", text)
    text = re.sub(r"\*\*([^*]+)\*\*", r"<b>\1</b>", text)
    text = re.sub(r"(?<![*\w])\*([^*]+)\*(?![*\w])", r"<i>\1</i>", text)
    # Links to sibling .md files make no sense inside one page: keep the text only.
    text = re.sub(r"\[([^\]]+)\]\(([^)]+\.md)\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<a href="\2">\1</a>', text)
    return text


def split_row(line: str) -> list[str]:
    cells = line.strip().strip("|").split("|")
    return [c.strip() for c in cells]


def questions(cell: str) -> str:
    parts = [p.strip() for p in SENTENCE_SPLIT.split(cell) if p.strip()]
    return "<ul>" + "".join(f"<li>{inline(p)}</li>" for p in parts) + "</ul>"


def qa_block(pairs: list[tuple[str, str]]) -> str:
    items = "".join(
        f'<details class="qa"><summary>{inline(q)}</summary><div class="ans">{a}</div></details>'
        for q, a in pairs
    )
    return f'<div class="blk"><h4>Questions and answers</h4>{items}</div>'


def topic_card(
    key: str,
    header: list[str],
    cells: list[str],
    qa: list[tuple[str, str]] | None = None,
) -> str:
    number, name = cells[0], cells[1]
    blocks = []
    for label, value in zip(header[2:], cells[2:], strict=True):
        if "question" in label.lower():
            blocks.append(qa_block(qa) if qa else
                          f'<div class="blk"><h4>{html.escape(label)}</h4>{questions(value)}</div>')
        else:
            blocks.append(f'<div class="blk"><h4>{html.escape(label)}</h4><p>{inline(value)}</p></div>')
    return (
        f'<article class="card" data-key="{key}">'
        f'<label class="head"><input type="checkbox" class="done" data-key="{key}">'
        f'<span class="num">{number}</span><span class="name">{inline(name)}</span></label>'
        f'<div class="body">{"".join(blocks)}</div></article>'
    )


def render_block(
    lines: list[str],
    tab_id: str,
    *,
    skip_index_table: bool = False,
    answers: dict[str, list[tuple[str, str]]] | None = None,
) -> str:
    """Render markdown lines. Topic tables become cards."""
    answers = answers or {}
    out: list[str] = []
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
        elif line.startswith("```"):
            code = []
            i += 1
            while i < len(lines) and not lines[i].startswith("```"):
                code.append(lines[i])
                i += 1
            i += 1  # closing fence
            out.append("<pre><code>" + html.escape("\n".join(code), quote=False) + "</code></pre>")
        elif line.startswith("|"):
            table = []
            while i < len(lines) and lines[i].startswith("|"):
                table.append(lines[i])
                i += 1
            header = split_row(table[0])
            rows = [r for r in table[2:]]
            if skip_index_table and any(".md)" in r for r in rows):
                continue  # index of section files: the tabs replace it
            if len(table) > 2 and ROW.match(table[2]):
                cards = []
                for r in rows:
                    cells = split_row(r)
                    if len(cells) == len(header):
                        key = f"{tab_id}:{cells[0]}"
                        cards.append(topic_card(key, header, cells, answers.get(key)))
                out.append('<div class="cards">' + "".join(cards) + "</div>")
            else:
                head = "".join(f"<th>{inline(h)}</th>" for h in header)
                body = "".join(
                    "<tr>" + "".join(f"<td>{inline(c)}</td>" for c in split_row(r)) + "</tr>"
                    for r in rows
                )
                out.append(f'<div class="tbl"><table><tr>{head}</tr>{body}</table></div>')
        elif re.match(r"^#{2,4}\s", line):
            level = len(line) - len(line.lstrip("#"))
            out.append(f"<h{level + 1}>{inline(line[level:].strip())}</h{level + 1}>")
            i += 1
        elif line.startswith(">"):
            quote = []
            while i < len(lines) and lines[i].startswith(">"):
                quote.append(lines[i].lstrip("> ").strip())
                i += 1
            out.append(f"<blockquote>{inline(' '.join(quote))}</blockquote>")
        elif re.match(r"^\s*([-*]|\d+\.)\s", line):
            ordered = bool(re.match(r"^\s*\d+\.", line))
            items = []
            while i < len(lines) and re.match(r"^\s*([-*]|\d+\.)\s", lines[i]):
                items.append(re.sub(r"^\s*([-*]|\d+\.)\s+", "", lines[i]))
                i += 1
            tag = "ol" if ordered else "ul"
            out.append(f"<{tag}>" + "".join(f"<li>{inline(t)}</li>" for t in items) + f"</{tag}>")
        else:
            para = []
            while i < len(lines) and lines[i].strip() and not re.match(
                r"^(\||#|>|```|\s*([-*]|\d+\.)\s)", lines[i]
            ):
                para.append(lines[i].strip())
                i += 1
            if not para:  # a line the rules above do not recognise: do not loop forever
                para.append(lines[i].strip())
                i += 1
            out.append(f"<p>{inline(' '.join(para))}</p>")
    return "\n".join(out)


# ---------- answers ----------

ANSWERS_HEADING = "## Answers"
TOPIC_HEADING = re.compile(r"^###\s+(\d+)\.")
QUESTION_LINE = re.compile(r"^\*\*Q:\s*(.*?)\*\*\s*$")


def split_answers(lines: list[str]) -> tuple[list[str], list[str]]:
    """Split a section file into (table and intro lines, answers lines)."""
    for idx, line in enumerate(lines):
        if line.strip() == ANSWERS_HEADING:
            return lines[:idx], lines[idx + 1 :]
    return lines, []


def parse_answers(lines: list[str], tab_id: str) -> dict[str, list[tuple[str, str]]]:
    """Return {"s01:3": [(question, answer_html), ...]} from the Answers section."""
    result: dict[str, list[tuple[str, str]]] = {}
    topic: str | None = None
    question: str | None = None
    body: list[str] = []
    in_fence = False

    def flush() -> None:
        if topic and question is not None:
            answer = render_block(body, tab_id)
            result.setdefault(f"{tab_id}:{topic}", []).append((question, answer))

    for line in lines:
        if line.startswith("```"):
            in_fence = not in_fence
        heading = None if in_fence else TOPIC_HEADING.match(line)
        asked = None if in_fence else QUESTION_LINE.match(line)
        if heading:
            flush()
            topic, question, body = heading.group(1), None, []
        elif asked:
            flush()
            question, body = asked.group(1), []
        elif question is not None:
            body.append(line)
    flush()
    return result


# ---------- page assembly ----------

def load_sections(folder: Path) -> list[dict]:
    sections = []
    for path in sorted(folder.glob("*.md")):
        if not SECTION_FILE.match(path.name):
            continue
        lines = path.read_text(encoding="utf-8").splitlines()
        title = re.sub(r"^#\s*", "", lines[0]).strip()
        tab_id = f"s{path.stem[:2]}"
        main_lines, answer_lines = split_answers(lines[1:])
        answers = parse_answers(answer_lines, tab_id)
        sections.append(
            {
                "id": tab_id,
                "title": title,
                "short": re.sub(r"^\d+\.\s*", "", title).split(":")[0].strip(),
                "html": render_block(main_lines, tab_id, answers=answers),
            }
        )
    return sections


def load_overview(folder: Path) -> dict | None:
    readme = folder / "README.md"
    if not readme.exists():
        return None
    lines = readme.read_text(encoding="utf-8").splitlines()
    return {
        "id": "overview",
        "title": re.sub(r"^#\s*", "", lines[0]).strip(),
        "short": "Overview",
        "html": render_block(lines[1:], "overview", skip_index_table=True),
    }


CSS = """
:root{--bg:#f7f7f9;--fg:#1d1d22;--mut:#666;--card:#fff;--bd:#e2e2e8;--acc:#3b5bdb;--ok:#2b8a3e;--code:#eef0f5}
:root.dark{--bg:#14151a;--fg:#e8e8ec;--mut:#9a9aa5;--card:#1d1f27;--bd:#2c2f3a;--acc:#8ea2ff;--ok:#69db7c;--code:#262a36}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 system-ui,Segoe UI,sans-serif}
header{position:sticky;top:0;z-index:5;background:var(--card);border-bottom:1px solid var(--bd);padding:.7rem 1rem}
h1{font-size:1.2rem;margin:0 0 .15rem}
.sub{color:var(--mut);font-size:.9rem;margin:0 0 .5rem}
.bar{display:flex;gap:.5rem;flex-wrap:wrap;align-items:center}
.bar input[type=search]{flex:1;min-width:180px;padding:.4rem .6rem;border:1px solid var(--bd);border-radius:6px;background:var(--bg);color:var(--fg)}
button{padding:.35rem .7rem;border:1px solid var(--bd);border-radius:6px;background:var(--bg);color:var(--fg);cursor:pointer}
.tabs{display:flex;gap:.3rem;overflow-x:auto;padding:.5rem 0 0}
.tab{white-space:nowrap;border-radius:6px 6px 0 0;border-bottom:2px solid transparent}
.tab.on{border-bottom-color:var(--acc);color:var(--acc);font-weight:600}
.tab .c{color:var(--mut);font-size:.75rem;margin-left:.3rem}
main{max-width:980px;margin:0 auto;padding:1rem}
section{display:none}section.on{display:block}
section>h2{font-size:1.4rem}
.cards{display:grid;gap:.7rem}
.card{background:var(--card);border:1px solid var(--bd);border-radius:8px}
.card.checked{border-color:var(--ok)}
.head{display:flex;gap:.6rem;align-items:center;padding:.6rem .8rem;cursor:pointer;font-weight:600}
.num{color:var(--mut);min-width:1.6rem}
.card.checked .name{text-decoration:line-through;color:var(--mut)}
.body{padding:0 .9rem .7rem 2.9rem}
.blk h4{margin:.5rem 0 .1rem;font-size:.78rem;text-transform:uppercase;letter-spacing:.05em;color:var(--mut)}
.blk p,.blk ul{margin:.1rem 0}
.blk ul{padding-left:1.1rem}
code{background:var(--code);padding:.05rem .3rem;border-radius:4px;font-size:.88em}
blockquote{margin:1rem 0;padding:.4rem .9rem;border-left:3px solid var(--acc);background:var(--card)}
.tbl{overflow-x:auto}table{border-collapse:collapse;width:100%;background:var(--card)}
th,td{border:1px solid var(--bd);padding:.4rem .6rem;text-align:left;vertical-align:top}
details.qa{margin:.25rem 0;border:1px solid var(--bd);border-radius:6px;background:var(--bg)}
details.qa summary{cursor:pointer;padding:.35rem .6rem;font-weight:500}
details.qa[open] summary{border-bottom:1px solid var(--bd)}
.ans{padding:.4rem .8rem}
.ans p{margin:.3rem 0}
pre{background:var(--code);padding:.6rem .8rem;border-radius:6px;overflow-x:auto;margin:.4rem 0}
pre code{background:none;padding:0}
.hide{display:none}
@media(max-width:600px){.body{padding-left:.9rem}}
"""

JS = """
const KEY = "preppilot:" + location.pathname.split("/").pop();
const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
const tabs = [...document.querySelectorAll(".tab")];
const secs = [...document.querySelectorAll("main section")];
function show(id){
  tabs.forEach(t => t.classList.toggle("on", t.dataset.id === id));
  secs.forEach(s => s.classList.toggle("on", s.id === id));
  history.replaceState(null, "", "#" + id);
}
tabs.forEach(t => t.addEventListener("click", () => show(t.dataset.id)));
function counts(){
  let all = 0, done = 0;
  secs.forEach(s => {
    const boxes = [...s.querySelectorAll(".done")];
    const d = boxes.filter(b => b.checked).length;
    const tab = document.querySelector('.tab[data-id="' + s.id + '"] .c');
    if (tab && boxes.length) tab.textContent = d + "/" + boxes.length;
    all += boxes.length; done += d;
  });
  document.getElementById("total").textContent = done + " / " + all + " topics done";
}
document.querySelectorAll(".done").forEach(b => {
  b.checked = !!saved[b.dataset.key];
  b.closest(".card").classList.toggle("checked", b.checked);
  b.addEventListener("change", () => {
    saved[b.dataset.key] = b.checked;
    b.closest(".card").classList.toggle("checked", b.checked);
    localStorage.setItem(KEY, JSON.stringify(saved));
    counts();
  });
});
document.getElementById("q").addEventListener("input", e => {
  const q = e.target.value.toLowerCase();
  document.querySelectorAll(".card").forEach(c => c.classList.toggle("hide", q && !c.textContent.toLowerCase().includes(q)));
  if (q) secs.forEach(s => s.classList.add("on")); else show((tabs.find(t => t.classList.contains("on")) || tabs[0]).dataset.id);
});
document.getElementById("theme").addEventListener("click", () => {
  const dark = document.documentElement.classList.toggle("dark");
  localStorage.setItem("preppilot:theme", dark ? "dark" : "light");
});
if (localStorage.getItem("preppilot:theme") === "dark") document.documentElement.classList.add("dark");
document.getElementById("reset").addEventListener("click", () => {
  if (confirm("Clear all ticks on this page?")) { localStorage.removeItem(KEY); location.reload(); }
});
counts();
show((location.hash.slice(1) && document.getElementById(location.hash.slice(1))) ? location.hash.slice(1) : tabs[0].dataset.id);
"""


def build_page(page: dict) -> str:
    folder = ROOT / page["folder"]
    tabs = []
    overview = load_overview(folder)
    if overview:
        tabs.append(overview)
    tabs.extend(load_sections(folder))

    tab_buttons = "".join(
        f'<button class="tab" data-id="{t["id"]}">{html.escape(t["short"])}<span class="c"></span></button>'
        for t in tabs
    )
    sections = "".join(
        f'<section id="{t["id"]}"><h2>{inline(t["title"])}</h2>{t["html"]}</section>' for t in tabs
    )
    return (
        "<!DOCTYPE html>\n"
        '<html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f"<title>{html.escape(page['title'])}</title>"
        f"<style>{CSS}</style></head><body>"
        f"<header><h1>{html.escape(page['title'])}</h1>"
        f'<p class="sub">{html.escape(page["intro"])} <span id="total"></span> '
        "(Generated from the markdown files by scripts/build_html.py. Do not edit by hand.)</p>"
        '<div class="bar"><input id="q" type="search" placeholder="Search topics and questions">'
        '<button id="theme">Dark / light</button><button id="reset">Reset ticks</button></div>'
        f'<nav class="tabs">{tab_buttons}</nav></header>'
        f"<main>{sections}</main>"
        f"<script>{JS}</script></body></html>\n"
    )


def main() -> None:
    for page in PAGES:
        target = ROOT / page["out"]
        target.write_text(build_page(page), encoding="utf-8", newline="\n")
        print(f"wrote {target.name}")


if __name__ == "__main__":
    main()
