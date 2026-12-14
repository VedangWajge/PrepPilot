"""CLI: python -m interview_sim [--out PATH] [--max-rounds N] [--effort LEVEL]"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from pathlib import Path

from . import personas
from .simulator import DEFAULT_MODEL, Agent, Turn, render_markdown, run_interview

ROOT = Path(__file__).resolve().parent.parent


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Run a two-agent mock technical interview.")
    p.add_argument("--profile", type=Path, default=ROOT / "data" / "candidate_profile.md")
    p.add_argument("--out", type=Path, default=None, help="Markdown transcript path")
    p.add_argument("--max-rounds", type=int, default=30)
    p.add_argument("--model", default=DEFAULT_MODEL)
    p.add_argument(
        "--effort", default="medium", choices=["low", "medium", "high", "xhigh", "max"]
    )
    args = p.parse_args(argv)

    import anthropic  # imported here so --help works without the SDK installed

    profile = args.profile.read_text(encoding="utf-8")
    schedule = personas.InterviewSchedule()
    interviewer_p = personas.interviewer(schedule, profile)
    candidate_p = personas.candidate(schedule, profile)

    client = anthropic.Anthropic()  # ANTHROPIC_API_KEY or an `ant auth login` profile
    interviewer = Agent(interviewer_p, client, model=args.model, effort=args.effort)
    candidate = Agent(candidate_p, client, model=args.model, effort=args.effort)

    def show(turn: Turn) -> None:
        print(f"\n{turn.speaker}:\n{turn.text}\n", flush=True)

    transcript = run_interview(interviewer, candidate, max_rounds=args.max_rounds, on_turn=show)

    out = args.out or ROOT / "transcripts" / f"{dt.date.today():%Y-%m-%d}-mock-interview.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    markdown = render_markdown(transcript, schedule, interviewer_p, candidate_p)
    out.write_text(markdown, encoding="utf-8")
    print(f"Transcript saved to {out}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
