"""Count checkbox progress in a tracker file and sync it into the README.

Usage: python scripts/progress.py interview-prep
       python scripts/progress.py job-automation

A tracker is progress/<name>.md. Every `- [ ]` / `- [x]` line counts as one task, and an
optional `**Status:** ...` line is copied into the README. The README block sits between
`<!-- progress:<name>:start -->` and `<!-- progress:<name>:end -->`.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

TRACKERS = {
    "interview-prep": "Interview prep",
    "job-automation": "Job application automation",
}

CHECKBOX = re.compile(r"^\s*[-*]\s+\[([ xX])\]", re.MULTILINE)
STATUS = re.compile(r"^\*\*Status:\*\*\s*(.+)$", re.MULTILINE)


def parse(text: str) -> tuple[int, int, str]:
    """Return (done, total, status) for a tracker's markdown text."""
    boxes = CHECKBOX.findall(text)
    done = sum(1 for box in boxes if box.lower() == "x")
    match = STATUS.search(text)
    return done, len(boxes), match.group(1).strip() if match else "No status set"


def bar(done: int, total: int, width: int = 20) -> str:
    filled = round(width * done / total) if total else 0
    return "█" * filled + "░" * (width - filled)


def render(name: str, done: int, total: int, status: str) -> str:
    percent = round(100 * done / total) if total else 0
    return (
        f"**{TRACKERS[name]}**: {done}/{total} tasks ({percent}%)  \n"
        f"`{bar(done, total)}`  \n"
        f"Status: {status}  \n"
        f"[Open tracker](progress/{name}.md)"
    )


def update_readme(readme: str, name: str, block: str) -> str:
    start = f"<!-- progress:{name}:start -->"
    end = f"<!-- progress:{name}:end -->"
    pattern = re.compile(re.escape(start) + r".*?" + re.escape(end), re.DOTALL)
    if not pattern.search(readme):
        raise ValueError(f"README.md is missing the markers {start} ... {end}")
    replacement = f"{start}\n{block}\n{end}"
    return pattern.sub(lambda _: replacement, readme, count=1)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("name", choices=sorted(TRACKERS))
    args = parser.parse_args(argv)

    tracker = ROOT / "progress" / f"{args.name}.md"
    readme_path = ROOT / "README.md"

    done, total, status = parse(tracker.read_text(encoding="utf-8"))
    block = render(args.name, done, total, status)
    readme_path.write_text(
        update_readme(readme_path.read_text(encoding="utf-8"), args.name, block),
        encoding="utf-8",
    )
    print(f"{TRACKERS[args.name]}: {done}/{total} tasks. {status}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
