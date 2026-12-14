# InterviewPrep

Resume-driven interview preparation for a Junior SDE role, plus a two-agent mock interview simulator built on the Claude API.

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

## What's here
| Path | What it is |
|---|---|
| [prep/](prep/README.md) | 10 resume sections × 20 topics with expected questions, plus a 14-day plan |
| [interview_sim/](interview_sim/) | The interviewer agent (**Ananya Iyer**, SDE-3) and the candidate agent (**Vedang**) holding an interview |
| [transcripts/](transcripts/) | Interview transcripts, starting with the full Jr SDE mock interview |
| [data/candidate_profile.md](data/candidate_profile.md) | The resume as text, minus contact details, used by both agents |
| [docs/](docs/PLAN-prep-app-and-job-tracker.md) | Plan for the web app and the LinkedIn/Indeed job tracker |
| `.github/workflows/` | `ci.yml` (lint + tests on each push/PR) and `mock-interview.yml` (run an interview by hand, transcript saved as an artifact) |

## Setup
```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
ant auth login        # or set ANTHROPIC_API_KEY
```

## Run a mock interview
```powershell
python -m interview_sim                          # prints live, saves transcripts/<date>-mock-interview.md
python -m interview_sim --max-rounds 20 --effort low
```
Each run makes about 2 × rounds Claude API calls (model `claude-opus-5-5`), which are billed. If the model declines a turn, the server-side fallback retries it on another model.

## Tests
```powershell
ruff check .
pytest -q        # no API calls: the agents run against a scripted fake client
```

## Running the interview from GitHub Actions
Add the `ANTHROPIC_API_KEY` repository secret, then go to **Actions → Run mock interview → Run workflow**.
