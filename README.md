# PrepPilot

**AI-powered interview prep that runs a full mock interview between two Claude agents.**

PrepPilot turns a resume into three things: a topic-wise technical Q&A bank, a resume-driven question list, and an **agentic mock interview** in which an *interviewer agent* and a *candidate agent* talk to each other turn by turn until the interview is complete. The output is a readable transcript you can study.

[![CI](https://github.com/VedangWajge/PrepPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/VedangWajge/PrepPilot/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/python-3.10%2B-blue)
![Model](https://img.shields.io/badge/model-claude--opus--5--5-orange)

---

## Progress

Updated automatically by GitHub Actions when the tracker files in [progress/](progress/) change.

<!-- progress:interview-prep:start -->
**Interview prep**: 6/64 tasks (9%)  
`██░░░░░░░░░░░░░░░░░░`  
Status: Currently preparing Python (`topics/01-python.md`, page: `topics.html#s01`). Topic-based prep is the main track; experience-based prep comes later.  
[Open tracker](progress/interview-prep.md)

<details>
<summary>Breakdown by section</summary>

| Section | Done | Progress |
|---|---|---|
| Setup | done | `██████████` |
| Milestones (tick one when every topic in it is done: studied, practised, said aloud) | 0/6 | `░░░░░░░░░░` |
| Current focus: Python | 0/6 | `░░░░░░░░░░` |
| 1. Python (in progress) | 0/3 | `░░░░░░░░░░` |
| 2. Data structures and algorithms | 0/3 | `░░░░░░░░░░` |
| 3. OOP and design principles | 0/3 | `░░░░░░░░░░` |
| 4. DBMS and SQL | 0/3 | `░░░░░░░░░░` |
| 5. NoSQL: MongoDB and Redis | 0/3 | `░░░░░░░░░░` |
| 6. Backend, APIs and security | 0/3 | `░░░░░░░░░░` |
| 7. System design and messaging | 0/3 | `░░░░░░░░░░` |
| 8. OS, networking and concurrency | 0/3 | `░░░░░░░░░░` |
| 9. Frontend: JavaScript, React, TypeScript | 0/3 | `░░░░░░░░░░` |
| 10. DevOps, Git, testing, cloud | 0/3 | `░░░░░░░░░░` |
| 11. Blockchain and smart contracts | 0/3 | `░░░░░░░░░░` |
| Later: experience-based prep (`prep/`, `prep.html`) | 0/10 | `░░░░░░░░░░` |
| Mock interviews | 0/3 | `░░░░░░░░░░` |

</details>
<!-- progress:interview-prep:end -->

<!-- progress:job-automation:start -->
**Job application automation**: 1/9 tasks (11%)  
`██░░░░░░░░░░░░░░░░░░`  
Status: Structure only. The plan is written (`docs/PLAN-prep-app-and-job-tracker.md`); no code yet.  
[Open tracker](progress/job-automation.md)

<details>
<summary>Breakdown by section</summary>

| Section | Done | Progress |
|---|---|---|
| Planning | 1/3 | `███░░░░░░░` |
| Milestones | 0/6 | `░░░░░░░░░░` |

</details>
<!-- progress:job-automation:end -->

---

## Contents
1. [What it does](#what-it-does)
2. [How it works (flow)](#how-it-works-flow)
3. [Architecture](#architecture)
4. [The two agents](#the-two-agents)
5. [Repository layout](#repository-layout)
6. [Getting started](#getting-started)
7. [Usage](#usage)
8. [GitHub Actions](#github-actions)
9. [Testing](#testing)
10. [Design decisions](#design-decisions)
11. [Privacy and cost](#privacy-and-cost)
12. [Roadmap](#roadmap)
13. [Status and limitations](#status-and-limitations)

---

## What it does

| Capability | Where | Description |
|---|---|---|
| **Technical Q&A bank** | [technical_qa.html](technical_qa.html) | One self-contained page, 15 technical topics (Python, DSA, SQL, Redis, Kafka, system design, ...), about 120 questions with answers, difficulty tags, search, expand/collapse |
| **Software-topic prep** | [topics/](topics/README.md), page: [topics.html](topics.html) | 11 pure software topics (Python, DSA, OOP, SQL, NoSQL, backend and security, system design, OS and networking, frontend, DevOps, blockchain), 20 topics each with must-know points and expected questions. Not tied to any resume. |
| **Experience-based prep** | [prep/](prep/README.md), page: [prep.html](prep.html) | The 10 resume sections an interviewer is most likely to probe, 20 topics each with expected questions, plus a 14-day study plan |
| **Agentic mock interview** | [interview_sim/](interview_sim/) | Two Claude agents run a scheduled Jr SDE interview end to end and save a transcript |
| **Sample transcript** | [transcripts/](transcripts/2026-12-16-jr-sde-mock-interview.md) | A complete 7-round interview with the interviewer's scorecard |
| **Automation** | [.github/](.github/workflows) | CI on every push and PR, and a manual workflow that runs a new interview and uploads the transcript |
| **Product plan** | [docs/](docs/PLAN-prep-app-and-job-tracker.md) | Plan for a web UI and LinkedIn/Indeed application tracking |

---

## How it works (flow)

```mermaid
flowchart TD
    A[Resume PDF] -->|text, contact details removed| B[data/candidate_profile.md]
    B --> C[personas.py<br/>builds the two system prompts<br/>+ interview schedule]
    C --> D[Interviewer agent<br/>Ananya Iyer, SDE-3]
    C --> E[Candidate agent<br/>Vedang Wajge]

    subgraph LOOP [Interview loop: run_interview in simulator.py]
        direction TB
        D -- asks one question --> F{Contains<br/>END_INTERVIEW?}
        F -- no --> E
        E -- answers --> G[Append answer<br/>add time check near the end]
        G --> D
    end

    F -- yes --> H[Stop]
    H --> I[render_markdown]
    I --> J[transcripts/date-mock-interview.md]
    J --> K[You: review, find weak spots,<br/>study with technical_qa.html]
```

### One interview, step by step
1. **Load the profile.** `data/candidate_profile.md` is the resume as text, without phone number or email.
2. **Build the personas.** `personas.py` writes a system prompt for each agent, including the agenda (7 rounds) and the profile.
3. **Interviewer opens.** It receives a kickoff message ("the candidate has joined") and asks the first question.
4. **Alternate turns.** The interviewer's message is sent to the candidate as a *user* message, and the candidate's reply goes back to the interviewer the same way. Each agent keeps its own conversation history, where its own lines are `assistant` turns.
5. **Wrap-up.** A few rounds before the cap, a bracketed time check is appended to the candidate's message so the interviewer moves to closing.
6. **End.** The interviewer ends its final turn with the token `[END_INTERVIEW]`, or the round cap is reached.
7. **Save.** The transcript is rendered to Markdown under `transcripts/`.

### Interview agenda (Wed 16 Dec 2026, 11:00 IST)
| # | Round | Time |
|---|---|---|
| 1 | Introductions | 5 min |
| 2 | Resume deep-dive: Sciative work | 15 min |
| 3 | Coding: one medium DSA problem, approach, code, complexity | 20 min |
| 4 | CS fundamentals: DBMS/indexing, runtime, caching | 10 min |
| 5 | Mini system design tied to the candidate's experience | 15 min |
| 6 | Behavioural | 5 min |
| 7 | Candidate's questions and close | 5 min |

---

## Architecture

```mermaid
flowchart LR
    subgraph Inputs
        P[data/candidate_profile.md]
        S[InterviewSchedule<br/>company, role, time, rounds]
    end

    subgraph Core [interview_sim package]
        PE[personas.py<br/>Persona, interviewer, candidate]
        SI[simulator.py<br/>Agent, run_interview, render_markdown]
        CLI[__main__.py<br/>CLI]
    end

    subgraph External
        API[(Anthropic Messages API<br/>claude-opus-5-5)]
        FB[[Server-side fallback<br/>if a turn is declined]]
    end

    subgraph Outputs
        T[transcripts/*.md]
        ART[GitHub Actions artifact]
    end

    P --> PE
    S --> PE
    CLI --> PE
    CLI --> SI
    PE --> SI
    SI <-->|one request per turn| API
    API -.-> FB
    SI --> T
    T --> ART
```

### Components
| Module | Responsibility |
|---|---|
| [`interview_sim/personas.py`](interview_sim/personas.py) | `InterviewSchedule` (the scheduled interview), `Persona`, and the two system-prompt builders. All behaviour of the agents lives in these prompts. |
| [`interview_sim/simulator.py`](interview_sim/simulator.py) | `Agent` wraps one persona plus its message history and makes one API call per turn. `run_interview` runs the loop. `render_markdown` produces the transcript. |
| [`interview_sim/__main__.py`](interview_sim/__main__.py) | CLI entry point (`python -m interview_sim`) with options for model, effort, max rounds, and output path. |
| [`data/candidate_profile.md`](data/candidate_profile.md) | Single source of facts about the candidate, shared by both agents. |

### How a single turn calls the API
Each agent turn is one `messages.create` request with:
- `system`: the persona prompt, marked with `cache_control` so it is cached after the first turn.
- `messages`: that agent's own history (alternating `user` and `assistant`).
- `output_config.effort`: controls how much the model thinks (`medium` by default).
- Server-side `fallbacks`: if the model declines a turn (`stop_reason == "refusal"`), the API retries on a fallback model. If it still refuses, `RefusalError` is raised.

---

## The two agents

| | Interviewer | Candidate |
|---|---|---|
| **Name** | Ananya Iyer | Vedang Wajge |
| **Role** | Senior Software Engineer (SDE-3), Backend Platform at the fictional Nimbus Labs | Junior SDE candidate |
| **Sees** | The resume and the agenda | Only the resume (its only source of facts) |
| **Behaviour** | Warm but rigorous. One question per turn. Probes every claim: "how did you measure that?", "what breaks at 10x?". Gives a coding problem and a small system design. Ends with `[END_INTERVIEW]`. | Answers in STAR format with specifics. In the coding round: clarify, brute force, optimise, code, dry-run, complexity. Does not invent employers, awards or metrics. |
| **Why two agents** | Realistic follow-up pressure instead of a fixed question list | A baseline "model answer" to compare yourself against |

The persona prompts are plain text in `personas.py`, so changing the company, role, interviewer style, difficulty, or round structure is an edit to that file.

---

## Repository layout

```
PrepPilot/
├── interview_sim/              # the agentic mock-interview package
│   ├── personas.py             #   schedule + the two agent system prompts
│   ├── simulator.py            #   Agent class, interview loop, transcript renderer
│   └── __main__.py             #   CLI: python -m interview_sim
├── topics/                     # software-topic bank (11 sections x 20 topics), no resume content
│   ├── README.md               #   index
│   └── 01-... to 11-...md
├── prep/                       # experience-based bank (10 sections x 20 topics)
│   ├── README.md               #   ranking, 14-day plan, behavioural questions
│   └── 01-... to 10-...md
├── topics.html  prep.html      # generated reading pages (tabs, search, tick-off); do not edit
├── technical_qa.html           # topic-wise Q&A with answers, open directly in a browser
├── data/candidate_profile.md   # resume as text (no contact details)
├── transcripts/                # saved interviews
├── docs/PLAN-prep-app-and-job-tracker.md   # web app + job-tracker plan
├── progress/                   # trackers you edit: tick boxes, push, README updates
│   ├── interview-prep.md
│   └── job-automation.md
├── scripts/progress.py         # counts ticked boxes and rewrites the README Progress block
├── scripts/build_html.py       # builds topics.html and prep.html from the markdown banks
├── tests/                      # unit tests with a fake API client
├── .github/
│   └── workflows/
│       ├── ci.yml                      # lint + tests on push/PR
│       ├── mock-interview.yml          # manual interview run
│       ├── build-study-pages.yml       # rebuilds topics.html and prep.html from the markdown
│       ├── track-interview-prep.yml    # updates README progress for interview prep
│       └── track-job-automation.yml    # updates README progress for job automation
├── pyproject.toml  requirements.txt  requirements-dev.txt
└── .env.example
```

---

## Getting started

**Requirements:** Python 3.10+, Git, and access to the Claude API.

```powershell
git clone https://github.com/VedangWajge/PrepPilot.git
cd PrepPilot
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
```

**Authentication** (either one):
```powershell
ant auth login                      # browser sign-in, no key to manage
# or
$env:ANTHROPIC_API_KEY = "sk-ant-..."   # see .env.example
```

---

## Usage

### Run a mock interview
```powershell
python -m interview_sim
python -m interview_sim --max-rounds 20 --effort low
python -m interview_sim --out transcripts/my-run.md
```

| Option | Default | Meaning |
|---|---|---|
| `--profile` | `data/candidate_profile.md` | Resume text given to both agents |
| `--out` | `transcripts/<date>-mock-interview.md` | Where the transcript is saved |
| `--max-rounds` | `30` | Cap on interviewer/candidate exchanges |
| `--model` | `claude-opus-5-5` | Model for both agents |
| `--effort` | `medium` | `low`, `medium`, `high`, `xhigh`, `max` |

The conversation prints live as it happens and is saved when it ends.

### Study from the question banks
- Open [topics.html](topics.html) in a browser: one tab per software topic, search, and a tick box per topic (saved in your browser).
- Open [technical_qa.html](technical_qa.html) for written answers to common questions.
- Open [prep.html](prep.html) for the experience-based sections, and see [prep/README.md](prep/README.md) for the 14-day plan.
- To change content, edit the markdown in `topics/` or `prep/` and push; the *Build study pages* workflow regenerates the HTML.

### Use it for someone else
Replace `data/candidate_profile.md` with another person's profile (text only, no contact details), and adjust `InterviewSchedule` in `personas.py`.

---

## GitHub Actions

| Workflow | Trigger | What it does |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | Push to `main`, every PR | Installs dependencies, runs `ruff check`, runs `pytest` on Python 3.11 and 3.12. Makes no API calls. |
| [`mock-interview.yml`](.github/workflows/mock-interview.yml) | Manual (**Actions → Run mock interview**) | Runs an interview with the chosen rounds and effort, then uploads the transcript as a build artifact. Needs the `ANTHROPIC_API_KEY` repository secret. |
| [`build-study-pages.yml`](.github/workflows/build-study-pages.yml) | Push that changes `topics/`, `prep/` or the build script (or manual) | Runs `scripts/build_html.py` and commits the regenerated `topics.html` and `prep.html`. |
| [`track-interview-prep.yml`](.github/workflows/track-interview-prep.yml) | Push that changes `progress/interview-prep.md` (or manual) | Recounts ticked tasks and commits the updated Progress block to the README. |
| [`track-job-automation.yml`](.github/workflows/track-job-automation.yml) | Push that changes `progress/job-automation.md` (or manual) | Same, for the job-automation tracker. |

The manual workflow passes its inputs through environment variables rather than interpolating them into the shell script, to avoid script injection.

---

## Testing

```powershell
ruff check .
pytest -q
```

| Test file | Covers |
|---|---|
| [`tests/test_simulator.py`](tests/test_simulator.py) | Stops on `[END_INTERVIEW]`; the two histories alternate and mirror each other; the round cap and time check; the request shape (model, effort, fallbacks, cached system prompt, no `thinking` param); refusal handling; transcript rendering |
| [`tests/test_prep_bank.py`](tests/test_prep_bank.py) | Exactly 10 resume sections, each with topics numbered 1 to 20, all linked from the index |

Tests use a scripted fake client, so they are free, fast, and need no credentials.

---

## Design decisions

| Decision | Reason |
|---|---|
| **Plain Messages API loop, not a hosted agent platform** | The agents only exchange text and use no tools, so a small loop is easier to read, test, and run in CI. |
| **One history per agent** | Each agent is only ever told what the other said, like two real people. Neither sees the other's instructions. |
| **Interviewer ends the interview** | A sentinel token (`[END_INTERVIEW]`) lets the conversation finish naturally, with a hard `--max-rounds` cap as a safety net. |
| **Persona logic lives in prompts** | Changing difficulty, company, or style needs no code change. |
| **Resume reduced to a text profile** | Both agents get clean facts, and phone number and email never reach the API or the repo. |
| **No `temperature` or thinking-budget parameters** | `claude-opus-5-5` always thinks and rejects those settings. Depth is controlled with `effort`. |
| **Prompt caching on the system prompt** | The persona prompt is identical every turn, so later turns reuse it. |
| **Server-side refusal fallback** | A declined turn is retried automatically instead of ending the interview. |
| **Manual-only API workflow** | Calls are billed, so they never run on push or PR. |

---

## Privacy and cost

- The resume PDF is excluded by `.gitignore`. Only the text profile, without phone or email, is committed.
- `.env` files are ignored. Keep keys in environment variables or GitHub secrets.
- The sample transcript and the profile contain education and work history, so keep the repository **private** unless you are comfortable sharing that.
- Every interview makes about **2 × rounds** API calls and is billed. Use `--effort low` and a lower `--max-rounds` while experimenting.

---

## Roadmap

Full detail in [docs/PLAN-prep-app-and-job-tracker.md](docs/PLAN-prep-app-and-job-tracker.md).

```mermaid
flowchart LR
    M0[M0: LinkedIn and Indeed<br/>email parsers in Apps Script] --> M1[M1: Chrome extension<br/>logs applications]
    M1 --> M2[M2: FastAPI + React shell<br/>prep progress]
    M2 --> M3[M3: live mock interview UI<br/>streaming + take-over mode]
    M3 --> M4[M4: applications dashboard<br/>over the Google Sheet]
    M4 --> M5[M5: deploy + CI for frontend]
```

- **Take-over mode:** you answer as the candidate while the interviewer agent scores each answer.
- **Job tracker:** confirmation-email parsing plus a browser extension so LinkedIn and Indeed applications are logged next to the ones your Gmail script already finds.

---

## Status and limitations

- The code, workflows, and tests have been written but **not yet executed**: Python was not installed on the development machine when this was built. Run `pytest -q` and one short interview (`--max-rounds 3 --effort low`) before relying on it.
- The sample transcript in `transcripts/` was **written by Claude playing both roles**, not generated by the simulator. Numbers inside it that are not on the resume (such as time per phase of the 25 to 7 minute story) are placeholders. Replace them with your real figures.
- The candidate agent knows only the resume. It improvises plausible details, so treat its answers as study material and not as facts about your work.
- The Q&A answers are concise study notes. Check version-specific details against official documentation before an interview.
