# Plan: Interview prep web app + LinkedIn/Indeed in the job tracker

## Goal
One web app where I can (a) work through the prep question bank, (b) run and replay mock interviews, and (c) see every job application in one place, including LinkedIn and Indeed applications that never reach my existing Gmail-driven Google Sheet.

## What exists today
- Google Sheet + Apps Script that reads Gmail and logs applications (works for Wellfound and other sites that send emails).
- This repo: software-topic bank (`interview-prep/topics/`) and the two Claude Code interview agents (`.claude/agents/`, run with `/interview`).

## The LinkedIn / Indeed gap: fix it in this order
| Step | Approach | Effort | Notes |
|---|---|---|---|
| 1 | **Turn on confirmation emails, then parse them.** LinkedIn (Settings → Notifications → Job seeking) and Indeed (Account → Communication settings) can both email a confirmation when you apply. Add two parsers to the existing Apps Script, matching on sender and subject. | ~½ day | Cheapest. Check first which emails actually arrive by searching Gmail for `from:linkedin.com "application was sent"` and `from:indeed.com application`. |
| 2 | **Browser extension "Log this application" (Chrome, Manifest V3).** On `linkedin.com/jobs/*` and `indeed.com/*`, when the "Application submitted" confirmation appears, it reads company / title / URL from the page you're viewing and POSTs them to an Apps Script **web app endpoint** (`doPost`) that appends a row. | 2–3 days | Covers Easy Apply flows that send no email. Reads only the page you're already on, never scrapes or automates the sites (stays within their terms). Uses a shared secret so only your extension can write. |
| 3 | **Manual quick-add** form in the web app (and a bookmarklet) | ½ day | Fallback for anything missed. |

**Dedup rule (all sources):** normalised `company + job title + apply date` (± 1 day), plus the job URL when present. Add a `source` column: `gmail | linkedin-ext | indeed-ext | manual`.

## Web app
- **Frontend:** React + TypeScript + Tailwind + Zustand (same stack as RV Foods).
- **Backend:** FastAPI that reuses the prompts in `.claude/agents/` and calls the Claude API. A hosted app cannot use a Claude subscription, so this is the one place an API key (and per-token cost) would be needed.
- **Data:** Google Sheet remains the source of truth for applications (via the Sheets API), so the Apps Script and the extension keep working untouched. A small SQLite/Postgres DB holds prep progress and transcripts.
- **Auth:** single user, Google OAuth (the same account as the Sheet).
- **Hosting:** Render, as for RV Foods. The API key and Google credentials live in Render environment variables.

### Screens
1. **Prep:** the 10 sections; mark topics as todo / practised / confident; filter by weak areas.
2. **Mock interview:** choose a focus (resume / coding / design) and stream the two-agent interview live (Server-Sent Events). "Take over as Vedang" mode lets *me* answer instead of the candidate agent, with the interviewer agent scoring each answer.
3. **Transcripts:** history plus the scorecard from each run.
4. **Applications:** a table and pipeline view (Applied → OA → Interview → Offer/Reject) read from the Sheet; counts per source and per week; a "no response in 14 days" list for follow-ups.

## Milestones
| # | Deliverable | Est. |
|---|---|---|
| M0 | LinkedIn/Indeed email parsers in Apps Script (step 1) | ½ day |
| M1 | Chrome extension + Apps Script `doPost` endpoint (step 2) | 2–3 days |
| M2 | FastAPI + React shell, Prep screen, progress storage | 3–4 days |
| M3 | Live mock interview screen (SSE) + transcripts + "take over" mode | 3–4 days |
| M4 | Applications dashboard over the Sheet + quick-add | 2–3 days |
| M5 | Deploy, CI for the frontend, polish | 1–2 days |

## Open decisions
- Keep the Sheet as the long-term store, or migrate applications into the app's DB later?
- Extension: personal use only (load unpacked), or publish to the Chrome Web Store?
