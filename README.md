# PrepPilot

**Interview prep and a job-search tracker in one repo: a software-topic question bank with mock interviews, and a web app that tracks your applications.**

PrepPilot has three parts:

| Part | What it is | Where |
|---|---|---|
| **1. Interview prep** | A bank of 11 software topics (220 topics, with questions and written answers) read as a web page, plus an **interviewer agent** and a **candidate agent** that run a Jr SDE mock interview. Runs inside Claude Code on your own subscription: no API key and no server. | [interview-prep/](interview-prep/topics/README.md), [.claude/](.claude) |
| **2. Job tracker** | A FastAPI backend and a React app that keep your applications, contacts, follow-ups and AI-drafted messages in one place. A Google Apps Script reads Gmail into a Google Sheet every morning, and the app syncs from that Sheet. Requirements: [INTENT.md](INTENT.md). | [job-tracker/](job-tracker/) |
| **3. Hosting and access** | Run the tracker on the web (Render and Neon free tiers) with a password sign-in, Google sign-in, and view-only access for people you invite. Setup guide: [docs/hosting.md](docs/hosting.md). | [Dockerfile](Dockerfile), [render.yaml](render.yaml) |

The tracker also runs on your own computer only (127.0.0.1, SQLite) with no hosting.

[![CI](https://github.com/VedangWajge/PrepPilot/actions/workflows/ci.yml/badge.svg)](https://github.com/VedangWajge/PrepPilot/actions/workflows/ci.yml)
![Claude Code](https://img.shields.io/badge/runs%20in-Claude%20Code-orange)

---

## Progress

Progress is tracked with [GitHub Milestones](https://github.com/VedangWajge/PrepPilot/milestones). Each milestone groups issues, and its bar fills as the issues are closed. Close an issue when its topic is studied, practised and said aloud.

**Current focus:** Python ([Prep M1](https://github.com/VedangWajge/PrepPilot/milestone/1)) for interview prep, and making the tracker usable by more than one person for the job tracker.

**Interview prep** ([all issues](https://github.com/VedangWajge/PrepPilot/issues?q=label%3Ainterview-prep))

| Milestone | Scope |
|---|---|
| [Prep M1: Python](https://github.com/VedangWajge/PrepPilot/milestone/1) | Topic 1, all 35 questions aloud |
| [Prep M2: Core CS](https://github.com/VedangWajge/PrepPilot/milestone/2) | DSA, OOP, DBMS and SQL |
| [Prep M3: Data and backend](https://github.com/VedangWajge/PrepPilot/milestone/3) | NoSQL, APIs and security, system design |
| [Prep M4: Fundamentals and delivery](https://github.com/VedangWajge/PrepPilot/milestone/4) | OS and networking, frontend, DevOps |
| [Prep M5: Blockchain](https://github.com/VedangWajge/PrepPilot/milestone/5) | Solidity and smart contracts |
| [Prep M6: Mock interview](https://github.com/VedangWajge/PrepPilot/milestone/6) | Mock interviews with the agents, and review |

**Job application tracker** ([all issues](https://github.com/VedangWajge/PrepPilot/issues?q=label%3Ajob-automation)). Requirements are in [INTENT.md](INTENT.md). Phase 1 (J1 to J6) is built and hosted-ready; J5 and Phase 2 (J7) still have open issues.

| Milestone | Scope |
|---|---|
| [Job J1: Apps Script foundation](https://github.com/VedangWajge/PrepPilot/milestone/7) | 14 statuses, App ID and Review columns, authenticated script functions via `scripts.run`, Indeed parser |
| [Job J2: App backend and data](https://github.com/VedangWajge/PrepPilot/milestone/8) | FastAPI, SQLite + SQLAlchemy, idempotent Sheet sync, CI |
| [Job J3: Dashboard and applications](https://github.com/VedangWajge/PrepPilot/milestone/9) | Table and Kanban views, Quick Add, Needs Review, application page |
| [Job J4: Contacts and communication log](https://github.com/VedangWajge/PrepPilot/milestone/10) | Contacts directory, referral tracking, manual log with approved summaries |
| [Job J5: Follow-ups with AI](https://github.com/VedangWajge/PrepPilot/milestone/11) | Scheduling, Gemini free tier plus Claude Pro hand-off, email/LinkedIn/WhatsApp drafts |
| [Job J6: Chrome extension spike](https://github.com/VedangWajge/PrepPilot/milestone/12) | Time-boxed feasibility check and go/no-go |
| [Job J7: Phase 2](https://github.com/VedangWajge/PrepPilot/milestone/13) | Interview prep, AI mock interviews, learning |

---

## Contents
1. [What it does](#what-it-does)
2. [How the interview works](#how-the-interview-works)
3. [The two agents](#the-two-agents)
4. [Job tracker architecture](#job-tracker-architecture)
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
| **Software-topic bank** | [interview-prep/topics/](interview-prep/topics/README.md), page: [topics.html](interview-prep/site/topics.html) | 11 software topics (Python, DSA, OOP, SQL, NoSQL, backend and security, system design, OS and networking, frontend, DevOps, blockchain), 20 topics each with must-know points, expected questions and written answers. The page has tabs, search, click-to-reveal answers and a tick box per topic. |
| **Extra Q&A** | [technical_qa.html](interview-prep/site/technical_qa.html) | A separate single-page Q&A across 15 topics with difficulty tags, including a longer Web3 section. |
| **Agentic mock interview** | [.claude/agents/](.claude/agents), [.claude/commands/interview.md](.claude/commands/interview.md) | An interviewer agent and a candidate agent, run by the `/interview` command. |
| **Sample transcript** | [interview-prep/transcripts/](interview-prep/transcripts/2026-12-16-jr-sde-mock-interview.md) | An example interview with a scorecard (written by hand, see limitations). |
| **Automation** | [.github/](.github/workflows) | CI on every push and PR, and a workflow that rebuilds `topics.html` from the markdown. |
| **Job tracker** | [INTENT.md](INTENT.md), [job-tracker/](job-tracker/) | The tracker app: dashboard, applications table and board, contacts, follow-ups with AI drafts, and Sheet sync. Backend: [job-tracker/backend/](job-tracker/backend/README.md). Frontend: [job-tracker/frontend/](job-tracker/frontend/README.md). The live Google Apps Script ([Code.js](job-tracker/apps-script/Code.js)) reads Gmail into the Sheet every morning. |
| **Hosting and access** | [docs/hosting.md](docs/hosting.md) | Run the tracker from any device on Render and Neon (free tiers): password sign-in, Google sign-in, encrypted secrets, and view-only access for invited Google accounts. |
| **Product plan** | [docs/](docs/PLAN-prep-app-and-job-tracker.md) | Earlier plan for a web UI and LinkedIn/Indeed tracking; [INTENT.md](INTENT.md) supersedes it where they differ. The requirements interview behind INTENT.md is in [docs/requirements/](docs/requirements/final_talk.md). |

---

## How the interview works

Agents in Claude Code cannot message each other directly. The `/interview` command therefore turns your main Claude Code session into a **moderator** that relays every message.

```mermaid
flowchart TD
    U[You: /interview mode rounds topics model] --> M[Moderator: the main Claude Code session]
    T[(interview-prep/topics/*.md<br/>questions + answers)] --> I
    T --> V
    P[interview-prep/candidate_profile.md] --> V

    M -->|opening message + round counter| I[Interviewer agent<br/>Ananya Iyer, SDE-3]
    I -->|one question| M
    M -->|auto mode: question, verbatim| V[Vedang agent<br/>candidate stand-in]
    V -->|answer| M
    M -->|live mode: question shown to you| U
    U -->|your answer| M
    M -->|answer, verbatim| I

    I -->|END_INTERVIEW + scorecard| M
    M --> X[interview-prep/transcripts/date-mode-interview.md]
```

### Two modes
- **Auto** (`mode=auto`): the interviewer and the Vedang agent talk to each other while you watch. Useful to see what a good interview and good answers look like.
- **Live** (`mode=live`): the interviewer interviews **you**. You type the answers. This is the real practice mode, and it costs about half as much usage as auto.

### One interview, step by step
1. **Settings.** The moderator reads your arguments (mode, rounds, topics, model) and says in one line what it is about to run.
2. **Start the interviewer** once with the chosen topic files and the round cap. It stays alive, so it remembers everything said.
3. **Question.** The interviewer asks one question drawn from the topic tables, using the Answers section as a private marking guide.
4. **Answer.** In auto mode the moderator passes the question word for word to the Vedang agent. In live mode it shows the question to you and waits.
5. **Relay back.** The answer goes back to the interviewer word for word, with a counter such as `[Round 4 of 12]`.
6. **Follow up or move on.** The interviewer probes vague answers, then continues through the format below.
7. **End.** On the last round, or when the interviewer is done, it ends with `[END_INTERVIEW]` and a scorecard.
8. **Save.** The moderator writes the transcript to `interview-prep/transcripts/`.

### Interview format
| # | Part | What happens |
|---|---|---|
| 1 | Introduction | Greeting and a short self-introduction |
| 2 | Language and fundamentals | 2-3 questions from the chosen topics |
| 3 | Coding | One medium problem: approach, code, edge cases, complexity |
| 4 | Design discussion | One scaled-down design question suitable for a junior |
| 5 | Close | Candidate's questions, wrap-up, scorecard |

---

## The two agents

Both are plain Markdown files with a short header (name, tools, model) and a prompt. Edit them to change the personality, difficulty or format.

| | Interviewer | Candidate |
|---|---|---|
| **File** | [`.claude/agents/interviewer.md`](.claude/agents/interviewer.md) | [`.claude/agents/vedang.md`](.claude/agents/vedang.md) |
| **Name** | Ananya Iyer | Vedang Wajge |
| **Role** | Senior Software Engineer (SDE-3) at the fictional Nimbus Labs | Junior SDE candidate |
| **Reads** | The topic files you choose | `interview-prep/candidate_profile.md` and the topic files |
| **Behaviour** | Warm but rigorous. One question per turn. Probes vague answers. Gives a coding problem and a small design. Ends with `[END_INTERVIEW]` and a scorecard. | First person, concise, honest. STAR for experience, structured answers for technical questions, full approach for coding. Says "I don't know" instead of bluffing. |
| **Tools** | Read, Glob, Grep (read-only) | Read, Glob, Grep (read-only) |
| **Model** | `sonnet` | `sonnet` |

The agents can only read files. The moderator writes the transcript, so an agent can never change your repo.

---

## Job tracker architecture

A Google Apps Script turns Gmail into rows in a Google Sheet. The app reads that Sheet, keeps its own database as the source of truth, and never writes back to the Sheet.

```mermaid
flowchart TB
    subgraph Google[Your Google account]
        G[Gmail] --> S[Apps Script<br/>Code.js, daily]
        S --> H[(Google Sheet)]
        S --> E[To-do email to you]
    end

    subgraph App[PrepPilot app]
        UI[React app<br/>browser] <-->|/api, JSON| API[FastAPI backend]
        SY[Sheet sync<br/>background loop] --> DB[(SQLite locally<br/>Postgres hosted)]
        API <--> DB
        API --> SY
    end

    H -->|Sheets API, read-only| SY
    API -.->|approved masked prompt,<br/>only if turned on| GM[Gemini API]
    UI -.->|you copy and paste| CL[Claude]
```

### Parts
| Part | Role | Code |
|---|---|---|
| **Apps Script** | Reads recent job emails (inbox, Sent and Spam), adds and updates Sheet rows, and emails you a to-do list. Spam only reaches the review list. | [`apps-script/Code.js`](job-tracker/apps-script/Code.js) |
| **Frontend** | React, TypeScript and Vite. Dashboard, applications table and board, contacts, follow-ups, AI drafts and settings. Built files are served by the backend. | [`frontend/src/`](job-tracker/frontend/src) |
| **API** | FastAPI routes for applications, contacts, communications, follow-ups, AI, sharing and accounts. | [`backend/app/main.py`](job-tracker/backend/app/main.py) |
| **Sync** | Compares each Sheet row with the row as last seen and applies only what changed. A conflict with your own edit becomes a suggestion. | [`backend/app/sync.py`](job-tracker/backend/app/sync.py) |
| **Data** | SQLAlchemy models with Alembic migrations. Local runs also make a daily SQLite backup. | [`models.py`](job-tracker/backend/app/models.py), [`backup.py`](job-tracker/backend/app/backup.py) |
| **AI** | Builds the context, masks personal details, shows the exact prompt for approval, then uses the Claude hand-off or Gemini. | [`ai/`](job-tracker/backend/app/ai), [`ai_providers/`](job-tracker/backend/app/ai_providers) |

### Local and hosted
| | On your computer | Hosted (Render and Neon) |
|---|---|---|
| **Address** | `127.0.0.1:8765` only | A public `https` address |
| **Sign-in** | None; a per-start API token guards the API | Password or Google, with a signed session cookie |
| **Database** | SQLite outside the repo | Postgres |
| **Secrets** | OS keyring | Encrypted in the database |
| **Users** | One | Several, each with their own data and Sheet |

### Every API request
1. Check the `Host` header, body size and `Origin`.
2. Hosted: require a session, then scope every database query to that person ([`tenancy.py`](job-tracker/backend/app/tenancy.py)).
3. View-only visitors may only read the dashboard and applications ([`viewer.py`](job-tracker/backend/app/viewer.py)).
4. Check the API token, and hosted, rate-limit the expensive actions.

The app never sends an email or message for you: drafts are for you to send. Design detail is in [spec.md](spec.md).

---

## Repository layout

```
PrepPilot/
├── .claude/
│   ├── agents/
│   │   ├── interviewer.md      # Ananya Iyer, the interviewer agent
│   │   └── vedang.md           # Vedang, the candidate agent
│   └── commands/
│       └── interview.md        # /interview: the moderator that relays between the agents
├── INTENT.md                   # job-tracker requirements: the source of truth for building it
├── interview-prep/
│   ├── topics/                 # software-topic bank (11 sections x 20 topics, with answers)
│   │   ├── README.md           #   index
│   │   └── 01-... to 11-...md
│   ├── site/
│   │   ├── topics.html         # generated reading page; do not edit by hand
│   │   └── technical_qa.html   # separate Q&A page with a longer Web3 section
│   ├── candidate_profile.md    # resume as text (no contact details), read by the Vedang agent
│   └── transcripts/            # saved interviews
├── job-tracker/
│   ├── apps-script/Code.js     # live Google Apps Script: Gmail -> Sheet -> daily email
│   ├── backend/                # FastAPI backend (local, or hosted with DATABASE_URL); see its README
│   └── frontend/               # React app the backend serves; see its README
├── Dockerfile  render.yaml     # hosted deployment (Render)
├── docs/
│   ├── hosting.md                         # put the tracker on the web: Render, Neon, Google sign-in
│   ├── PLAN-prep-app-and-job-tracker.md   # earlier plan (INTENT.md supersedes it)
│   └── requirements/final_talk.md         # requirements interview behind INTENT.md
├── scripts/build_html.py       # builds interview-prep/site/topics.html from the topic bank
├── tests/                      # topic-bank and page-builder tests
├── private/                    # git-ignored: resume PDF and other personal files
├── .github/workflows/
│   ├── ci.yml                  # lint + tests on push/PR
│   └── build-study-pages.yml   # rebuilds topics.html when the topic bank changes
└── pyproject.toml  requirements-dev.txt
```

---

## Getting started

**To run interviews:** [Claude Code](https://claude.com/claude-code) signed in with your Claude subscription. Nothing else.

**To change the topic bank or run the tests:** Python 3.10+ and Git.

**To run the job tracker:** see [job-tracker/backend/README.md](job-tracker/backend/README.md) and [job-tracker/frontend/README.md](job-tracker/frontend/README.md) to run it on your computer, or [docs/hosting.md](docs/hosting.md) to host it.

```powershell
git clone https://github.com/VedangWajge/PrepPilot.git
cd PrepPilot
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements-dev.txt
```

---

## Usage

### Run a mock interview
Open the repo in Claude Code and type:

```text
/interview                                   # auto mode, 12 rounds, topics 1,2,4,6,7
/interview mode=live                         # the interviewer interviews you
/interview mode=live rounds=8 topics=1,2     # short Python + DSA practice
/interview mode=auto rounds=6 model=haiku    # a cheap trial run
```

| Setting | Default | Meaning |
|---|---|---|
| `mode` | `auto` | `auto`: the two agents talk to each other. `live`: you answer the interviewer. |
| `rounds` | `12` | Round limit (one question plus one answer), from 3 to 30. |
| `topics` | `1,2,4,6,7` | Topic numbers: 1 Python, 2 DSA, 3 OOP, 4 SQL, 5 NoSQL, 6 backend, 7 system design, 8 OS and networking, 9 frontend, 10 DevOps, 11 blockchain. |
| `model` | `sonnet` (set in each agent file) | Override for both agents. `haiku` is cheaper. |

In live mode you can type `skip` to move on, `end` to finish early, or `model answer` to see how the Vedang agent would have answered.

### Study from the topic bank
- Open [topics.html](interview-prep/site/topics.html) in a browser: one tab per topic, search, click-to-reveal answers, and a tick box per topic (saved in your browser).
- Open [technical_qa.html](interview-prep/site/technical_qa.html) for the longer Web3 Q&A and other quick questions.
- To change content, edit the markdown in `interview-prep/topics/` and push. The *Build study pages* workflow regenerates the HTML. Or run `python scripts/build_html.py` locally.

### Use it for someone else
Replace `interview-prep/candidate_profile.md` with another person's profile (text only, no contact details), and edit the company and role in the two agent files.

---

## GitHub Actions

| Workflow | Trigger | What it does |
|---|---|---|
| [`ci.yml`](.github/workflows/ci.yml) | Push to `main`, every PR | Installs dependencies, runs `ruff check`, runs `pytest` on Python 3.11 and 3.12. |
| [`build-study-pages.yml`](.github/workflows/build-study-pages.yml) | Push that changes `interview-prep/topics/` or the build script (or manual) | Runs `scripts/build_html.py` and commits the regenerated `interview-prep/site/topics.html`. |

Interviews do not run in Actions: they use your Claude Code subscription, which is not available to a workflow. Progress tracking is not an Action either; it lives in [GitHub Milestones](#progress).

---

## Testing

```powershell
ruff check .
pytest -q
```

| Test file | Covers |
|---|---|
| [`tests/test_topic_bank.py`](tests/test_topic_bank.py) | Exactly 11 topic files, topics numbered 1 to 20, four columns per row, every topic has an answer section with at least one answered question, all linked from the index |
| [`tests/test_build_html.py`](tests/test_build_html.py) | One tab per section, one card per topic, answers and code blocks render, markdown is escaped and converted |

The agent and command files are prompts, not code, so they are not unit tested. Check them by running a short interview.

---

## Design decisions

| Decision | Reason |
|---|---|
| **Agents are Markdown files in `.claude/agents/`** | No code, no API key, nothing to host. Changing the personality or difficulty is an edit to a text file. |
| **A moderator relays between the agents** | Claude Code agents cannot message each other. A relay in the main session keeps each agent's memory and lets you step in at any turn. |
| **Two modes** | Auto mode shows a model interview; live mode is real practice and uses about half the usage. |
| **Questions from the topic bank, not the resume** | The interview tests software knowledge. The resume is used only by the candidate agent. |
| **The interviewer reads answers but never reveals them** | It can mark answers accurately without leaking hints. |
| **Agents are read-only** | Only Read, Glob and Grep. The moderator writes the transcript, so an agent cannot edit the repo. |
| **Round limit and model setting** | A hard cap and a cheaper model keep each interview within your Claude usage limits. |
| **Generated HTML, markdown as source** | Content is easy to diff and edit; the page is rebuilt automatically. |
| **Milestones for progress** | GitHub shows milestone progress natively, so no workflow has to rewrite the README. |

---

## Privacy and cost

- The resume PDF is excluded by `.gitignore`. Only the text profile, without phone or email, is committed.
- The job tracker keeps its data in a database outside the repo (a local data folder, or Neon when hosted). Hosted secrets are encrypted in the database, and `.env` files are git-ignored.
- The profile and the sample transcript contain education and work history, so keep the repository **private** unless you are comfortable sharing that.
- Interviews run in Claude Code on your **Claude subscription**, so there is no per-token bill. They count against your usage limits. Auto mode makes about two agent turns per round, live mode about one, and each turn re-reads the conversation so far.
- To save usage: use live mode, lower `rounds`, name fewer `topics`, or set `model=haiku`.

---

## Roadmap

**Job tracker next:** more than one person using the hosted app, each with their own applications. Invite-only to start. See [INTENT.md](INTENT.md).

**Earlier plan for interview prep as a web app.** Full detail in [docs/PLAN-prep-app-and-job-tracker.md](docs/PLAN-prep-app-and-job-tracker.md).

```mermaid
flowchart LR
    M0[M0: LinkedIn and Indeed<br/>email parsers in Apps Script] --> M1[M1: Chrome extension<br/>logs applications]
    M1 --> M2[M2: FastAPI + React shell<br/>prep progress]
    M2 --> M3[M3: live mock interview UI<br/>streaming + take-over mode]
    M3 --> M4[M4: applications dashboard<br/>over the Google Sheet]
    M4 --> M5[M5: deploy + CI for frontend]
```

The web app would need an API key to run interviews from a server, because a Claude subscription cannot be used by a hosted app.

---

## Status and limitations

- The job tracker is single-user for now: one owner, plus view-only guests.
- The two agents and the `/interview` command have **not been run end to end yet**. Try `/interview mode=auto rounds=3 model=haiku` first and adjust the prompts if anything behaves oddly.
- The sample transcript in `interview-prep/transcripts/` was **written by Claude playing both roles** under an earlier, resume-based format. Numbers inside it that are not on the resume are placeholders.
- The candidate agent improvises plausible details when asked about something not in the profile. Treat its answers as study material, not as facts about your work.
- The written answers are concise study notes. Check version-specific details against official documentation before an interview.
- The DAO answer in `interview-prep/site/technical_qa.html` is generic; replace it with how you actually built it.
