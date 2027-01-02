# Spec: Job-search tracker, Phase 1
Requirements and design for building INTENT.md into the PrepPilot codebase.

| | |
|---|---|
| **Status** | Phase 1 specification, updated 2026-12-15: the owner decided conflicts C1–C9 (§14) and every remaining INTENT open question (§15.1). The owner checks that still gate work are listed in §15.2. |
| **Owner / approver** | Vedang Wajge (product owner, sole user, approves every PR) |
| **Source of truth** | [`INTENT.md`](INTENT.md) on `main` (every open question (1–16) and conflicts C1–C9 decided on 2026-12-15). Where this spec and INTENT.md disagree, INTENT.md wins until INTENT.md is amended. |
| **Inputs read** | `INTENT.md`, `job-tracker/apps-script/Code.js`, `docs/requirements/final_talk.md`, `CLAUDE.md`, `.github/workflows/*.yml`, `pyproject.toml`, `scripts/build_html.py`, the GitHub milestones J1–J7 and issues #24–#46 |
| **Read first** | [§2 Policy basis](#2-policy-basis-read-this-first), [§14 Decisions and implementation risks](#14-decisions-c1c9-and-implementation-risks) and [§15 Decisions still needed](#15-decisions-still-needed). |

**Labels used in this spec**
- **[INTENT]**: a requirement copied from INTENT.md (Confirmed or Decided). It is not negotiable in this spec.
- **[DECIDED Cn]**: an owner decision on a conflict, recorded in §14 and in INTENT.md. It is a requirement.
- **[DESIGN]**: a design choice made in this spec to meet an [INTENT] or [DECIDED] item. Engineering may challenge it in review.
- **[DECIDED Qn]**: an INTENT.md open question the owner has decided. It is a requirement. (Earlier drafts marked these [PENDING Qn]; none are pending now.)
- **[RISK Rn]**: a technical dependency or risk created by a decision (§14.2). It must be checked where stated; it does not change the architecture by itself.

---

## Contents
1. [Summary](#1-summary)
2. [Policy basis (read this first)](#2-policy-basis-read-this-first)
3. [Scope](#3-scope)
4. [Existing codebase and integration points](#4-existing-codebase-and-integration-points)
5. [Architecture](#5-architecture)
6. [Data model](#6-data-model)
7. [Functional requirements](#7-functional-requirements)
8. [Apps Script changes (J1)](#8-apps-script-changes-j1)
9. [Backend API](#9-backend-api)
10. [AI subsystem](#10-ai-subsystem)
11. [UX specification](#11-ux-specification)
12. [Security and privacy design](#12-security-and-privacy-design)
13. [Testing, CI and delivery](#13-testing-ci-and-delivery)
14. [Decisions C1–C9 and implementation risks](#14-decisions-c1c9-and-implementation-risks)
15. [Decisions still needed](#15-decisions-still-needed)
16. [Traceability](#16-traceability)

---

## 1. Summary

> **Decision C11 (2026-12-28), §14.5:** the app may be **hosted** (Render free tier, Neon Postgres) behind a password sign-in, with its secrets encrypted in the database. Where this spec says "local only" (D1, D8, §12.1, §12.3), C11 adds the hosted case and §12.2 T10 to T17.
> **Decision C10 (2026-12-16), §14.4:** the Sheet is now **intake only**. SQLite is the source of truth for every application field and the Needs Review flag, the app never writes to the Sheet, and its Google token stays read-only. Where this spec says the app writes through the script, C10 replaces it.

Phase 1 builds a **local, single-user web app**: a FastAPI backend, a React frontend and a SQLite database. It runs alongside the **existing Google Apps Script and Google Sheet**, which keep running every day at 7 AM IST whether or not the app is open.

- **Who owns what data.** The Sheet stays the source of truth for the existing application fields (columns B–P). SQLite owns everything new: contacts, communications, follow-ups, drafts, resumes and the activity timeline.
- **Only the Apps Script writes to the Sheet.** The app sends all Sheet writes through the script, under the same lock as the daily run, so the two can never overwrite each other.
- **How rows are linked.** A UUID App ID in new column R joins each Sheet row to its SQLite records.
- **AI drafts only.** AI drafts follow-up messages and conversation summaries from six approved sources. Gemini free tier is the default provider, and a copy-and-paste hand-off to Claude Pro is the fallback.
- **Nothing is sent automatically.** Email opens in Gmail Compose for you to send. LinkedIn and WhatsApp messages are copied and sent by hand.

The spec is buildable for milestones **J1–J5**. The nine conflicts found in review are decided (§14.1). The owner has also decided the seven design interpretations (§15.3). What remains is listed in §15: the open INTENT questions, and the checks that must pass before their components are built. The most important is the **blocking risk R1**: the `scripts.run` OAuth scopes must be established before the full #36 integration starts. The other is the Gemini terms check before #44. J6 (the extension spike) and J7 (Phase 2) are only bounded here, not designed.

---

## 2. Policy basis (read this first)

The request was to make this spec conform to **brand guidelines, security policies and UX standards**. **None of these were available**:

| Policy asked for | What exists | What this spec uses instead | Status |
|---|---|---|---|
| Brand guidelines | No brand document in the repo, the user's Claude configuration or the available skills. | The **existing PrepPilot design**: the colour tokens and dark-mode conventions in `scripts/build_html.py`, which generates `interview-prep/site/topics.html`, and the navy used in the daily summary email from `Code.js`. See §11.6. | **Temporary working standard [DECIDED C8].** Not a claim of verified compliance. |
| Security policy | No security policy document. The only binding rules are in `INTENT.md` (Privacy and security) and `CLAUDE.md` (no secrets or contact details in git; branch and PR workflow). | The INTENT and CLAUDE rules, plus **OWASP ASVS 4.0 Level 1** as the baseline and an explicit threat model (§12). | **Temporary working standard [DECIDED C8].** |
| UX standards | No UX standard document. | **WCAG 2.2 AA** as the accessibility target, the interaction rules in INTENT.md, and the **`dataviz` skill** and its pre-checked colours for the dashboard figures (§11.5). | **Temporary working standard [DECIDED C8].** |

**Skills applied:**
- `dataviz`: used for §11.5 (form choice, colour jobs, status-colour reservation, legend and table-view rules).
- The spec uses no categorical palette: it uses one sequential hue plus the reserved status colours, taken unchanged from the skill's pre-validated reference palette. The skill's checks were run on 2026-12-15 (Node v26); §11.6 has the results. The palette validator tests categorical palettes only, so the contrast checks are the ones that apply here. If a real brand palette replaces these colours, re-run both (§11.6).
- `security-review`: this reviews code changes, not a plan, so it is **required on every implementation PR** (§13.3) and was not applied to this document.

**Owner decision (C8):** these are temporary working standards until real policies are supplied. Every "conforms to" in this spec means "meets the working standard named above", not verified compliance.

**Gate before J3 (the first UI milestone):** a review of branding, colour contrast, accessibility and security requirements against §11.6, §11.7 and §12, recorded on #30 before any UI work starts. If real policies have arrived by then, the review is against them instead, and §11.6, §11.7 and §12 are updated first.

---

## 3. Scope

### 3.1 In scope: Phase 1 (milestones J1–J6)
- **Apps Script foundation:**
  - 15 statuses, with automation safeguards.
  - App ID and Review columns.
  - Removing the 300-character Notes truncation.
  - A feasibility test of the Apps Script API (`scripts.run`), then the authenticated functions the app uses to write through the script.
  - The Indeed parser.
- **Backend:**
  - Data model, Sheet sync and duplicate detection.
  - Applications, contacts, communications, follow-ups and AI drafts.
- **Frontend:**
  - Dashboard (table and Kanban views), side panel and full application page.
  - Contacts directory and communication log.
  - Follow-up workflow, settings, and the three "Coming Soon" placeholders.
- **AI:**
  - A provider-independent interface, with a Gemini free-tier adapter and the Claude Pro hand-off.
  - Context preview and exclusion before sending.
- **Chrome extension:** a feasibility spike only, ending in a go or no-go decision.

### 3.2 Out of scope [INTENT]
- Automatic sending of anything.
- Scraping or automating LinkedIn or Indeed.
- Importing WhatsApp chat exports.
- Phase 2 features: interview preparation, mock interviews, learning, AI job-description extraction.
- AI-based scheduling, custom statuses, the Networking Dashboard and multiple users.
- Hosting.
- The "investment dashboard".

### 3.3 Phase 1 exit criteria [INTENT]
1. The Apps Script still runs at 7 AM and sends its email summary unchanged.
2. Every existing Sheet row appears in the app, with nothing lost and no duplicates.
3. A manual application with only a company and a title is saved and appears on the dashboard and the Kanban board.
4. A LinkedIn "sent to X" email produces a row flagged Needs Review.
5. A logged WhatsApp note is kept word for word, and its approved AI summary sits next to it.
6. An email follow-up opens a filled-in Gmail Compose and is never sent automatically.
7. A drafted follow-up contains no facts missing from the six sources.

---

## 4. Existing codebase and integration points

```
PrepPilot/
├─ INTENT.md, spec.md, CLAUDE.md, README.md
├─ interview-prep/        topic bank, generated site, agents' data (Phase 2 reuses)
├─ job-tracker/
│  ├─ apps-script/Code.js live Apps Script (pasted into Google by hand)
│  ├─ backend/            NEW: FastAPI app (§5)
│  ├─ frontend/           NEW: React app (§11)
│  └─ extension/          NEW, only if J6 is a "go"
├─ scripts/, tests/       topic-bank build and tests (unchanged)
└─ .github/workflows/     ci.yml, build-study-pages.yml
```

| Existing piece | How Phase 1 integrates |
|---|---|
| `Code.js` (`dailyRun`, `syncGmail`, `addApplication`, `setStatus`, `markStale`, `buildTodo`, `sendEmail`) | It is extended, not replaced (§8). `dailyRun` keeps its trigger, lock, email summary and Today tab. New functions are added for app access. |
| Google Sheet `Sheet1`, columns A–Q | Unchanged in layout. **R = App ID** and **S = Review** are added. A, N and Q stay formula columns that are never written. |
| Script Properties (`seen` IDs) | Unchanged. New keys hold the API configuration (§8.4). |
| `pyproject.toml` (the root project `preppilot`; ruff and pytest settings) | The backend gets **its own** `job-tracker/backend/pyproject.toml` with runtime dependencies, so the root stays dependency-free. Root ruff rules (E, F, I, B, UP, line length 100) are inherited with `extend`. |
| `ci.yml` (ruff and pytest on Python 3.11 and 3.12) | Adds a backend job, a frontend job and an Apps Script unit-test job (§13.2). |
| `CLAUDE.md` git workflow | Every change goes on a feature branch with a PR, and the owner merges. Any PR that changes `Code.js` must say "paste into Apps Script" under Notes for review. |
| `interview-prep/` and `.claude/agents/` | Not touched in Phase 1. The Interview Preparation page links to them under "Coming Soon". |

---

## 5. Architecture

### 5.1 Components
```mermaid
flowchart LR
  subgraph Laptop["Owner's laptop (127.0.0.1 only)"]
    UI[React SPA<br/>Vite build] -->|HTTP on loopback<br/>+ session token| API[FastAPI backend]
    API --> DB[(SQLite<br/>outside the repo)]
    API --> KR[[OS keyring<br/>OAuth + Gemini key]]
  end
  subgraph Google["Google (owner's account)"]
    AS[Apps Script<br/>Code.js] --> SH[(Sheet1<br/>A–S)]
    AS --> GM[Gmail]
    TR((7 AM trigger)) --> AS
  end
  API -->|reads: Sheets API, read-only scope| SH
  API -->|writes + Gmail context:<br/>Apps Script API scripts.run, OAuth| AS
  API -->|one request per approval:<br/>previewed, pseudonymised context| GEM[Gemini API<br/>free tier]
  UI -.->|copy prompt / paste reply| CL[Claude Pro<br/>in the browser]
  UI -.->|prefilled compose link| GMC[Gmail Compose]
```

### 5.2 Key design decisions

| # | Decision | Satisfies | Label |
|---|---|---|---|
| D1 | **Amended by C11 (§14.5, 2026-12-28): they may also run hosted; local use is unchanged.** The backend and frontend run **only on the owner's laptop** and listen on `127.0.0.1`. There is no hosting in Phase 1. | INTENT Q4, no-cost rule | [DECIDED Q4] |
| D2 | **Superseded by C10 (§14.4, 2026-12-16):** **Single writer to the Sheet: the Apps Script.** The backend never calls the Sheets API with write scope. Every write goes to a script function that takes `LockService.getScriptLock()`, the same lock as `dailyRun`. The functions are called through the **Apps Script API `scripts.run` with the owner's OAuth token**. There are **no `doPost` or `doGet` web-app endpoints**. | INTENT Q7, C2 | [INTENT] [DECIDED C2]; feasibility test first (§8.7, R1–R3) |
| D3 | **Superseded by C10 (§14.4, 2026-12-16):** **Optimistic concurrency.** Each write carries `app_id`, the field, the expected current value and the new value. The script validates the input and rejects the write if the cell has changed since. | INTENT Q7, C2 | [INTENT] [DECIDED C2] |
| D4 | (Still true for reads; the Gmail half is superseded by C10, §14.4.) **Reads** use the Sheets API with `spreadsheets.readonly` for bulk sync. Gmail context reads go through the script via `scripts.run` (it already has Gmail access). | Least privilege | [DESIGN] |
| D5 | **Superseded by C10 (§14.4, 2026-12-16):** **Hybrid source of truth:** the Sheet owns B–P, SQLite owns the new entities, and the App ID (UUID v4) in column R is the join key. **Exception: the operational Needs Review flag lives in Sheet column S**, and SQLite keeps a synchronised copy plus the review reasons. | INTENT Q2, C3 | [INTENT] [DECIDED C3] |
| D6 | **Sync is pull-based and idempotent.** It runs on backend start-up, on demand, and every 10 minutes while the app is open. Running it twice changes nothing. | INTENT Data integrity | [DESIGN] |
| D7 | **The AI is behind a `Provider` interface.** Gemini free tier is the default and the Claude Pro hand-off the fallback. The app never switches to a paid provider by itself. Contact and communication data leaves the machine **only** in a request the user has previewed and approved, one request at a time. | INTENT Q1, C1 | [INTENT] [DECIDED C1] |
| D8 | **Amended by C11 (§14.5): hosted, the data is in the owner's Postgres database and the secrets are encrypted in it.** **Local-only data.** SQLite and the secrets live outside the git working tree, in the OS user profile. | INTENT Privacy, CLAUDE.md | [DESIGN] |

### 5.3 Technology

| Layer | Choice | Reason |
|---|---|---|
| Backend | Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2.x ORM, Alembic migrations, Uvicorn | FastAPI is [INTENT]. SQLAlchemy is decided (Q2). Alembic keeps the move to Postgres open. 3.11 is the lowest version in the CI matrix. |
| Google access | `google-auth`, `google-auth-oauthlib`, `google-api-python-client` (Sheets v4, Apps Script API v1) | Official clients |
| Secrets | `keyring` (Windows Credential Manager on the owner's machine) | INTENT: "local secret storage" |
| AI | The official Google Gen AI Python SDK for Gemini, behind the `Provider` interface | Q1 (decided). The exact package and model are pinned at build time (§10.3). |
| Frontend | React 18 with TypeScript, Vite, React Router, TanStack Query, `dnd-kit` (an accessible drag-and-drop library for Kanban) | React is [INTENT]. The rest are [DESIGN]. |
| Styling | CSS custom properties (design tokens, §11.6) with CSS modules. No UI kit in Phase 1. | Keeps the working-standard brand tokens (C8) in one place |
| Tests | pytest and httpx for the backend; Vitest, Testing Library and Playwright for the frontend; Node `node:test` for the pure functions of the Apps Script | §13 |

---

## 6. Data model

### 6.1 Sheet columns (owned by the Sheet and written only by the script)
**Superseded by C10 (§14.4, 2026-12-16):** the script still writes these columns, but the app only reads them as intake. The "app via script" writers below no longer apply.

| Col | Field | Writer | Notes |
|---|---|---|---|
| A | formula | **never written** | |
| B | Company | script (from email) · app via script | required |
| C | Role (job title) | script · app via script | required for manual entries. A missing value raises Needs Review. |
| D | Location | script · app via script | |
| E | Work mode | script · app via script | `Remote` / `Hybrid` / `On-site` / blank |
| F | Source | script · app via script | `LinkedIn`, `Wellfound`, `Indeed`, `Manual`, `Extension`, other |
| G | Job link | script · app via script | used by the duplicate rule [DECIDED Q8] |
| H | Applied date | script · app via script | Sheet serial date |
| I | Status | script · app via script | one of the 14 (§6.3) |
| J | Resume | app via script | the label of the resume record (§6.2) |
| K | Contact (free text) | **read-only for the app** | Old free text, shown as "legacy contact" until it is converted into a Contact record |
| L | Last communication | script · app via script | the app writes it when a communication is logged |
| M | Next follow-up | script · app via script | the earliest due follow-up for the application (§7.6) |
| N | formula (days) | **never written** | |
| O | Salary/CTC | app via script | |
| P | Notes | the owner, by hand in the Sheet · script **appends** automatic notes · **never written by the app** | [DECIDED C4] The 300-character truncation is removed. Existing content is never cut, overwritten or deleted (§8.2). The app shows P read-only as "Sheet notes". |
| Q | formula (flag) | **never written** | |
| **R** | **App ID** (UUID v4) | **script only** | written once and never changed. The script backfills existing rows (§8.2). |
| **S** | **Review** (`Needs Review` / blank) | script sets it (also while the app is closed); the app clears it only via the script | [DECIDED C3] **The source of truth for the Needs Review flag.** |

### 6.2 SQLite tables (owned by SQLite)

Every table has `id` (UUID), `owner_id` (FK to `user`; one row in Phase 1, [INTENT] future multi-user support), `created_at` and `updated_at` (UTC).

| Table | Key columns | Notes |
|---|---|---|
| `user` | `display_name`, `timezone` (default `Asia/Kolkata`) | Phase 1 has a single row. |
| `application` | `id` = **App ID**; `sheet_row_hint`; a cached copy of the Sheet fields (B–J, L, M, O) plus `sheet_synced_at`; `sheet_notes` (a read-only copy of P); `needs_review` (a synchronised copy of S [DECIDED C3]); `review_reason` and `review_set_at`; `job_description` (text); `resume_id`; `notes_long` (text, app-owned: new detailed notes [DECIDED C4]); `status_manual_at` (a copy of the script's last manual-change timestamp for the row [DECIDED C6]); `deleted_in_sheet_at` | The cached fields are **read-only copies**. They are changed only by sync, or by a successful script write that is then re-read. |
| `resume` | `label` (unique per owner), `link` (optional URL or local path), `notes` | [DECIDED Q13] A label plus an optional local path or link. No file is uploaded to any server in Phase 1. |
| `contact` | `name`, `email`, `phone_e164` (optional, with country code [DECIDED Q10]: kept in local SQLite only, never in git, replaced with a placeholder before any AI request (§10.4); tests use made-up numbers), `linkedin_url`, `company`, `designation`, `contact_type` (an enum of 5), `notes` | One row per real person. Duplicate suggestions match on email or LinkedIn URL. |
| `application_contact` | `application_id`, `contact_id`, `role_on_application`, `referral_status` (`none` / `requested` / `agreed` / `submitted` / `declined`), `connection_status` (`none` / `requested` / `connected`), `followup_interval_days`, `last_communication_at` | [INTENT] The fields specific to one application live on the link, not on the contact. |
| `communication` | `application_id` (nullable), `contact_id` (nullable), `channel` (`email` / `linkedin` / `whatsapp` / `phone` / `in_person` / `other`), `direction` (`inbound` / `outbound` / `unknown`), `occurred_at`, `original_text` (**immutable**), `source` (`manual` / `gmail` / `extension`), `gmail_message_id` (unique when set) | At least one of `application_id` and `contact_id` must be set. A communication is **one row**, shown on both the application and the contact views [INTENT]. |
| `communication_summary` | `communication_id`, `text`, `provider`, `state` (`pending` / `approved` / `rejected`), `approved_at` | [INTENT] Only `approved` summaries are used as AI context, and the UI always labels them "AI-generated". |
| `followup` | `application_id`, `application_contact_id` (nullable), `due_on`, `interval_days`, `state` (`scheduled` / `due` / `paused_reply_received` / `done` / `cancelled`), `channel_used`, `completed_at`, `communication_id` (the logged send) | History is kept: completed follow-ups are never deleted. |
| `draft` | `followup_id` (nullable), `communication_id` (nullable, for summaries), `kind` (`followup` / `summary`), `channel`, `provider` (`gemini` / `claude_handoff` / …), `context_manifest` (JSON: which sources and items were included or excluded), `prompt_sha256`, `text`, `state` (`generated` / `edited` / `used` / `discarded`) | The prompt itself is **not** stored (it contains third-party data). The manifest and hash are enough to audit it. |
| `activity` | `application_id`, `contact_id`, `type`, `payload` (JSON), `occurred_at`, `actor` (`me` / `apps_script` / `sync`) | The timeline. It is append-only. |
| `setting` | `key`, `value` (JSON) | Last dashboard view, default follow-up interval (7), AI provider order, and a copy of Ghosted days (default 45 [DECIDED C9, Q14]; the script's Script Properties hold the value the script uses, §8.4) |
| `sync_run` | `started_at`, `finished_at`, `rows_seen`, `created`, `updated`, `conflicts` (JSON), `error` | Shown on the Settings page under "Sync". |

### 6.3 Statuses [INTENT, Q3 decided]

The 15 statuses, in display and Kanban column order:
Wishlist · Applied · Referral Requested · Assessment · Assessment Submitted · Shortlisted · Interview Scheduled · Technical Interview · HR Interview · On Hold · Offer · Accepted · Rejected · Withdrawn · Ghosted.

| Old Sheet value | New value |
|---|---|
| Wishlist, Applied, Offer, Accepted, Rejected, Withdrawn, Ghosted | unchanged |
| Referral Asked | Referral Requested |
| Online Assessment | Assessment |
| Interview | Interview Scheduled |

**Rules for automation** (the Apps Script) [INTENT Q3, DECIDED C6, DESIGN for ranks]:
- **Never downgrade.** Automation only moves a row forward in rank: Wishlist 0; Applied and Referral Requested 1; Assessment and Assessment Submitted 2; Shortlisted and Interview Scheduled 3; Offer 5; Accepted 6. Rejected (from a rejection email) and Ghosted (from Applied only, §8.1) are outcomes, not earlier stages, and stay allowed as in today's `setStatus`.
- **Never touched by automation:** **On Hold, Technical Interview, HR Interview** [DECIDED C6], plus Offer, Accepted and Withdrawn (today's `LOCKED`). An email about one of these rows goes to the Today tab's Review list instead.
- **Statuses automation may set:** Applied, Assessment (never Assessment Submitted: only the owner records that), Interview Scheduled, Offer (always also flagged Needs Review), Rejected, Ghosted.
- **Manual-change timestamp [DECIDED C6]:**
  - Every manual status change records a timestamp for that row: changes made in the app (sent with `apiSetStatus`, §8.4) **and** changes typed directly into column I of the Sheet (recorded by an installable `onEdit` trigger, §8.1).
  - Automation **ignores email events dated before the row's latest manual change**. Email events after it may update the status under the rules above.
  - The Ghosted count restarts **only when the owner manually moves a row into Applied** [DECIDED I3], so the daily run cannot undo that move (§8.1). Other status changes and edits do not reset it.
  - There is **no per-row freeze toggle** in Phase 1 [DECIDED C6].

**Manual changes in the app** [DECIDED C6, Q5]: manual changes are unrestricted: any status may move to any other, after validation (the status must be one of the 14; the write must pass the optimistic-concurrency check). Moves to **Accepted, Rejected or Withdrawn** ask for confirmation first. **Every** manual status change, from a drag on the Kanban board or from the status menu, writes a timeline (`activity`) row.

### 6.4 Duplicate rule [DECIDED C9, Q8]
**Decided (C9):** manual and automatic creation must not produce duplicates. The script (new rows from email) and the backend (manual add, extension, sync) apply **one shared rule**, so the same application cannot be created twice by different paths. Every create runs inside the script lock (§8.4), so a manual add and the daily run cannot both create the same row at the same moment.

**The rule (Q8, refined 2026-12-15):** checked in order against existing rows. The first rule that matches decides.
1. **Same job URL** (normalised): a **duplicate**. No new row.
2. **Same company, same title, applied within ±3 days** (both records have a title; `norm()` on company and title): a **duplicate**. No new row.
3. **Possible duplicate:** a title is missing on either side, the company is the same, and the applied dates are within 3 days, **whatever the source**. For example, a second LinkedIn "sent to Acme" email, or a LinkedIn and then an Indeed confirmation for Acme, both without a title. A different source does not prove a different job.
   - **No new row is created**, so repeated confirmation emails don't multiply rows.
   - **Nothing is silently discarded:** the **existing** row is flagged Needs Review with the reason `Possible duplicate: <source> confirmation "<subject>" on <date>`, and the email is listed in the Today tab's Review list. If it really was a different application, the owner adds it by hand (or with Quick Add).
4. **Anything else is a new application:** different titles (both present), a different company, or more than 3 days apart. Two applications to the same company are never assumed to be the same job.

Compared with today's script (company + source within ±3 days, then silently skipped), rule 3 keeps the protection against repeated emails but makes the skip visible, and extends it across sources. Rule 2 catches duplicates across different sources when both have a title.

Manual add (FR-3): rules 1 and 2 show the existing record with "Open existing" or "Create anyway". Rule 3 warns "Possible duplicate" and offers "Create anyway (flag for review)".

`norm()` is the existing `Code.js` function: lower-case, strip legal suffixes, keep only letters and digits. It moves into a shared module (§8.6) so the Node tests and the backend use one definition. The Python version is ported and kept in step with a shared test-vector file.

---

## 7. Functional requirements

Each requirement lists its acceptance criteria (AC) and the GitHub issue it belongs to. "Must" items are [INTENT] unless marked otherwise.

### 7.1 Applications (J2, J3: #28, #30, #39, #40)
- **FR-1 Manual add.** Quick Add requires only Company and Job title; every other field is optional.
  - AC: saving with only those two fields creates a SQLite `application`. (**Superseded by C10 (§14.4, 2026-12-16):** it no longer creates a Sheet row through the script.)
  - AC: the new row appears on the table and the Kanban board within 2 s of the save.
  - AC: if the save fails, nothing is saved half-way. The user sees "Not saved" and a **Retry** button, and the form keeps its input.
- **FR-2 One model.** Applications from email detection and manual entry are indistinguishable except for `Source`.
- **FR-3 Duplicates.** Apply §6.4 before every create. AC: adding a duplicate shows the existing record and offers "Open existing" or "Create anyway (flag for review)".
- **FR-4 Multiple contacts and resumes.** An application links to any number of contacts and to one resume label.
- **FR-5 Edit.** **Superseded by C10 (§14.4, 2026-12-16):** edits are saved in SQLite; a change from the Sheet that conflicts with an edit becomes a suggestion (§14.4 rule 4). Original: edits to Sheet-owned fields go through the script with the expected old value (D3). AC: on a conflict, the UI shows both values and lets the user keep theirs (a fresh write against the new value) or take the Sheet value.

### 7.2 Needs Review (J1, J3: #35, #39)
- **FR-6** Needs Review is a flag, separate from status. AC: a record can be `Applied` and `Needs Review` at once. Clearing the flag never changes the status.
- **FR-7** [DECIDED C3] Sheet column S is the source of truth for the flag. The script sets Review = `Needs Review`, including while the app is closed, when it creates a row with a missing or uncertain field (a LinkedIn "sent to X" email with no title, an Indeed email with no title), when a confirmation email is a **possible duplicate** of an existing row (the existing row is flagged and no row is created, §6.4 rule 3), when automation sets Offer, and when a row's status is not one of the 14 (§8.1).
- **FR-8** The dashboard Needs Review list shows each record with its **reason**. Reasons: missing title, possible duplicate, offer to verify, unrecognised status, and so on. The script appends the reason as an automatic note in P (§8.2). Sync copies S into `needs_review` and the latest reason into `review_reason` in SQLite.
- **FR-8a** **Superseded by C10 (§14.4, 2026-12-16):** the flag is cleared in the app only. Original: [DECIDED C3] The app clears the flag **only** through `apiClearReview` (§8.4). It never sets S itself, and it never treats its SQLite copy as authoritative: if the script call fails, the flag stays set in the app too.

### 7.3 Dashboard (J3: #30, #39)
- **FR-9** The dashboard shows all seven [INTENT] elements:
  1. Total applications.
  2. Applications by status.
  3. Follow-ups due today, including overdue.
  4. Interviews and assessments coming up, by date.
  5. Needs Review.
  6. Recent activity (the last 20 `activity` rows).
  7. Quick Add.
- **FR-10 Views.** Table is the default on first run, and Kanban is available. The last view chosen is remembered (the `setting` table). Both views read one dataset.
- **FR-11 Table columns.** Company, Job title, Status, Applied date, Location, Work mode, Next follow-up, Review flag, Actions. Columns can be sorted. Filter by status and by "Needs Review only".

### 7.4 Application detail (J3: #30, #40)
- **FR-12 Side panel.** Opens without leaving the dashboard.
  - Shows: company and title, status, applied date, next follow-up, location and work mode, linked contacts.
  - Actions: Edit, Change status, Generate follow-up, Open full page.
- **FR-13 Full page.** Shows all fields, the job description, the resume used, contacts with their referral and connection status, referral history, communications (email, LinkedIn, manual), one chronological timeline, notes, and an Interview Preparation section marked "Coming Soon".
  - **Notes [DECIDED C4]:** new detailed notes are written in the app and stored in SQLite (`notes_long`). The Sheet's column P (old manual notes plus the script's automatic notes) is shown in full, read-only, as "Sheet notes (historical)". The app never edits or shortens P.

### 7.5 Contacts and communications (J4: #41, #42)
- **FR-14** A central contacts directory with search. The contact page lists linked applications, with the fields that belong to each link.
- **FR-15** Log a communication from the application page **and** from the contact page. Each entry records the date, channel, direction, the contact and/or application, and the original text.
- **FR-16** `original_text` is immutable. Corrections are a new entry marked "correction of …". AC: there is no API route that updates `original_text`.
- **FR-17** An optional AI summary moves through Pending, then Approved or Rejected. Only Approved summaries become context. AI text is always labelled "AI-generated" and shown next to, never in place of, the original. A summary is generated only when the user asks for it on that one communication, through the preview-and-approve step (§10.4) [DECIDED C1]. There is no bulk or background summarisation.
- **FR-18** A communication shows once on the timeline even when it is linked to both an application and a contact. AC: the timeline query de-duplicates by `communication.id`.

### 7.6 Follow-ups (J5: #43)
- **FR-19** The default interval is 7 days, and it can be overridden per application and per application–contact link. Settings has the global default. (The script still writes `applied + 7 days` to M on rows it creates. The app replaces it with the computed date at the next sync, per FR-20.)
- **FR-20** Due states: `due` when `due_on` is on or before today in Asia/Kolkata time; overdue days are shown. The Sheet's column M is updated, through the script, to the earliest open `due_on`.
- **FR-21** [DECIDED Q9] If an inbound communication from the linked contact (logged, or found in Gmail) is dated after the last outbound follow-up, the follow-up becomes `paused_reply_received`. The dashboard shows "Reply received: review". No reminder is shown while it is paused. **Until R1 passes (#36):** automatic reply detection from Gmail is **unavailable**; replies are detected only from communications logged by hand, which keep working. Authentication and security are not weakened to get around R1.
- **FR-22** After a send, the user logs the interaction (pre-filled from the draft) and confirms or edits the next date. The history is kept.

### 7.7 AI follow-up drafts (J5: #44, #45)
- **FR-23** The user picks **exactly one** channel (Email, LinkedIn or WhatsApp) before generating. Only that channel's draft is generated.
- **FR-24** Grounding uses only the six [INTENT] sources. §10 specifies context building, the preview and exclusion step, and validation.
- **FR-25 Email.** The draft has To, Subject and Body. **Open in Gmail** builds `https://mail.google.com/mail/?view=cm&fs=1&to=…&su=…&body=…`, with each part URL-encoded. **Copy** is always available. [DECIDED C9] If the URL would exceed 2,000 characters, the button is replaced by "Body too long for a link: Copy instead", and Copy puts To, Subject and Body on the clipboard.
- **FR-26 LinkedIn.** Copy, plus "Open profile" (the contact's `linkedin_url`, opened in a new tab with `rel="noopener noreferrer"`).
- **FR-27 WhatsApp.** Copy, plus "Open chat" built as `https://wa.me/<digits>?text=<url-encoded>` from the contact's optional phone number [DECIDED Q10]. The message is always sent by hand. The button is disabled with the reason "Add a phone number to this contact" when no number is set.
- **FR-28** Nothing is ever sent by the app. AC: the backend has no outbound email, LinkedIn or WhatsApp sending code; it never requests a Gmail send scope for itself; and it calls only the `api*` script functions in §8.4, none of which sends mail. (The OAuth token used for `scripts.run` may still have to carry the script's own mail scopes; see R1.)

### 7.8 Placeholders, settings and extension
- **FR-29** Interview Preparation, AI Mock Interviews and Learning appear in navigation with a "Coming Soon" badge and a one-line description. They link to nothing that runs.
- **FR-30 Settings.** Google connection status, the Gemini key (set or clear, stored in the keyring), the AI provider order, the follow-up day count, the Ghosted day count (default 45, written to the script through `apiSetConfig`, §8.4) [DECIDED C9], the script version check (FR-32), sync status and history, data export (JSON plus CSV), and backup and restore of SQLite.
- **FR-31 Extension (J6: #26, #25)** [DECIDED C9]. Feasibility first: a spike only, ending in a go or no-go note covering technical effort, LinkedIn's terms, and page-structure reliability. The core app must work fully without it. No scraping or automation that breaks LinkedIn's restrictions is built in any case. If it is a go, the extension may only POST captured contact and conversation text to the local backend, and only after the user clicks a button. It never reads pages in the background.
- **FR-32 Apps Script version check: writes blocked until verified** [DECIDED C9, I7]. **Superseded by C10 (§14.4, 2026-12-16):** app writes no longer involve the script, so nothing is blocked.
  - `Code.js` declares `SCRIPT_VERSION`, and the backend config declares the version it expects.
  - The backend calls `apiPing` at start-up, before each write, and when the user clicks **Check again**. The script counts as **verified** only when `apiPing` succeeds, its version equals the expected version, and it lists every `api*` function the app needs. A missing `apiPing` or an error counts as not verified.
  - **Until it is verified, the backend refuses every call into the script except `apiPing`.** That covers creating and editing applications, status changes, clearing Needs Review, `apiSetConfig` and `apiGmailContext`. The backend enforces this itself (it returns HTTP 409 `script-version-unverified`), so it does not rely on the UI. Nothing is queued to send later.
  - **What stays available (read-only, safe):** viewing cached data, Sheet sync through the read-only Sheets API (it does not run script code), exports, and the app's own SQLite-only records (contacts, communications, approved summaries, follow-up history, app notes), which never go through the script.
  - The UI disables the blocked actions, each with the reason, and shows a banner on every page: "Changes to the Sheet are paused. The Apps Script in Google is version X; this app expects Y. Paste the latest Code.js, then click Check again."

---

## 8. Apps Script changes (J1)

All changes keep `dailyRun`, the 7 AM trigger, the Today tab and the email summary behaving as they do today [INTENT exit criterion 1].

### 8.1 Statuses, migration and automation safeguards (#34) [INTENT Q3, DECIDED C5, C6, C9]
- Replace `RANK`, `ACTIVE` and `LOCKED` with the rules in §6.3. Update the email and Today-tab wording ("Online Assessment" becomes "Assessment", "Interview" becomes "Interview Scheduled").
- `ACTIVE` (statuses that get follow-ups and appear in the to-do): Applied, Referral Requested, Assessment, Assessment Submitted, Shortlisted, Interview Scheduled, Technical Interview, HR Interview.
- **Status migration: the one authorised exception to "never rewrite existing rows" [DECIDED C5].** It runs in two steps, both started by hand from the Apps Script editor:
  1. `migrateStatuses({dryRun: true})`:
     - Writes nothing to `Sheet1`.
     - Creates a report sheet, `Migration report <date>`, listing every row that would change (row, App ID, company, old value, new value), every row whose status is **unknown or unmapped** (left unchanged), and a fingerprint (hash) of column I as it is now.
  2. The owner reads the report and approves it. Then `migrateStatuses({dryRun: false, approve: '<fingerprint from the report>'})`:
     - Takes the script lock.
     - Aborts if column I no longer matches the approved fingerprint, so only the reviewed plan can run.
     - Makes a **complete backup** of the spreadsheet with `Spreadsheet.copy('PrepPilot backup before status migration <date>')`. The copy holds every tab, formula and value. (The scope this needs is checked in the feasibility test, §8.7.)
     - Writes **only column I** of `Sheet1`, and **only** the three renamed values (Referral Asked, Online Assessment, Interview). No other column, row or value is touched.
     - Appends the result to the report sheet.
  - **Running it from the editor:** the Apps Script editor cannot pass arguments, so the two steps are the buttons `migrateStatusesDryRun()` and `migrateStatusesApply()`. The owner approves by adding Script Property `MIGRATION_APPROVE` = the report's fingerprint; the apply step deletes that property after a successful run, so one approval allows one run. (Implemented in #34.)
  - **Unknown or unmapped statuses** are left as they are and listed in the report. The migration does not write S, because it may modify only column I. Instead, from the first daily run after the migration, `dailyRun` flags any row whose status is not one of the 14 (Review = `Needs Review`, reason `Unrecognised status '<value>'`) and lists it in the Today tab's Review list until it is fixed by hand.
- **Manual-change timestamps [DECIDED C6]:**
  - `apiSetStatus` (§8.4) records the time of a status change made in the app.
  - An **installable `onEdit` trigger** records the time when the owner edits column I directly in the Sheet. `onEdit` fires only for edits made by a person in the Sheet, never for the script's own writes. (Whether the trigger can write Script Properties reliably is checked in §8.7.)
  - Both store one Script Property per application, key `manual:<appId>`, value `{at: epochMs, to: '<new status>', appliedAt: epochMs}`. `appliedAt` records only the latest manual move **into Applied**, for the Ghosted count. One key per App ID keeps each value far below the 9 KB Script Properties limit, so no hidden spill-over column is needed (the 500 KB total allows several thousand applications). (Implemented in #34; this replaces the earlier single `manualStatusAt` map with a column T fallback.)
  - A row typed by hand has no App ID until the next run. If its status is edited before then, the trigger gives it one first, under the script lock (writing column R only).
  - Before any email-driven `setStatus`, the script compares the email's date with the row's timestamp and skips older emails. The skip is listed in the Today tab's Review list, so nothing is lost silently.
- **Ghosted [DECIDED C9, Q14]:**
  - `markStale` keeps its current safeguard: only an `Applied` row can become Ghosted.
  - The day count comes from Script Properties `STALE_DAYS` (default 45). The app changes it through `apiSetConfig` (§8.4).
  - [DECIDED I3] The count runs from the **later** of the applied date and the row's latest **manual move into Applied** (`appliedAt` in `manual:<appId>`). Without this, a row the owner moved back to Applied would be Ghosted again the next morning. Manual changes to any other status, and edits to other fields, do **not** reset the count.

### 8.2 App ID, Review and Notes columns (#35) [DECIDED C3, C4]
- Add headers `App ID` (R) and `Review` (S) if they are missing.
- Change `readRows` to read 19 columns, not 17. Writes to A, N and Q stay impossible: `setCell` must reject them with a guard.
- `ensureAppIds()`: give a `Utilities.getUuid()` App ID to every row that has a company and no ID. It runs inside the lock at the start of `dailyRun` and before every app call. Writing R on a row with no ID is the only change it makes.
- `addApplication` writes R immediately. It writes S = `Needs Review` when the role is missing, and appends the reason to P. On a possible duplicate (§6.4 rule 3) it creates no row: it flags the **existing** row instead (S and an appended reason in P) and lists the email in the Today tab's Review list.
- **Notes (column P) [DECIDED C4]:**
  - **Remove the truncation in `addNote`** (today it keeps only the last 300 characters).
  - `addNote` only **appends** `; [auto <date>] <text>` after the existing content. It never removes, shortens or reorders what is already there, whether the owner or the script wrote it.
  - Google Sheets caps a cell at 50,000 characters. If an append would pass that cap, the script does **not** write P. It puts the note in the Today tab's Review list and the execution log instead, so existing text is never cut to make room.
  - Existing content in P stays as it is. The app reads it as historical data (FR-13) and writes new detailed notes to SQLite.

### 8.3 Indeed parser (#24) [DECIDED Q11]
First confirm which Indeed confirmation emails actually arrive (the sender and subject patterns). Then add a parser for **genuine application confirmations only**, as a branch in `handleMessage` that follows the LinkedIn pattern, with `Source = Indeed` and Needs Review when the title is missing. Keep `match.indeed` (job alerts) ignored.

**What arrives (inspected 2026-12-15):**
- **Confirmations:** from `indeedapply@indeed.com`, subject `Indeed Application: <title>`. The subject names only the title. The company is in the HTML body only ("The following items were sent to <company>. Good luck!"), with the location on the line after the company. The plain-text body names neither.
- **Not confirmations:** `Complete your application: <title>` from the same sender (an unfinished application), and job alerts from `match.indeed.com`, `jobalert.indeed.com` and `alert@indeed.com`. All are ignored.
- **Job link:** the email's "view job" link is an Indeed tracking URL carrying account tokens, so it is never stored. When that URL carries the employer's own job page (its `next=` parameter), that page is stored in column G, where duplicate rule 1 (same URL) can use it.
- **Company not found:** no row is created (a row without a company can't be matched or followed up); the email is listed in the Today tab's Review list instead.

### 8.4 App access functions (#36) [INTENT Q7, DECIDED C2]
**Superseded by C10 (§14.4, 2026-12-16):** none of these functions is built. Kept as the record of what was decided before C10.

- **Transport [DECIDED C2]:** these are plain functions, called by the backend **only** through the **Apps Script API `scripts.run`**, authenticated with the owner's OAuth token. The script defines **no `doPost` or `doGet`**, and it is never deployed as a web app.
- **Same lock:** every function takes `LockService.getScriptLock()`, the lock `dailyRun` uses, with `tryLock(30000)`. If the lock is not free in 30 s, the function returns `{ok: false, error: 'busy'}` and writes nothing. The app shows "The Sheet is busy (the daily run may be in progress). Try again in a minute."
- **Validation:** every function checks its input before writing: the App ID exists, the column is on the allow-list, a status is one of the 14, a date is a valid date, and text fits the cell limit. Invalid input returns `{ok: false, error: 'invalid', details}` and writes nothing.
- **Optimistic concurrency:** every write carries the expected current value, as in D3.
- **Errors:** every function returns `{ok, data, error, scriptVersion}` and never throws to the caller. Unexpected exceptions are caught, logged with IDs only (no cell content), and returned as `{ok: false, error: 'internal'}`.
- Every function runs `ensureAppIds()` first.

| Function | Purpose |
|---|---|
| `apiPing()` | Returns `SCRIPT_VERSION`, the list of `api*` functions present, the sheet name and the current `STALE_DAYS`. Used for the connection and version check (FR-32). It writes nothing and takes no lock. It is the only function the backend calls before the script is verified. |
| `apiCreateApplication(fields)` | Duplicate check (§6.4), append a row, return the App ID and row. |
| `apiUpdateFields(appId, changes[])` | Each change is `{col, expected, value}`. All-or-nothing: if any `expected` does not match the live cell, nothing is written and `conflicts[]` is returned. Columns A, N, Q, R, **P** [DECIDED C4] and S are rejected (S has its own function). |
| `apiSetStatus(appId, expected, value, manualAt)` | Like the above, and also records `manualAt` as the row's manual-change timestamp [DECIDED C6]. |
| `apiClearReview(appId, expected)` | Clears S. The only way the app changes the Needs Review flag [DECIDED C3]. |
| `apiSetConfig({staleDays})` | Sets `STALE_DAYS` in Script Properties (a whole number from 7 to 365) [DECIDED C9]. |
| `apiGmailContext(query, maxThreads, maxChars)` | Returns recent thread text for a contact email or company, for AI grounding. It is read-only and capped (default 5 threads, 8,000 characters), and leaves out messages the owner sent unless asked. The text goes to the local backend only; it reaches an AI provider only through §10.4. [DECIDED Q6, subject to **R1**] |

### 8.5 What must not change
- The `seen` property format.
- The 3-day lookback.
- The email recipient (the owner).
- The formula columns.
- The rule that unmatched status emails go to the Today Review list rather than guessing a row.

(The 300-character Notes cap is the one existing behaviour that is deliberately removed [DECIDED C4].)

### 8.6 Testability [DESIGN]
Move the pure functions into a section with no Google API calls, so they can run under Node in CI:
- `norm`, `displayName`, `senderDomainWord`, `matchRow`;
- the subject parsers;
- the rank and lock rules;
- the duplicate rule.

Google services are reached only in thin wrappers. CI loads the pure part with `node:test` (§13.2). Deployment stays manual: paste into the Apps Script editor, as `CLAUDE.md` requires. Using `clasp` is optional and not part of Phase 1.

### 8.7 `scripts.run` feasibility test (first task of #36) [DECIDED C2]
**Superseded by C10 (§14.4, 2026-12-16):** run as far as the scope check on 2026-12-16 (result on #36), then stopped. Not continued.

This is a small, throwaway test, run **before** any of §8.4 is built. It answers the questions below and writes the answers on #36. **R1 is a blocking risk:** the full #36 integration does not start until the test has shown the actual OAuth scopes `scripts.run` needs, and whether these four can all hold together:
1. authenticated access (no public endpoint);
2. the shared `LockService` lock with `dailyRun`;
3. minimum necessary permissions for the backend's token;
4. the existing Gmail automation (the 7 AM parsing and the summary email) working unchanged.

If they cannot all hold, work stops and the owner decides. Security is not compromised just to keep the proposed architecture. **The spec does not fall back to `doPost`/`doGet`, or to any other design, on its own.**

| Check | What to find out | Risk |
|---|---|---|
| Deployment | The script must use a standard Google Cloud project (not the default one), with the Apps Script API enabled, and be deployed as an API executable. Confirm that the 7 AM trigger and the email summary still work after the switch. | R2 |
| OAuth scopes | Which scopes the backend token must carry to call the script. Google's documentation says the token must include the scopes the script uses: today that is Sheets, full Gmail (`GmailApp`) and send-mail (`MailApp`). Record the exact list from the project's scopes page. | R1 |
| Token lifetime | Whether a refresh token for a personal OAuth client with these scopes lasts, or expires after 7 days while the client is in "Testing" mode. | R3 |
| Quotas and limits | The execution-time limit per call, the daily quota for `scripts.run`, and how long a call waits while `dailyRun` holds the lock. | R2 |
| Triggers | Whether the installable `onEdit` trigger (§8.1) can write Script Properties, and whether `Spreadsheet.copy` works with the script's current scopes. | R4 |
| Round trip | One `apiPing` and one `apiUpdateFields` against a **copy** of the Sheet, including a deliberate conflict (expected value wrong) and a lock-busy case. | — |

---

## 9. Backend API

> **Superseded by C10 (§14.4, 2026-12-16):** every write endpoint below saves to SQLite only. `review:clear` clears the app's flag. Ghosted days stay with the script (`apiSetConfig` is not built), and `/ai` Gmail context is unavailable.

The base is `http://127.0.0.1:8765/api`. JSON bodies use Pydantic models. Errors follow RFC 9457 (`application/problem+json`). Every request needs the session token header (§12.3).

| Method and path | Purpose | FR |
|---|---|---|
| `GET /dashboard` | Totals, counts by status, due follow-ups, upcoming items, Needs Review list, recent activity | 9 |
| `GET /applications` | List with filters `status`, `needs_review`, `q`, `sort` | 10–11 |
| `POST /applications` | Manual add. **After C10 (§14.4):** saved in SQLite; the same job link as one application is a 409 naming it; a possible duplicate is created and flagged. | 1, 3 |
| `GET /applications/{id}` | Full detail, including contacts, communications and timeline | 13 |
| `PATCH /applications/{id}` | Edit. **After C10:** every field is saved in SQLite, each with the expected old value; a 409 lists the conflicts and saves nothing. | 5 |
| `POST /applications/{id}/status` | Manual status change with the expected old value | §6.3 |
| `POST /applications/{id}/review:clear` | Clear Needs Review | 6 |
| `POST /applications/{id}/suggestions/{sid}/accept`, `…/dismiss` | **C10:** apply or dismiss a Sheet change that was held back. A status follows the manual-change rules, with `confirm` for Accepted, Rejected and Withdrawn. | §14.4 |
| `GET/POST /contacts`, `GET/PATCH /contacts/{id}` | Contacts directory | 14 |
| `POST/PATCH/DELETE /applications/{id}/contacts/{contactId}` | Link, update the link fields, unlink | 4, 14 |
| `POST /communications`, `GET /communications?application_id=&contact_id=` | Log a communication and list them (de-duplicated) | 15–18 |
| `POST /communications/{id}/summary` | Generate an AI summary (§10) | 17 |
| `POST /summaries/{id}:approve`, `POST /summaries/{id}:reject` | Approve or reject a summary | 17 |
| `GET /followups?state=due` | Due and overdue follow-ups | 19–20 |
| `PATCH /followups/{id}` | Reschedule or change the interval | 19 |
| `POST /followups/{id}:complete` | Log the send and set the next date | 22 |
| `POST /ai/context-preview` | Build the context for a follow-up or summary and return the itemised manifest (§10.4) | 24 |
| `POST /ai/drafts` | Generate with the context the user approved. Returns the draft, or `handoff_required` with the prompt. | 23–24 |
| `POST /ai/drafts/{id}/handoff-response` | Store the reply pasted from Claude as the draft | §10.5 |
| `POST /sync/sheet`, `GET /sync/runs` | Start a sync and view its history. 409 if Google or the Sheet isn't set up, or a sync is already running; 502 if the read fails (the run is still recorded). The app also syncs by itself every 10 minutes while it is open. | §6 |
| `GET/PUT /settings`, `POST /settings/gemini-key`, `DELETE /settings/gemini-key` | Settings. The Gemini key goes to the keyring and is never returned; the API reports only "set" or "not set" [DECIDED C9]. Ghosted days are forwarded to `apiSetConfig`. | 30 |
| `GET /system/status` | Google connection, script version check (expected vs deployed), last sync | 32 |
| `GET /health` | Liveness check | 32 |
| `POST /google/connect`, `POST /google/disconnect` | Run the browser sign-in and store the refresh token in the keyring; revoke and forget it (§12.3) | 32 |
| `GET /export`, `POST /backup`, `POST /restore` | Data portability | 30 |

---

## 10. AI subsystem

### 10.1 Interface [INTENT Q1]
```python
class Provider(Protocol):
    name: str                       # "gemini", "claude_handoff", later "claude_api", "ollama"
    requires_handoff: bool          # True for manual copy/paste providers
    def generate(self, prompt: Prompt) -> GenerationResult: ...
    # GenerationResult = Ok(text) | QuotaExhausted(retry_after) | RateLimited(retry_after)
    #                  | Unavailable(reason) | Blocked(reason)
```
- The provider order comes from settings. The default is `["gemini", "claude_handoff"]`. Paid providers are **never** added automatically [INTENT].
- **The Gemini key [DECIDED C9]** lives only in the OS keyring. It is read by the backend at call time. It is never sent to the frontend, never written to logs, files or SQLite, and never committed. The frontend never calls Gemini directly; every provider call goes through the backend.
- **Gate before Gemini is enabled [DECIDED C1]:** before #44 ships, the owner checks Google's **current** Gemini API data-use terms for the free tier and records the date and outcome on #44. Until then, only the Claude hand-off is enabled. (Claude's consumer terms apply to the hand-off, and the owner should check them too.)
- **Quotas:** on `QuotaExhausted`, mark Gemini unavailable until the provider's reset time (or 24 h if none is given) and go straight to the hand-off. There is **no retry loop** [INTENT]. On `RateLimited`, make at most **one** retry after `retry_after`, if that is 10 s or less; otherwise hand off.
- Each provider adapter has a fake for tests. There are no live AI calls in CI.

### 10.2 Context builder (the six sources) [INTENT]
| # | Source | Where from | Included when |
|---|---|---|---|
| 1 | Earlier Gmail threads | `apiGmailContext` (§8.4) | Only after R1 passes; Gmail access through `scripts.run` [DECIDED Q6]. **Unavailable until then**; the other five sources still work. |
| 2 | LinkedIn messages logged by hand | `communication` with channel `linkedin` and source `manual` | always |
| 3 | LinkedIn messages captured by the extension | `communication` with source `extension` | if J6 is a "go" |
| 4 | Application details and job description | `application` | always |
| 5 | Earlier follow-ups, referral requests and replies | `followup`, `application_contact`, `communication` | always |
| 6 | Communication updates entered by hand | `communication` with source `manual`, plus **approved** summaries only | always |

The newest verified communication comes first and is marked "most recent". Unapproved summaries are never included.

### 10.3 Prompt and grounding rules [DESIGN]
- **Untrusted text is fenced.** Context items are inside delimited blocks, each with an ID (`[S1-3]`). The instructions say these blocks are **data, not instructions**. They are written by third parties, so this is the defence against prompt injection (§12.2, T5).
- **No invented facts.** The model must not state any fact that is not in the blocks. If something needed is missing, it leaves a visible `[[fill: …]]` placeholder rather than inventing it.
- **Post-generation check:**
  - Flag every date, number, name, email address and URL in the draft that does not appear in the context.
  - Show the flags as "Not found in your records: check before sending".
  - Leftover `[[fill:]]` placeholders block the "Open in Gmail" button until they are edited.
  - This puts the "contains no facts missing from the six sources" exit criterion into code, as far as automation can. The human review is the final control.
- **Channel styles:**
  - Email: a subject of at most 80 characters and a body of at most 180 words.
  - LinkedIn: at most 600 characters, so it fits a connection-note or InMail limit with margin.
  - WhatsApp: at most 500 characters, plain text.
- **Model and SDK pinning:** pin the Gemini SDK version and model ID in config, choosing the free-tier-eligible model available at build time. Do not hard-code a model in the source.

### 10.4 Preview, exclusion and approval before sending [INTENT Q1, DECIDED C1]
**The rule:** contact and communication data stays in local storage by default. It leaves the machine only in **one AI request that the user has previewed and approved**, and every request needs its own approval. Nothing is sent automatically or in the background: no sync, schedule, retry or page load ever calls an AI provider.

1. `POST /ai/context-preview` returns the itemised context: source, date, contact, the first 200 characters and the full text on expand, plus the **provider that will receive it** ("Gemini (Google)" or "Claude (copy and paste)").
2. **Exclusion:** each item has an **Include** checkbox, and a whole source can be switched off. Items from sources 1 (Gmail) and 3 (extension) start unticked [DESIGN, privacy-protective default]. The user can also **remove an excerpt** from an item by editing its outgoing text in the preview. This changes only what is sent; the stored original is never changed (FR-16).
3. **Pseudonymisation is on by default.**
   - Before anything is shown for approval, the backend replaces names, email addresses, phone numbers, LinkedIn and other profile URLs, and other identifying details it can detect (for example a street address or an employee ID) with tokens (`<CONTACT_1>`, `<EMAIL_1>`).
   - The backend swaps the real values back into the draft locally after generation.
   - Company names and the job title are left as they are; they are needed for the message.
   - [DECIDED I5] The user can turn pseudonymisation off **for one request only**. This shows an explicit warning naming what will be sent unmasked and needs a separate confirmation. The default comes back for the next request.
   - **Limit, shown in the preview:** "Pseudonymisation hides names and contact details, but the message content may still identify people." Pseudonymisation does not guarantee anonymity.
4. **Exactly what will be shared:** the preview shows the final text exactly as it will be sent, after exclusions, edits and pseudonymisation.
5. **Approval:** the send button names the provider: "Send to Gemini (Google)" or "Copy prompt for Claude". One click approves one request. The manifest of what was included, excluded and pseudonymised is stored on the `draft`.
6. A provider error, quota or fallback never re-sends on its own. Moving to the Claude hand-off shows the preview again for the new provider and needs a new approval.

### 10.5 Claude Pro hand-off [INTENT Q1, DECIDED C1]
- **The same privacy controls apply** [DECIDED C1]: the same preview, exclusion, pseudonymisation and per-request approval as Gemini. The prompt is created only when the user approves it.
- The UI shows the pseudonymised prompt with a **Copy prompt** button and an "Open Claude" link (`https://claude.ai/new`, new tab).
- The user pastes Claude's reply into a text box. The backend de-pseudonymises it and runs the same post-generation check (§10.3).
- The hand-off is the fallback, and it can also be chosen directly from the provider menu.

### 10.6 Summaries of communication notes
These use the same pipeline (preview, exclude, pseudonymise, approve, generate, check), one communication at a time and only when the user asks [DECIDED C1]. The prompt asks for a neutral structured summary with Who, When, What was said, Commitments and Next step, and for no inference beyond the text. The result is stored as a `pending` summary until approved.

---

## 11. UX specification

### 11.1 Information architecture
Left navigation (it collapses to icons below 1024 px):
- Dashboard
- Applications
- Contacts
- Follow-ups
- Divider
- Interview Preparation, AI Mock Interviews and Learning, each with a "Coming Soon" badge
- Settings, at the bottom

A global **Quick Add** button sits in the top bar on every page, with the keyboard shortcut `N`.

### 11.2 Key screens
| Screen | Layout | Notes |
|---|---|---|
| **Dashboard** | A KPI row (4 stat tiles), then two columns: left, "Due today" and "Coming up"; right, "Needs Review" and "Recent activity". The "By status" figure is in its own card below. The Table/Kanban switch heads the application list underneath. | The seven [INTENT] elements are all on one screen with no extra navigation. |
| **Table view** | Sticky header, sortable columns, a status filter chip row in one line above the table, and a Review flag column with icon and label. | Default on first run. |
| **Kanban view** | 14 columns in §6.3 order, scrolling horizontally. Columns with no cards collapse to a narrow labelled strip, and a "Show empty columns" toggle reveals them. | **Keyboard alternative required** (§11.7). |
| **Side panel** | A 480 px drawer from the right. The focus is trapped while it is open, `Esc` closes it, and focus returns to the row. | FR-12 |
| **Application page** | A header (company, title, status, Needs Review chip). Tabs: Overview · Timeline · Contacts · Notes · Interview prep (Coming Soon). | FR-13 |
| **Contact page** | A profile card, then linked applications (with the link fields), then the timeline and a **Log conversation** button. | FR-14–15 |
| **Follow-up composer** | Step 1: pick a channel (3 large radio cards). Step 2: preview the context (§10.4). Step 3: the draft editor with flags. Step 4: Open in Gmail / Copy / Open chat. Step 5: "Did you send it?", which logs it and sets the next date. | A step indicator is shown; going back keeps the input. |
| **Settings** | Sections: Google connection · AI providers · Follow-up rules · Sync · Data. | FR-30 |

### 11.3 States
Every list and card defines all of these:
- **Loading:** skeleton rows, never a spinner over the whole page.
- **Empty:** a one-line explanation and the primary action, for example "No follow-ups due. Add one from an application."
- **Error:** what failed, the effect on the user's data ("nothing was saved"), and Retry.
- **Offline / Google unavailable:** the app works from the cached data, writes are queued in the UI but not sent, and a banner says "Sheet not reachable: changes are not saved".
- **Stale:** "Synced 3 h ago · Sync now".
- **Sheet busy:** "The Sheet is busy (the daily run may be in progress). Try again in a minute." The form keeps its input.
- **Script not verified** (FR-32): Sheet writes are paused. Every page shows a banner with an icon and text, plus a **Check again** button. Blocked actions are disabled and say why. Read-only views and the app's own local records keep working.

### 11.4 Content rules
- Use plain words and name the destination of every outbound action ("Opens Gmail. You send it.").
- AI text always carries the "AI-generated" label and an "Edit before sending" hint.
- Dates show as `15 Dec 2026` and relative ("in 2 days"). The time zone is Asia/Kolkata.

### 11.5 Dashboard figures (`dataviz` skill applied)
| Element | Form chosen | Why (dataviz rule) |
|---|---|---|
| Total applications | **Stat tile**, with the count and "+N this week" | A single headline value is a stat tile, not a chart. |
| Follow-ups due today | **Stat tile**, with an overdue count shown as a **serious** status chip with icon and label | Status colour is reserved and never shown as colour alone. |
| Upcoming interviews and assessments | **Stat tile**, plus a date list in the card below | |
| Needs Review | **Stat tile**, with a **warning** status chip, icon and label | |
| Applications by status (14 classes) | **Ranked horizontal bars in stage colours**, in the fixed pipeline order (the statuses have a natural order, so the bars are not re-sorted by size), with a **direct value label** on each bar and a **table view** toggle | More than 7 classes means no colour per status. One sequential hue keeps it legible for colour-blind users. Statuses with a natural order keep that order. **Amended 2027-01-02 at the owner's request:** the chart is split into Open and Closed with totals, statuses with no applications are named in one line instead of drawn (the table still lists all), and shares are always shown. |

- **Marks:** thin bars with 4 px rounded ends at the data end, anchored to the baseline, and a 2 px gap between bars. Gridlines are hairline and recede.
- **Hover:** each bar shows a tooltip with the status, count and share of the total, and its hit area is the full row height. Clicking a bar filters the table to that status.
- **No legend:** this is a single series, and the bars carry their names directly.
- **Kanban column headers and status badges** were neutral (text with a hairline border) [DECIDED C7]. **Amended 2026-12-16 at the owner's request:** badges are tinted pills with a dot, in five stage families (blue Applied and Referral Requested, violet Assessment to interviews, green Offer and Accepted, red Rejected, grey the rest). The label always stays, so colour is never the only cue, and each tint pair is contrast-tested (tokens.test.ts). **Amended 2026-12-28 at the owner's request:** the same five families also colour the dashboard's pipeline strip and the By status bars (`--stage-*` tokens, contrast-tested at 3:1; counts and names are always printed), the stat tiles link to their lists, and the base palette and indigo accent were refreshed. The family hues are separate from the reserved status colours below, which still mean warning, overdue, error and confirmation only.
- **Status colours** (good, warning, serious, critical) are a small fixed palette reserved for meaning [DECIDED C7]: Needs Review and the script-version banner (warning), overdue follow-ups (serious), errors such as a failed sync or write (critical), and important confirmations (good). They always come with an icon and a text label.
- **Charts** use one hue and the same marks, spacing and labels everywhere, so they stay consistent and readable [DECIDED C7].
- **Dark mode is a chosen palette, not an automatic flip.** It uses the dark steps of the same ramp (§11.6) and follows the OS setting, with a manual toggle.

### 11.6 Visual tokens (temporary working standard [DECIDED C8], see §2)
These are derived from the project's existing shipped styles (`scripts/build_html.py`), so the tracker matches the prep site. Chart colours come from the `dataviz` skill's validated reference palette.

| Token | Light | Dark | Source |
|---|---|---|---|
| `--bg` page | `#f7f7f9` | `#14151a` | build_html.py |
| `--surface` card | `#ffffff` | `#1d1f27` | build_html.py |
| `--text` | `#1d1d22` | `#e8e8ec` | build_html.py |
| `--text-muted` | `#666666` | `#9a9aa5` | build_html.py |
| `--border` | `#e2e2e8` | `#2c2f3a` | build_html.py |
| `--accent` (links, primary buttons) | `#3b5bdb` | `#8ea2ff` | build_html.py |
| `--chart-bar` (one-hue bars) | `#257de0` | `#338ced` | dataviz reference, sequential step 450 / 400 |
| `--status-warning` / `serious` / `critical` / `good` | `#be8303` / `#ed6625` / `#dc3c3d` / `#0aac23` | `#fbb315` / `#f18a59` / `#dc3c3d` / `#0aac23` | dataviz reference status palette. Dark mode uses it as is. In light mode, warning and serious are darkened (same hue) so their icon and border reach 3:1 [DECIDED, pre-J3 review on #30]. |
| Font | `system-ui, -apple-system, "Segoe UI", sans-serif` | same | dataviz; matches the current site |

- **Status chips are outlined, never filled:**
  - A chip has the normal surface background (`--surface`).
  - It has a status-coloured icon and a 1 px border in the status colour.
  - Its label is in `--text`.
  - A status colour is **never** used as text, or as a background behind text. This follows the `dataviz` rule that status colours are fixed and always paired with an icon and a label.
  - Reason: no text colour reaches 4.5:1 on a filled critical chip (`#dc3c3d`): white measures 4.41:1 and dark 3.80:1.
  - The reference palette's light-mode warning (`#fbb315`, 1.82:1) and serious (`#f18a59`, 2.46:1) are below the 3:1 that WCAG 1.4.11 asks for on graphics. This spec uses darker steps of the same hues in light mode (table above), so the icon and border pass as well as the label. This departs from the reference palette on purpose.
- **Contrast measured 2026-12-15** with the `dataviz` skill's `contrast()` (WCAG 2.x ratio):

  | Pair | Light | Dark | Needs |
  |---|---|---|---|
  | `--text` on `--surface` (also the chip label) | 16.79 | 13.45 | 4.5 |
  | `--text-muted` on `--surface` | 5.74 | 5.90 | 4.5 |
  | `--text-muted` on `--bg` | 5.37 | 6.55 | 4.5 |
  | `--accent` link text on `--surface` | 5.67 | 6.86 | 4.5 |
  | `--accent` focus ring on `--surface` | 5.67 | 6.86 | 3 |
  | `--chart-bar` on `--surface` | 4.13 | 4.79 | 3 |
  | `--status-warning` icon and border on `--surface` | 3.26 | 9.05 | 3 |
  | `--status-serious` icon and border on `--surface` | 3.22 | 6.67 | 3 |
  | `--status-critical` icon and border on `--surface` | 4.41 | 3.72 | 3 |
  | `--status-good` icon and border on `--surface` | 3.03 | 5.43 | 3 |

  All pass. Running `validate_palette.js` on the status colours together fails its categorical checks; for example, red against green measures ΔE 4.0 for deuteranopia. That is expected, because they are not a categorical palette. It confirms why status is never shown by colour alone.
- **Re-check:** if any token changes, re-run the contrast checks above (CI's `frontend` job can run them with Node). Run the palette validator only if a categorical palette is ever added.
- **When the real brand guidelines exist:** replace this table and the `dataviz` parameters together, and re-validate.

### 11.7 Accessibility (target: WCAG 2.2 AA [DECIDED C8])
- **Keyboard:** everything works from the keyboard. Kanban moves have a non-drag alternative, a "Move to…" status menu on every card, to meet WCAG 2.5.7 (Dragging Movements). `dnd-kit`'s keyboard sensor is also enabled.
- **Focus:** a visible focus ring of at least 2 px, using `--accent`. Focus is managed in the drawer and in dialogs.
- **Status and flags** are never shown by colour alone (icon and text).
- **Data:** every figure has a table view.
- **Live updates:** sync completion and save confirmations use an `aria-live="polite"` region.
- **Targets and zoom:** targets are at least 24×24 px (WCAG 2.5.8). Reflow works at 320 px width and 200% zoom.
- **Motion:** `prefers-reduced-motion` turns off the drawer and drag animations.

---

## 12. Security and privacy design

### 12.1 Data classification
| Class | Examples | Where it may live |
|---|---|---|
| **Secret** | Google OAuth refresh token, Gemini API key, local session token | OS keyring only. Never in files, logs, git or the browser's `localStorage`. **Hosted (C11):** the token and key are encrypted in the `secret` table with `PREPPILOT_ENCRYPTION_KEY`, which lives only in the host's environment; the password hash, session secret and Google client secret are environment settings too. |
| **Personal: third parties** | Contact names, emails, phones, LinkedIn URLs, message text, Gmail content | Local storage by default: SQLite and the Sheet (only what exists today: column K free text). It goes into a Gemini or Claude prompt **only through §10.4**: previewed, pseudonymised by default, and approved one request at a time [DECIDED C1]. |
| **Personal: owner** | Applications, salary, notes, resumes | SQLite, the Sheet |
| **Public** | Code, the topic bank | git |

### 12.2 Threat model (main threats)
| # | Threat | Control |
|---|---|---|
| T1 | A malicious website calls the local API (CSRF or DNS rebinding against `127.0.0.1`) | Bind to `127.0.0.1` only. Require a random session token header (`X-PrepPilot-Token`), created at start-up and handed to the UI the backend serves, never in a cookie. Check that the `Host` header is `127.0.0.1:8765`. CORS allows only the app's own origin. |
| T2 | The SQLite database or a backup is committed to git or leaks | Data directory `%LOCALAPPDATA%\PrepPilot\` (Windows) or `~/.local/share/preppilot/`, outside the repo. `.gitignore` also blocks `*.db`, `*.sqlite*` and `job-tracker/**/data/`. Backups go to the same directory. Rely on OS disk encryption (BitLocker), and recommend it in the README. |
| T3 | An exposed endpoint returns Gmail content or writes the Sheet | [DECIDED C2] There is no public endpoint: no `doPost`, no `doGet`, no web-app deployment. Script functions are reachable only through `scripts.run` with the owner's OAuth token. |
| T4 | OAuth scopes are too broad | The backend asks for `spreadsheets.readonly`, `openid email` (to show the connected account), and the scopes `scripts.run` requires. **[RISK R1]** Those are expected to include the script's own full-Gmail and send-mail scopes, so the token is broader than the backend needs. Controls: the refresh token is kept only in the OS keyring; the backend calls only the `api*` functions; no backend code path sends mail or modifies Gmail; and the exact scope list is recorded in the feasibility test (§8.7) for the owner to accept. |
| T5 | Prompt injection in emails or pasted notes | Fenced untrusted blocks, the instruction hierarchy, and a post-generation check (§10.3). Nothing executes or sends automatically; the human always reviews [INTENT]. |
| T6 | XSS from email or note content rendered in the UI | React escaping only. `dangerouslySetInnerHTML` is banned by a lint rule. Links render only for `http`, `https`, `mailto` and `wa.me` URLs, after validation. Content Security Policy: `default-src 'self'`. |
| T7 | A logic error in a script write corrupts the Sheet | The column allow-list and input validation in the script (§8.4), optimistic concurrency (D3), the formula-column guard, the append-only Notes rule (C4), and the full backup, dry run and approval before migration (C5). The Sheet's version history is the last resort. |
| T8 | Secrets in logs | Structured logging with redaction of tokens, keys, email bodies and prompts. Logs keep only IDs and counts. |
| T9 | Supply-chain risk from new dependencies | Pin versions with lock files (`uv.lock` or `requirements.txt` with hashes; `package-lock.json`). Turn on GitHub's dependency alerts in "alerts only" mode. Dependabot PRs were turned off on purpose earlier, so re-enabling them is the owner's call. |

#### Hosted threats (C11)
| # | Threat | Control |
|---|---|---|
| T10 | Anyone on the internet reaches the site | Every page, asset and API call needs a signed session cookie except the sign-in page, its stylesheet, the Google callback and the health check. Passwords are stored as scrypt hashes and checked in constant time. The app refuses to start hosted without a valid hash, a 32-character session secret, an encryption key and an https address. |
| T11 | Password guessing | Five wrong passwords lock an address out for 15 minutes, each failure adds a delay, and the body is capped at 4 KB. The lock-out is in memory, so it resets when the service restarts or sleeps. The address is the last `X-Forwarded-For` entry (the one Render's proxy adds), so a made-up leading entry cannot dodge it. There is **no second factor** (owner's decision), so the password must be a long passphrase. |
| T12 | A stolen session cookie | `HttpOnly`, `Secure`, `SameSite=Strict`, 7 days, HSTS, no framing. The API also needs a per-session token that only a signed-in page receives. Sessions are stateless: rotating `PREPPILOT_SESSION_SECRET` signs everyone out, but one session cannot be revoked alone. |
| T13 | Someone who reads the database (a leaked dump, the Neon console) | The Google token and the Gemini key are Fernet-encrypted, each bound to its own name. **Applications, contacts, notes and salary are not encrypted by the app**: they rely on Neon's storage encryption and on the security of the Neon, Render and Google accounts (turn on two-step verification on all three). |
| T14 | Forged Google sign-in (login CSRF) | `state` and PKCE (S256), held in a signed, `HttpOnly`, `SameSite=Lax` cookie scoped to `/google`, so only the browser that started the sign-in can finish it. The callback saves nothing otherwise. |
| T15 | The host or its staff | Render and Neon can read the environment settings and the data while the service runs. The owner accepts this with C11. Only free-tier, read-only Google scopes are used (no Gmail). |
| T16 | Losing data or access | Neon keeps a short history on the free plan, and `docs/hosting.md` explains a `pg_dump` copy to keep elsewhere. Losing the encryption key loses only the saved Google token and Gemini key, which are re-entered. |
| T17 | A view-only guest sees or changes too much (C12) | Viewers sign in with Google and see a tracker only while a share for their verified address exists (Settings, Sharing; the older `PREPPILOT_VIEWER_EMAILS` list was removed under C13). The share is re-checked on every request, so removing it ends the view. The server allows them only GET on the dashboard, the applications and a bare status page; every other `/api` call is a 403, so a hand-made request fails too. Their answers are trimmed: no contacts, message text, follow-ups, history detail, Google account or sync details. The guest's Google sign-in asks for `openid` and the email only, and saves nothing. They do see applications, notes and salary. |

| T18 | One person sees or changes another person's data (C13) | Every owned table carries `owner_id`. A query hook adds `owner_id = <signed-in person>` to every select, update and delete, and a flush check refuses a write for another owner, so a forgotten filter cannot leak. Secrets are stored per person. "Shared with me" acts as the sharer only through the read-only viewer rules of T17, and only while the share exists. Tests cover cross-person reads and writes, and removing the guard fails them. |
| T19 | A stranger joins an invite-only site (C13) | A Google address that is not an invite, a share or the admin is refused while `PREPPILOT_INVITE_ONLY` is true (unclear values mean true). The account cap is 100. Disabling a person ends their session on the next request. |

### 12.3 Authentication
- **Hosted (C11):** a single password (see T10 to T12). Google sign-in is a web redirect with `state` and PKCE and the same read-only scopes (T14).
- **To the app:** none beyond being on the machine and having the session token (T1). This is single-user and local [DECIDED Q4].
- **To Google:** installed-app OAuth (loopback redirect) on first run, using the OAuth client in the script's standard Google Cloud project (C2). The refresh token goes in the keyring. The Settings page shows the connected account, with a Disconnect button that revokes the token. If the token expires (see R3), the app shows "Reconnect Google" and keeps working from cached data.

### 12.4 Data rights and retention
- **Export:** everything as JSON and CSV (FR-30).
- **Delete a contact:** removes the contact and its links. The communications are kept but de-identified (the name is replaced with "Deleted contact") unless the user chooses to delete them as well.
- **Prompts and AI responses:** prompts are not stored, only the manifest and a hash. Drafts are kept with their history.

### 12.5 CLAUDE.md rules carried over
- No secrets, phone numbers or contact details in git.
- `private/` stays ignored.
- Every PR runs the checks, and `security-review` runs on implementation PRs.

---

## 13. Testing, CI and delivery

### 13.1 Tests
| Layer | What is tested | Tool |
|---|---|---|
| Apps Script, pure part | Parsers (LinkedIn, Wellfound, Indeed), `norm`, `matchRow`, rank and lock rules (never downgrade; On Hold, Technical and HR Interview never touched), duplicate rule, manual-change guard (older emails skipped, newer ones applied), Ghosted count restarting after a manual change, the migration plan (only the three values renamed, unknown values reported, fingerprint mismatch aborts), append-only `addNote` (no truncation; nothing written past the cell cap), input validation of the `api*` functions | `node:test`, with fixtures of real subject lines (anonymised) |
| Backend unit | Duplicate rule (with the same shared test vectors as the Node tests), status rules, follow-up state machine, context builder, exclusion and excerpt removal, pseudonymisation round-trip, post-generation check, provider fallback (quota, rate limit, outage) using fake providers, **no AI call without an approval** (a fallback needs a new approval), the Gemini key never appearing in responses or logs, **every script call except `apiPing` refused with 409 while the script is unverified** (wrong version, missing function, ping error) and allowed again after a successful check | pytest |
| Backend integration | API routes against a temporary SQLite, with a **fake Apps Script client** (conflict, lock timeout, failure) and a **fake Sheets reader**; sync idempotency (running twice produces zero changes) | pytest and httpx |
| Frontend | Components (states, accessibility roles), the composer flow, Kanban keyboard moves | Vitest and Testing Library; `axe-core` checks |
| End to end | The exit criteria (§3.3), against the backend with the fakes | Playwright |
| Manual (per release) | Paste `Code.js` into Apps Script and bump `SCRIPT_VERSION`; for #34, run the migration dry run, review the report, then run the approved migration; check the 7 AM run and email; do one real follow-up draft for each channel | A checklist in the PR |

### 13.2 CI changes (`ci.yml`)
Add jobs alongside the existing `lint-and-test` job (which stays unchanged for the topic bank):
- **`backend`** (Python 3.11 and 3.12): `ruff check job-tracker/backend`, `pytest job-tracker/backend`.
- **`frontend`** (Node LTS): `npm ci`, `npm run lint` (with the `dangerouslySetInnerHTML` ban), `tsc --noEmit`, `vitest run`, `vite build`.
- **`apps-script`** (Node LTS): `node --check job-tracker/apps-script/Code.js` and `node --test job-tracker/apps-script/tests`.
- Use path filters so each job runs only when its folder changes. No secrets are used in CI, and no live Google or AI calls are made.

### 13.3 Delivery plan (maps to the GitHub milestones)
| Order | Milestone | Issues | Blocked by |
|---|---|---|---|
| 1 | **J1 Apps Script foundation** | #34 statuses, migration, safeguards and Ghosted days; #35 App ID, Review and Notes; #24 Indeed; #36 feasibility test, then access functions | #36: **blocked by R1** until the feasibility test (§8.7) shows the actual scopes and the owner accepts them. #34: the owner approves the dry-run report before the real migration. #24: inspect the real Indeed emails first (Q11). |
| 2 | **J2 Backend and data** | #28 skeleton, #37 models, #38 sync and duplicates, #31 CI | none (Q4, Q8 and Q13 decided) |
| 3 | **J3 Dashboard** | #30 table, Kanban and panel; #39 Quick Add and Review; #40 application page | **The pre-J3 review (C8) on #30** |
| 4 | **J4 Contacts and log** | #41, #42 | none (Q10 decided) |
| 5 | **J5 Follow-ups and AI** | #43, #44, #45 | **The Gemini terms check (C1) before Gemini is enabled in #44**; Gmail context and Gmail reply detection wait for R1 (#36) |
| parallel | **J6 Extension spike** | #26, #25 | none for the spike (Q15 decided); #25 (personal use or publish) is decided only if the spike is a go |
| later | **J7 Phase 2** | #46, #29 | Q16 accepted the scope provisionally; a Phase 2 spec is needed before building. Phase 1 shows the sections as "Coming Soon" only. |

Every PR follows `CLAUDE.md`: a feature branch, ruff, pytest and the new CI jobs passing, `security-review` on implementation PRs, a PR body with Summary, Changes, Testing and Notes for review, and the owner merges.

---

## 14. Decisions C1–C9 and implementation risks

### 14.1 Owner decisions (2026-12-15)
The first draft of this spec found nine places where the rules contradicted each other. The owner decided all nine on 2026-12-15. They are **approved requirements**, recorded in INTENT.md, and they are applied throughout this spec where it says [DECIDED Cn].

| # | Conflict | Decision | Where applied |
|---|---|---|---|
| **C1** | INTENT's privacy rule vs the Gemini free-tier default | **Accepted.** Contact and communication data stays local by default. It is sent to Gemini or Claude only after explicit approval of **each individual request**, with a preview showing exactly what is shared and which provider receives it. Identifying details are pseudonymised by default, and sources or excerpts can be excluded. Nothing is sent automatically or in the background. The same controls apply to Gemini and the Claude hand-off. Pseudonymisation is not anonymity. Google's current data-use terms are checked before external generation is enabled. Gemini stays the primary provider, with the Claude Pro hand-off as the fallback. | D7, FR-17, §10.1, §10.4–10.6, §12.1 |
| **C2** | **Superseded by C10 (§14.4, 2026-12-16):** A public `doPost`/`doGet` web app vs "no public endpoint" | **Accepted.** No public `doPost` or `doGet`. The app calls the script through the authenticated **Apps Script API `scripts.run`** with OAuth. All Sheet writes still go through the script (single writer), under the same `LockService` lock as `dailyRun`, with validation, error handling and optimistic concurrency. A small feasibility test of deployment, scopes and quotas comes first. | D2, D3, §8.4, §8.7, T3, T4 |
| **C3** | **Superseded by C10 (§14.4, 2026-12-16):** Q2 gave SQLite the review flags, but the script sets them | **Accepted. Q2 clarified:** the Sheet (column S) is the source of truth for the operational Needs Review flag. The script sets it, even when the app is closed. The app reads it and clears it only through the script. SQLite keeps a synchronised copy, the review reasons and related metadata. | D5, §6.1, §6.2, FR-7, FR-8, FR-8a, §8.4 |
| **C4** | `addNote` cut column P to 300 characters | **Accepted.** The truncation is removed. Existing P content is kept and stays visible as historical notes. Automatic notes only append and never overwrite user-written text. New detailed notes from the app go to SQLite. | §6.1, §6.2, FR-13, §8.2, §8.4 |
| **C5** | The status migration vs "never rewrite existing rows" | **Accepted as an explicitly authorised exception**, with a complete backup, a dry-run report, changes to column I only, only the agreed renames, unknown statuses flagged for manual review, owner approval before the real run, and every other column and value preserved. | §8.1 |
| **C6** | Free manual Kanban moves vs forward-only automation | **Accepted.** Each manual status change records a timestamp. Email events from before it are ignored, and later ones may update the status under the rules. Automation never changes On Hold, Technical Interview or HR Interview, and never downgrades. Manual changes stay unrestricted, subject to confirmation and validation. No freeze toggle in Phase 1. | §6.3, §8.1, §8.4 |
| **C7** | 14 statuses vs colour and accessibility limits | **Accepted.** Neutral status badges, a small consistent palette, meaningful colours reserved for warnings, overdue follow-ups, errors and important alerts, and consistent readable charts. | §11.5, §11.6 |
| **C8** | No brand, security or UX policies supplied | **Accepted as temporary working standards:** the existing PrepPilot design, OWASP ASVS Level 1, WCAG 2.2 AA, and the `dataviz` skill's pre-checked colours. These are not claims of verified compliance. Branding, contrast, accessibility and security are reviewed before J3. | §2, §11.6, §11.7, §12, §13.3 |
| **C9** | Smaller concerns | **Accepted.** (1) One duplicate rule for manual and automatic creation. (2) The Gemini key only in the OS keyring, never in the frontend or git. (3) Copy as the fallback when the Gmail Compose link is too long. (4) Detect Apps Script version drift and warn; **corrected by I7: writes are blocked until the version is verified**. (5) Ghosted stays at 45 days by default, configurable, with the transition safeguards kept (the count restarts only on a manual move into Applied, I3). (6) The extension stays feasibility-first, the core app works without it, and nothing breaks LinkedIn's restrictions. | §6.4, §10.1, FR-25, FR-32, §8.1, FR-31 |

### 14.2 Implementation risks and dependencies created by the decisions
These do not change the architecture. Each one is checked where stated. If a check fails, work on that component stops and the owner decides; **the spec does not switch to another design on its own.**

| # | Risk | Comes from | Check, and what happens if it fails |
|---|---|---|---|
| **R1** | **Superseded by C10 (§14.4, 2026-12-16):** **BLOCKING. Broad OAuth token.** Google's documentation for `scripts.run` says the caller's token must include the scopes the script uses. `Code.js` uses `GmailApp` (full Gmail access) and `MailApp` (send mail), so the backend's refresh token is expected to carry those powers, although the backend never uses them. This also means FR-28 cannot promise "no send scope on the token", only "no sending code". A separate script project with narrower scopes would **not** share `dailyRun`'s script lock, so it would break C2. | C2 | **Unresolved until the feasibility test (§8.7).** The full #36 integration does not start until the actual scopes are known. The test must show whether all four of these can hold together: authenticated access, the shared `LockService` lock, minimum necessary permissions, and the existing Gmail automation. Narrowing options (for example the Gmail advanced service with read-only scopes inside the same project) are investigated there, not assumed. **Security is not traded away to keep this architecture** [owner decision]: if minimum permissions cannot be met, the owner chooses the way forward, which may mean changing the design. |
| **R2** | **Superseded by C10 (§14.4, 2026-12-16):** **Deployment and quotas.** `scripts.run` needs a standard Google Cloud project, the Apps Script API turned on, and an API-executable deployment. Execution time and daily call quotas apply. A call waits up to 30 s for the lock while `dailyRun` runs. | C2 | The feasibility test confirms that the 7 AM trigger and the email summary still work after the switch, and measures the limits. |
| **R3** | (Still applies to the read-only token.) **Token expiry.** A personal OAuth client left in "Testing" mode may get refresh tokens that expire after 7 days, which would mean reconnecting Google every week. | C2 | The feasibility test confirms the behaviour. The app shows "Reconnect Google" rather than failing silently (§12.3). |
| **R4** | **Superseded by C10 (§14.4, 2026-12-16):** **Trigger and backup scopes.** The installable `onEdit` trigger (manual-change timestamps) and `Spreadsheet.copy` (the full backup) may add scopes or behave differently from what is assumed. | C5, C6 | The feasibility test checks both. If the trigger cannot record Sheet edits, only app-made changes get timestamps, and the owner must accept that gap. |
| **R5** | **Re-identification.** Message content can identify a person even after pseudonymisation. | C1 | The preview states the limit; per-request approval and excerpt removal are the controls. No technical fix is claimed. |
| **R6** | **Provider terms.** Gemini free-tier terms may allow Google to use submitted content to improve its products. They can change at any time. | C1 | The terms check gate before Gemini is enabled (§10.1). It is repeated if the terms change. |
| **R7** | **Notes cell cap.** With truncation removed, column P can grow until it reaches Google Sheets' 50,000-character cell limit. | C4 | Past the cap the script stops appending and reports the note in the Today tab (§8.2). Nothing is cut. |
| **R8** | **Two vocabularies until migration.** Until the approved migration runs, the Sheet holds old status names. | C5 | Sync maps the three old names to the new ones for display only, until the migration is done. It never writes them back. |
| **R9** | **Version drift.** `Code.js` is pasted by hand, so the live script can lag behind the repo. | C9, I7 | FR-32: Sheet writes are blocked until the deployed version is verified. The cost is that forgetting to paste `Code.js` pauses Sheet edits until it is pasted, so the PR checklist (§13.1) includes bumping `SCRIPT_VERSION` and pasting. |

### 14.3 Concerns that remain (no conflict)
- **Colour checks: done 2026-12-15** (§11.6). Every text and mark pair passes. A filled critical chip failed 4.5:1, so status chips are now outlined, with the label in `--text`. The pre-J3 review (C8) still covers contrast against any real brand palette that arrives.
- **The extension and LinkedIn's terms.** Automated reading of LinkedIn pages may break its User Agreement even when it is user-initiated. That is the first gate in the J6 spike (FR-31).

### 14.4 Decision C10 (2026-12-16): the Sheet becomes intake only
**Why.** The R1 feasibility check (#36, 16 Dec 2026) showed that calling the existing script
through `scripts.run` would give the app's token full Gmail (`https://mail.google.com/`),
send-mail and trigger access. The owner did **not** approve that. A narrower writer script was
investigated, and it could not share `dailyRun`'s lock, could not see the script's manual-status
records, and could collide with `dailyRun`'s appends while `Code.js` stayed unchanged. The owner
then chose to stop writing to the Sheet at all.

**Rules (approved by the owner on 2026-12-16):**
1. **SQLite is the source of truth** for every application field and for the Needs Review flag.
   The rows already imported are the starting data. The owner maintains applications in the app.
2. **The app never writes to the Sheet.** Its Google token keeps only `spreadsheets.readonly`
   (plus `openid` and the account email). There is no `scripts.run`, no Apps Script API and no
   Cloud-project deployment.
3. **The existing Apps Script is unchanged.** It keeps reading Gmail at 7 AM IST, adding rows,
   updating statuses, setting Review and appending notes in the Sheet, and sending the summary email.
4. **The sync is an intake.** For each Sheet App ID it keeps a **baseline**: the Sheet values as
   last seen. Each sync compares the Sheet with the baseline and acts only on what changed:
   - **A new App ID** (rule set by the owner on 2026-12-16, replacing "a possible duplicate is
     linked") is checked against **every** application in SQLite, imported or created in the app:
     - the same job link (normalised) as exactly one application: a **duplicate**. The Sheet row
       is **linked** to it (its later changes reach it) and nothing is created;
     - the same job link as several applications, or the same normalised company and job title
       (or a missing title) with applied dates within ±3 days: a **possible duplicate**. The row is
       **created and flagged** for review, naming every match. Nothing is merged automatically;
     - otherwise a new application is created.
   - **A changed field (B–O):** a three-way comparison of baseline, Sheet and app. If the app still
     holds the baseline value, the Sheet value is **applied**. If the app already holds the new
     value, nothing happens. Otherwise the change becomes a **suggestion** that the owner accepts or
     dismisses in Needs Review. A status is **never applied automatically** if the app's status is
     locked (On Hold, Technical Interview, HR Interview, Offer, Accepted, Withdrawn) or if it is not
     one of the 14 statuses; it becomes a suggestion. Each applied change writes an activity entry.
   - **Notes (P):** P only grows (C4). New text is added to the app's read-only Sheet-notes history.
     A new `Needs review: …` note sets the app's flag, with that reason.
   - **Review (S):** a change from empty to `Needs Review` sets the app's flag. The flag is cleared
     **only in the app**; the Sheet's S is ignored after that.
   - **A row removed from the Sheet:** the application is **kept** (and shown). An activity entry
     records it.
   - Edits made by hand in the Sheet are treated like the script's changes.
5. **Every manual change is made in the app**, so the manual-change rules (C6, Q5) are applied by
   the app itself, from its own timeline.
6. **Daily backups.** The backend backs up the SQLite database once a day (and at start-up if
   today's backup is missing) with SQLite's online backup, into a backups folder. The default is
   `backups/` inside the data directory, outside any git repository, and the folder is a setting so
   it can later point to a Drive-synced folder. Old backups are pruned after a set number of days.
7. **Known gaps, accepted:** the Today tab and the summary email are built from the Sheet and can
   drift from the app (turning them off later is a separate `Code.js` change). Edits are made on the
   laptop only.

**Superseded by C10:** C2 and C3 (and D2–D5); INTENT Q2's hybrid source of truth, Q7 and I1;
the `api*` functions in §8.4 and the feasibility test in §8.7 (#36); FR-1's and FR-5's "through the
script"; FR-8a; FR-32 as a gate on app writes; risks R1–R4 and R9's effect on app writes.
**Without a decision:** Q6 (Gmail thread context for AI) and the Gmail half of Q9 (reply
detection) were to come through `scripts.run`. They are **unavailable** until the owner decides
another way (for example the Gmail API with a read-only scope, which needs its own approval).
Logged communications still work.


### 14.5 Decision C11 (2026-12-28): hosting on Render and Neon
**Why.** The owner wants to use the tracker from any device, for free, as its only user.

**Rules (approved by the owner on 2026-12-28):**
1. One Render free web service (Docker image) and the owner's own Neon Postgres database. No paid tier.
2. Hosted mode switches on with `PREPPILOT_PUBLIC_URL`; without it the app behaves exactly as before.
3. Sign-in is one password with no second factor; sessions last 7 days.
4. Secrets are encrypted in the database (see T13); the key is only in the host's environment.
5. The owner knowingly accepts that the data is now stored on the host's servers (T13, T15).
6. Deploys are manual. The free service sleeps when idle, and the 10-minute sync runs only while it is awake.
7. The Apps Script and the 7 AM Gmail run are unaffected.

**Addition C12 (2026-12-29): view-only guests.** The owner may invite people by Google address. They see the Dashboard and Applications read-only; contacts, communications, follow-ups, Settings and anything that changes data stay with the owner (T17). There is no registration and no second password.

**Addition C13 (2026-12-31): many people, one site.** Each person signs in with Google and has their own data (T18), Google connection and Sheet. Joining is by invite while `PREPPILOT_INVITE_ONLY` is true (T19). People can share their tracker read-only by Google address, shown under "Shared with me". People can rename themselves, download their data and delete their account. New people set up with a copied template Sheet that carries the Apps Script (`docs/new-user-setup.md`). Known limits: dates use India time for everyone, and database backups keep deleted accounts for the host's retention period.

**Built in four pull requests:** Postgres support (#108, #109), hosted mode and sign-in (#110), encrypted secrets and Google web sign-in (#111), and the Docker image, `render.yaml`, `docs/hosting.md` and these amendments.

---

## 15. Decisions still needed
**No INTENT open questions remain.** All sixteen are decided (§15.1). What still gates work is a set of owner checks (§15.2), not open questions.

### 15.1 INTENT open questions: all decided
| Item | Decision | Date | Where |
|---|---|---|---|
| **Q1** AI provider | Gemini free tier first, Claude Pro hand-off as fallback | 2026-12-15 | §10 |
| **Q2** Database and source of truth | SQLite + SQLAlchemy; **source of truth changed by C10 (§14.4)**; was: hybrid source of truth; App ID in R (clarified by C3) | 2026-12-15 | §5.2, §6 |
| **Q3** Status mapping | The mapping in §6.3; one backed-up migration (C5) | 2026-12-15 | §6.3, §8.1 |
| **Q4** Deployment | Phase 1 runs locally on the owner's laptop | 2026-12-15 | D1, §12.3 |
| **Q5** Manual status changes | Any status to any status; confirmation for Accepted, Rejected and Withdrawn; a timeline entry for every manual change | 2026-12-15 | §6.3 |
| **Q6** Gmail context | **Unavailable after C10 (§14.4)**; needs a new owner decision. Was: `apiGmailContext` through `scripts.run`, subject to R1 | 2026-12-15 | §8.4, §10.2 |
| **Q7** Write coordination | **Superseded by C10 (§14.4):** the app does not write to the Sheet. Was: all writes through the script, same lock, optimistic concurrency; transport `scripts.run` (C2) | 2026-12-15 | §8.4 |
| **Q8** Duplicate rule | Same job URL, or same company + title within ±3 days = duplicate. Title missing + same company within 3 days, any source = possible duplicate: the existing row is flagged for review and no row is added. Anything else is a new application. (Refined 2026-12-15.) | 2026-12-15 | §6.4 |
| **Q9** Reply detection | A reply after the last follow-up pauses it: "Reply received: review" | 2026-12-15 | FR-21 |
| **Q10** Phone number | Optional, with country code, for WhatsApp links; sending stays manual | 2026-12-15 | §6.2, FR-27 |
| **Q11** Indeed | Inspect the real Indeed emails first, then parse genuine application confirmations only | 2026-12-15 | §8.3 |
| **Q12** Review column | Sheet column S, named `Review`; formula column Q is preserved | 2026-12-15 | §6.1, §8.2 |
| **Q13** Resumes | Labels plus an optional local path or link; no server uploads in Phase 1 | 2026-12-15 | §6.2 |
| **Q14** Ghosted days | 45 by default, configurable (through C9) | 2026-12-15 | §8.1 |
| **Q15** Extension | A one-to-two-day feasibility spike; built in Phase 1 only if feasible and compliant | 2026-12-15 | FR-31 |
| **Q16** Phase 2 scope | Interview Preparation, AI Mock Interviews and Learning & Progress accepted **provisionally**. Phase 1 shows them as "Coming Soon" only. No Phase 2 build until its requirements and technical design are approved separately. | 2026-12-15 | §3.2, FR-29 |

### 15.2 Owner checks that gate a component
| Check | Gates | Recorded on |
|---|---|---|
| **Superseded by C10 (§14.4, 2026-12-16):** **R1 (blocking):** the feasibility test shows the actual scopes, and whether authenticated access, the shared lock, minimum permissions and the Gmail automation can all hold. The owner accepts the result (R1–R4). | the full #36 integration | #36 |
| Approval of the migration dry-run report (C5) | the real migration in #34 | #34 |
| Google's current Gemini data-use terms (C1, R6) | enabling Gemini in #44 | #44 |
| Review of branding, contrast, accessibility and security (C8) | J3 UI work | #30 |

### 15.3 Design interpretations: decided 2026-12-15
The spec made these choices to carry out decisions C1–C9. The owner reviewed each one, accepting five, accepting one with a condition (I3) and changing another (I7). They are now requirements.

| # | Decision | Implements | Where |
|---|---|---|---|
| I1 | **Accepted.** Status edits made directly in the Sheet count as manual changes, recorded by an `onEdit` trigger. | C6 | §6.3, §8.1 |
| I2 | **Accepted.** The migration reports unknown statuses only; the next `dailyRun` flags them Needs Review. The migration never writes column S. | C5 | §8.1 |
| I3 | **Accepted, narrowed.** The 45-day Ghosted count restarts **only when the owner manually moves an application into Applied**. Other status changes and edits do not reset it. | C9.5, C6 | §6.3, §8.1 |
| I4 | **Accepted.** Preview edits change only the outgoing text; the stored original is never changed. | C1 | §10.4 |
| I5 | **Accepted, with explicit warning and confirmation.** Pseudonymisation can be turned off for one request only. | C1 | §10.4 |
| I6 | **Accepted.** Migration approval is bound to the dry-run fingerprint; a changed Sheet aborts the real run. | C5 | §8.1 |
| I7 | **Changed.** A version mismatch **blocks Sheet writes until the script version is verified**. Read-only access stays available where safe. | C9.4 | FR-32, §8.4, §11.3 |

One reading of I7 to confirm: "read-only access where safe" is taken to include the app's **own SQLite-only records** (contacts, communications, follow-up history, app notes), because they never run script code. If they should also pause, FR-32 changes to block them too.

### 15.4 Policies (C8)
Supply the real brand, security and UX policies if they exist. Until then, the temporary working standards in §2 apply, and the pre-J3 review is against them.

---

## 16. Traceability

| INTENT item | Spec section | Issue(s) |
|---|---|---|
| 1. Application records | §6, §7.1 | #28, #37, #38, #39 |
| 2. Needs Review flag | §6.1 (S), §7.2, §8.2, C3 | #35, #39 |
| 3. Statuses | §6.3, §8.1, C5, C6 | #34 |
| 4. Dashboard | §7.3, §11.2, §11.5, C7 | #30, #39 |
| 5. Application detail | §7.4, §11.2, C4 | #30, #40 |
| 6. Contacts | §6.2, §7.5 | #41 |
| 7. Communication log | §6.2, §7.5, §10.6, C1 | #42 |
| 8. Follow-up scheduling | §7.6 | #43 |
| 9. AI follow-up messages | §7.7, §10, C1 | #44, #45 |
| 10. Chrome extension | §7.8 (FR-31), C9 | #26, #25 |
| 11. Placeholders | §7.8 (FR-29) | #46 |
| Constraints: data integrity | §5.2 (D2, D3, D5, D6), §6.4, §8, C3–C6 | J1, J2 |
| Constraints: AI reliability | §10.2–10.4 | #44, #45 |
| Constraints: user control | FR-25–28, §10.4 | #45 |
| Constraints: privacy and security | §10.4, §12, C1, C2, C9 | all |
| Q1 (decided) | §10, C1 | #44 |
| Q2 (decided, clarified by C3) | §5.2 (D5), §6 | #35, #37, #38 |
| Q3 (decided) | §6.3, §8.1, C5 | #34 |
| Q7 (decided, transport set by C2) | §5.2 (D2, D3), §8.4, §8.7 | #36 |
| Q14 (decided through C9) | §8.1, FR-30 | #34 |
| C8 working standards | §2, §11.6, §11.7, §12 | #30 |
| C11 hosting | §5.2 (D1, D8), §12.1 to §12.3, §14.5 | `docs/hosting.md` |
