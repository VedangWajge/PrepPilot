# Spec: Job-search tracker, Phase 1
Requirements and design for building INTENT.md into the PrepPilot codebase.

| | |
|---|---|
| **Status** | Draft for engineering review, 2026-12-15 |
| **Owner / approver** | Vedang Wajge (product owner, sole user, approves every PR) |
| **Source of truth** | [`INTENT.md`](INTENT.md) on `main` (Open questions 1, 2, 3 and 7 decided on 2026-12-15). Where this spec and INTENT.md disagree, INTENT.md wins until INTENT.md is amended. |
| **Inputs read** | `INTENT.md`, `job-tracker/apps-script/Code.js`, `docs/requirements/final_talk.md`, `CLAUDE.md`, `.github/workflows/*.yml`, `pyproject.toml`, `scripts/build_html.py`, the GitHub milestones J1–J7 and issues #24–#46 |
| **Read first** | [§2 Policy basis](#2-policy-basis-read-this-first) and [§14 Areas of concern](#14-areas-of-concern-and-policy-conflicts). Several items in this spec cannot be built as written until the owner decides a conflict. |

**Labels used in this spec**
- **[INTENT]**: a requirement copied from INTENT.md (Confirmed or Decided). It is not negotiable in this spec.
- **[DESIGN]**: a design choice made in this spec to meet an [INTENT] item. Engineering may challenge it in review.
- **[PENDING Qn]**: it depends on an INTENT.md open question that is not yet decided. The design shown is the recommended default. **Do not build it until the question is decided.**
- **[CONFLICT Cn]**: blocked by a conflict listed in §14.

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
14. [Areas of concern and policy conflicts](#14-areas-of-concern-and-policy-conflicts)
15. [Decisions still needed](#15-decisions-still-needed)
16. [Traceability](#16-traceability)

---

## 1. Summary

Phase 1 builds a **local, single-user web app**: a FastAPI backend, a React frontend and a SQLite database. It runs alongside the **existing Google Apps Script and Google Sheet**, which keep running every day at 7 AM IST whether or not the app is open.

- **Who owns what data.** The Sheet stays the source of truth for the existing application fields (columns B–P). SQLite owns everything new: contacts, communications, follow-ups, drafts, resumes and the activity timeline.
- **Only the Apps Script writes to the Sheet.** The app sends all Sheet writes through the script, under the same lock as the daily run, so the two can never overwrite each other.
- **How rows are linked.** A UUID App ID in new column R joins each Sheet row to its SQLite records.
- **AI drafts only.** AI drafts follow-up messages and conversation summaries from six approved sources. Gemini free tier is the default provider, and a copy-and-paste hand-off to Claude Pro is the fallback.
- **Nothing is sent automatically.** Email opens in Gmail Compose for you to send. LinkedIn and WhatsApp messages are copied and sent by hand.

The spec is buildable for milestones **J1–J5**. The blockers are the concerns in §14 (two need an owner decision before their components start) and the open questions in §15. J6 (the extension spike) and J7 (Phase 2) are only bounded here, not designed.

---

## 2. Policy basis (read this first)

The request was to make this spec conform to **brand guidelines, security policies and UX standards**. **None of these were available**:

| Policy asked for | What exists | What this spec uses instead | Status |
|---|---|---|---|
| Brand guidelines | No brand document in the repo, the user's Claude configuration or the available skills. | The **visual conventions the project already ships**: the colour tokens and dark mode in `scripts/build_html.py`, which generates `interview-prep/site/topics.html`, and the navy used in the daily summary email from `Code.js`. See §11.6. | **Stand-in. Conformance to the real brand cannot be claimed.** |
| Security policy | No security policy document. The only binding rules are in `INTENT.md` (Privacy and security) and `CLAUDE.md` (no secrets or contact details in git; branch and PR workflow). | The INTENT and CLAUDE rules, plus **OWASP ASVS 4.0 Level 1** as an assumed baseline and an explicit threat model (§12). | **Stand-in for anything beyond INTENT and CLAUDE.md.** |
| UX standards | No UX standard document. | **WCAG 2.2 AA** as an assumed baseline, the interaction rules in INTENT.md, and the **`dataviz` skill** (the one available skill that applies) for the dashboard figures (§11.5). | **Stand-in, except the dataviz rules, which were applied.** |

**Skills applied:**
- `dataviz`: used for §11.5 (form choice, colour jobs, status-colour reservation, legend and table-view rules).
- Its palette validator (`validate_palette.js`) **was not run**, because Node.js is not installed on the authoring machine. The spec therefore uses no categorical palette: it uses one sequential hue plus the reserved status colours, taken unchanged from the skill's pre-validated reference palette. If a real brand palette replaces them, run the validator in CI or on any machine with Node (§11.6).
- `security-review`: this reviews code changes, not a plan, so it is **required on every implementation PR** (§13.3) and was not applied to this document.

**Action for the owner:** if real brand, security or UX policies exist (for example from an employer or a client), supply them. Then §11.6, §12 and §11.7 must be re-checked against them. Until then, every "conforms to" in this spec means "conforms to the stand-in baseline named above".

---

## 3. Scope

### 3.1 In scope: Phase 1 (milestones J1–J6)
- **Apps Script foundation:**
  - 14 statuses, with automation safeguards.
  - App ID and Review columns.
  - An authenticated way for the app to read and write through the script.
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
  API -->|draft request: only previewed,<br/>pseudonymised context| GEM[Gemini API<br/>free tier]
  UI -.->|copy prompt / paste reply| CL[Claude Pro<br/>in the browser]
  UI -.->|prefilled compose link| GMC[Gmail Compose]
```

### 5.2 Key design decisions

| # | Decision | Satisfies | Label |
|---|---|---|---|
| D1 | The backend and frontend run **only on the owner's laptop** and listen on `127.0.0.1`. There is no hosting in Phase 1. | INTENT Q4 recommendation, no-cost rule | **[PENDING Q4]**, but every other design here assumes it |
| D2 | **Single writer to the Sheet: the Apps Script.** The backend never calls the Sheets API with write scope. Every write goes to a script function that takes `LockService.getScriptLock()`, the same lock as `dailyRun`. | INTENT Q7 (decided) | [INTENT]. Transport is [CONFLICT C2] |
| D3 | **Optimistic concurrency.** Each write carries `app_id`, the field, the expected current value and the new value. The script rejects it if the cell has changed since. | INTENT Q7 (decided) | [INTENT] |
| D4 | **Reads** use the Sheets API with `spreadsheets.readonly` for bulk sync. Gmail context reads go through the script (it already has Gmail access). | Least privilege | [DESIGN] |
| D5 | **Hybrid source of truth:** the Sheet owns B–P, SQLite owns the new entities, and the App ID (UUID v4) in column R is the join key. | INTENT Q2 (decided) | [INTENT] |
| D6 | **Sync is pull-based and idempotent.** It runs on backend start-up, on demand, and every 10 minutes while the app is open. Running it twice changes nothing. | INTENT Data integrity | [DESIGN] |
| D7 | **The AI is behind a `Provider` interface.** Gemini free tier is the default and the Claude Pro hand-off the fallback. The app never switches to a paid provider by itself. | INTENT Q1 (decided) | [INTENT]. Data egress is [CONFLICT C1] |
| D8 | **Local-only data.** SQLite and the secrets live outside the git working tree, in the OS user profile. | INTENT Privacy, CLAUDE.md | [DESIGN] |

### 5.3 Technology

| Layer | Choice | Reason |
|---|---|---|
| Backend | Python 3.11+, FastAPI, Pydantic v2, SQLAlchemy 2.x ORM, Alembic migrations, Uvicorn | FastAPI is [INTENT]. SQLAlchemy is decided (Q2). Alembic keeps the move to Postgres open. 3.11 is the lowest version in the CI matrix. |
| Google access | `google-auth`, `google-auth-oauthlib`, `google-api-python-client` (Sheets v4, Apps Script API v1) | Official clients |
| Secrets | `keyring` (Windows Credential Manager on the owner's machine) | INTENT: "local secret storage" |
| AI | The official Google Gen AI Python SDK for Gemini, behind the `Provider` interface | Q1 (decided). The exact package and model are pinned at build time (§10.3). |
| Frontend | React 18 with TypeScript, Vite, React Router, TanStack Query, `dnd-kit` (an accessible drag-and-drop library for Kanban) | React is [INTENT]. The rest are [DESIGN]. |
| Styling | CSS custom properties (design tokens, §11.6) with CSS modules. No UI kit in Phase 1. | Keeps the stand-in brand tokens in one place |
| Tests | pytest and httpx for the backend; Vitest, Testing Library and Playwright for the frontend; Node `node:test` for the pure functions of the Apps Script | §13 |

---

## 6. Data model

### 6.1 Sheet columns (owned by the Sheet and written only by the script)

| Col | Field | Writer | Notes |
|---|---|---|---|
| A | formula | **never written** | |
| B | Company | script (from email) · app via script | required |
| C | Role (job title) | script · app via script | required for manual entries. A missing value raises Needs Review. |
| D | Location | script · app via script | |
| E | Work mode | script · app via script | `Remote` / `Hybrid` / `On-site` / blank |
| F | Source | script · app via script | `LinkedIn`, `Wellfound`, `Indeed`, `Manual`, `Extension`, other |
| G | Job link | script · app via script | used by the duplicate rule (Q8) |
| H | Applied date | script · app via script | Sheet serial date |
| I | Status | script · app via script | one of the 14 (§6.3) |
| J | Resume | app via script | the label of the resume record (§6.2) |
| K | Contact (free text) | **read-only for the app** | Old free text, shown as "legacy contact" until it is converted into a Contact record |
| L | Last communication | script · app via script | the app writes it when a communication is logged |
| M | Next follow-up | script · app via script | the earliest due follow-up for the application (§7.6) |
| N | formula (days) | **never written** | |
| O | Salary/CTC | app via script | |
| P | Notes | **script only** | [CONFLICT C4]: the script's `addNote` keeps only the last 300 characters |
| Q | formula (flag) | **never written** | |
| **R** | **App ID** (UUID v4) | **script only** | written once and never changed. The script backfills existing rows (§8.2). |
| **S** | **Review** (`Needs Review` / blank) | script sets it; the app clears it via the script | [CONFLICT C3] |

### 6.2 SQLite tables (owned by SQLite)

Every table has `id` (UUID), `owner_id` (FK to `user`; one row in Phase 1, [INTENT] future multi-user support), `created_at` and `updated_at` (UTC).

| Table | Key columns | Notes |
|---|---|---|
| `user` | `display_name`, `timezone` (default `Asia/Kolkata`) | Phase 1 has a single row. |
| `application` | `id` = **App ID**; `sheet_row_hint`; a cached copy of the Sheet fields (B–J, L, M, O) plus `sheet_synced_at`; `needs_review` (a mirror of S); `review_reason`; `job_description` (text); `resume_id`; `notes_long` (text, app-owned); `status_manual_at` (timestamp of the last manual status change); `deleted_in_sheet_at` | The cached fields are **read-only copies**. They are changed only by sync, or by a successful script write that is then re-read. |
| `resume` | `label` (unique per owner), `link` (optional URL or local path), `notes` | **[PENDING Q13]**. No file upload. |
| `contact` | `name`, `email`, `phone_e164` (**[PENDING Q10]**), `linkedin_url`, `company`, `designation`, `contact_type` (an enum of 5), `notes` | One row per real person. Duplicate suggestions match on email or LinkedIn URL. |
| `application_contact` | `application_id`, `contact_id`, `role_on_application`, `referral_status` (`none` / `requested` / `agreed` / `submitted` / `declined`), `connection_status` (`none` / `requested` / `connected`), `followup_interval_days`, `last_communication_at` | [INTENT] The fields specific to one application live on the link, not on the contact. |
| `communication` | `application_id` (nullable), `contact_id` (nullable), `channel` (`email` / `linkedin` / `whatsapp` / `phone` / `in_person` / `other`), `direction` (`inbound` / `outbound` / `unknown`), `occurred_at`, `original_text` (**immutable**), `source` (`manual` / `gmail` / `extension`), `gmail_message_id` (unique when set) | At least one of `application_id` and `contact_id` must be set. A communication is **one row**, shown on both the application and the contact views [INTENT]. |
| `communication_summary` | `communication_id`, `text`, `provider`, `state` (`pending` / `approved` / `rejected`), `approved_at` | [INTENT] Only `approved` summaries are used as AI context, and the UI always labels them "AI-generated". |
| `followup` | `application_id`, `application_contact_id` (nullable), `due_on`, `interval_days`, `state` (`scheduled` / `due` / `paused_reply_received` / `done` / `cancelled`), `channel_used`, `completed_at`, `communication_id` (the logged send) | History is kept: completed follow-ups are never deleted. |
| `draft` | `followup_id` (nullable), `communication_id` (nullable, for summaries), `kind` (`followup` / `summary`), `channel`, `provider` (`gemini` / `claude_handoff` / …), `context_manifest` (JSON: which sources and items were included or excluded), `prompt_sha256`, `text`, `state` (`generated` / `edited` / `used` / `discarded`) | The prompt itself is **not** stored (it contains third-party data). The manifest and hash are enough to audit it. |
| `activity` | `application_id`, `contact_id`, `type`, `payload` (JSON), `occurred_at`, `actor` (`me` / `apps_script` / `sync`) | The timeline. It is append-only. |
| `setting` | `key`, `value` (JSON) | Last dashboard view, default follow-up interval (7), Ghosted days (45, **[PENDING Q14]**), AI provider order |
| `sync_run` | `started_at`, `finished_at`, `rows_seen`, `created`, `updated`, `conflicts` (JSON), `error` | Shown on the Settings page under "Sync". |

### 6.3 Statuses [INTENT, Q3 decided]

The 14 statuses, in display and Kanban column order:
Wishlist · Applied · Referral Requested · Assessment · Shortlisted · Interview Scheduled · Technical Interview · HR Interview · On Hold · Offer · Accepted · Rejected · Withdrawn · Ghosted.

| Old Sheet value | New value |
|---|---|
| Wishlist, Applied, Offer, Accepted, Rejected, Withdrawn, Ghosted | unchanged |
| Referral Asked | Referral Requested |
| Online Assessment | Assessment |
| Interview | Interview Scheduled |

**Rules for automation** (the Apps Script) [INTENT Q3, DESIGN for ranks]:
- **Rank for forward-only moves:** Wishlist 0; Applied and Referral Requested 1; Assessment 2; Shortlisted and Interview Scheduled 3; Offer 5; Accepted 6.
- **Locked against automation:** Offer, Accepted, Withdrawn, **On Hold, Technical Interview, HR Interview**. An email about a locked row goes to the Today tab's Review list instead.
- **Statuses automation may set:** Applied, Assessment, Interview Scheduled, Offer (always also added to Review), Rejected, Ghosted.
- **Manual-change guard [DESIGN, see C6]:** when the app changes a status by hand, the script records the time. Automation then ignores emails dated before that time for that row.

**Manual changes in the app** **[PENDING Q5]**: any status may move to any other. Moves to Rejected, Withdrawn or Accepted ask for confirmation. Every change writes an `activity` row.

### 6.4 Duplicate rule **[PENDING Q8]**
Recommended rule, applied the same way by the script (for new rows) and by the backend (manual add, extension, sync):
1. If the normalised job URL is equal, it is the **same** application.
2. Otherwise, if `norm(company)` is equal, `norm(title)` is equal when both records have a title, and the applied dates are within 3 days, it is the **same** application.
3. Otherwise, if `norm(company)` is equal and the applied dates are within 3 days but a title is missing on either side, it is a **near-match**. Create the record and set Needs Review with the reason `possible duplicate of <App ID>`.

`norm()` is the existing `Code.js` function: lower-case, strip legal suffixes, keep only letters and digits. It moves into a shared module (§8.6) so the Node tests and the backend use one definition. The Python version is ported and kept in step with a shared test-vector file.

---

## 7. Functional requirements

Each requirement lists its acceptance criteria (AC) and the GitHub issue it belongs to. "Must" items are [INTENT] unless marked otherwise.

### 7.1 Applications (J2, J3: #28, #30, #39, #40)
- **FR-1 Manual add.** Quick Add requires only Company and Job title; every other field is optional.
  - AC: saving with only those two fields creates a Sheet row through the script (with an App ID) and a SQLite `application`.
  - AC: the new row appears on the table and the Kanban board within 2 s of the script call returning.
  - AC: if the script call fails, nothing is saved half-way. The user sees "Not saved: Sheet unavailable" and a **Retry** button, and the form keeps its input.
- **FR-2 One model.** Applications from email detection and manual entry are indistinguishable except for `Source`.
- **FR-3 Duplicates.** Apply §6.4 before every create. AC: adding a duplicate shows the existing record and offers "Open existing" or "Create anyway (flag for review)".
- **FR-4 Multiple contacts and resumes.** An application links to any number of contacts and to one resume label.
- **FR-5 Edit.** Edits to Sheet-owned fields go through the script with the expected old value (D3). AC: on a conflict, the UI shows both values and lets the user keep theirs (a fresh write against the new value) or take the Sheet value.

### 7.2 Needs Review (J1, J3: #35, #39)
- **FR-6** Needs Review is a flag, separate from status. AC: a record can be `Applied` and `Needs Review` at once. Clearing the flag never changes the status.
- **FR-7** The script sets Review = `Needs Review` when it creates a row with a missing or uncertain field, such as a LinkedIn "sent to X" email with no title, or an Indeed email with no title.
- **FR-8** The dashboard Needs Review list shows each record with its **reason**. Reasons: missing title, possible duplicate, offer to verify, and so on. Reasons are stored in a `review_reason` cache field in SQLite, filled by sync from the row note the script writes.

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
- **FR-13 Full page.** Shows all fields, the job description, the resume used, contacts with their referral and connection status, referral history, communications (email, LinkedIn, manual), one chronological timeline, notes (`notes_long` plus the Sheet's auto-notes in a separate read-only box), and an Interview Preparation section marked "Coming Soon".

### 7.5 Contacts and communications (J4: #41, #42)
- **FR-14** A central contacts directory with search. The contact page lists linked applications, with the fields that belong to each link.
- **FR-15** Log a communication from the application page **and** from the contact page. Each entry records the date, channel, direction, the contact and/or application, and the original text.
- **FR-16** `original_text` is immutable. Corrections are a new entry marked "correction of …". AC: there is no API route that updates `original_text`.
- **FR-17** An optional AI summary moves through Pending, then Approved or Rejected. Only Approved summaries become context. AI text is always labelled "AI-generated" and shown next to, never in place of, the original.
- **FR-18** A communication shows once on the timeline even when it is linked to both an application and a contact. AC: the timeline query de-duplicates by `communication.id`.

### 7.6 Follow-ups (J5: #43)
- **FR-19** The default interval is 7 days, and it can be overridden per application and per application–contact link. Settings has the global default.
- **FR-20** Due states: `due` when `due_on` is on or before today in Asia/Kolkata time; overdue days are shown. The Sheet's column M is updated, through the script, to the earliest open `due_on`.
- **FR-21** **[PENDING Q9]** If an inbound communication from the linked contact (logged, or found in Gmail) is dated after the last outbound follow-up, the follow-up becomes `paused_reply_received`. The dashboard shows "Reply received: review". No reminder is shown while it is paused.
- **FR-22** After a send, the user logs the interaction (pre-filled from the draft) and confirms or edits the next date. The history is kept.

### 7.7 AI follow-up drafts (J5: #44, #45)
- **FR-23** The user picks **exactly one** channel (Email, LinkedIn or WhatsApp) before generating. Only that channel's draft is generated.
- **FR-24** Grounding uses only the six [INTENT] sources. §10 specifies context building, the preview and exclusion step, and validation.
- **FR-25 Email.** The draft has To, Subject and Body. **Open in Gmail** builds `https://mail.google.com/mail/?view=cm&fs=1&to=…&su=…&body=…`, with each part URL-encoded. If the URL would exceed 2,000 characters, the button is replaced by "Body too long for a link: Copy instead". **Copy** is always available.
- **FR-26 LinkedIn.** Copy, plus "Open profile" (the contact's `linkedin_url`, opened in a new tab with `rel="noopener noreferrer"`).
- **FR-27 WhatsApp.** Copy, plus "Open chat" built as `https://wa.me/<digits>?text=<url-encoded>` **[PENDING Q10]**. The button is disabled with the reason "Add a phone number to this contact" when no number is set.
- **FR-28** Nothing is ever sent by the app. AC: the backend has no outbound email, LinkedIn or WhatsApp sending code, and no `gmail.send` scope.

### 7.8 Placeholders, settings and extension
- **FR-29** Interview Preparation, AI Mock Interviews and Learning appear in navigation with a "Coming Soon" badge and a one-line description. They link to nothing that runs.
- **FR-30 Settings.** Google connection status, the Gemini key (set or clear, stored in the keyring), the AI provider order, follow-up and Ghosted day counts, sync status and history, data export (JSON plus CSV), and backup and restore of SQLite.
- **FR-31 Extension (J6: #26, #25).** A spike only. Deliverable: a go or no-go note covering technical effort, LinkedIn's terms, and page-structure reliability. The app must not depend on it. If it is a go, the extension may only POST captured contact and conversation text to the local backend, and only after the user clicks a button. It never reads pages in the background.

---

## 8. Apps Script changes (J1)

All changes keep `dailyRun`, the 7 AM trigger, the Today tab and the email summary behaving as they do today [INTENT exit criterion 1].

### 8.1 Statuses (#34) [INTENT Q3]
- Replace `RANK`, `ACTIVE` and `LOCKED` with the rules in §6.3. Update the email and Today-tab wording ("Online Assessment" becomes "Assessment", "Interview" becomes "Interview Scheduled").
- `ACTIVE` (statuses that get follow-ups and appear in the to-do): Applied, Referral Requested, Assessment, Shortlisted, Interview Scheduled, Technical Interview, HR Interview.
- **Migration function `migrateStatuses(dryRun)`:**
  - Copies `Sheet1` to `Sheet1 backup <date>`.
  - Renames old values in column I only.
  - Logs every change.
  - Run `dryRun=true` first. [CONFLICT C5]

### 8.2 App ID and Review columns (#35)
- Add headers `App ID` (R) and `Review` (S) if they are missing.
- Change `readRows` to read 19 columns, not 17. Writes to A, N and Q stay impossible: `setCell` must reject them with a guard.
- `ensureAppIds()`: give a `Utilities.getUuid()` App ID to every row that has a company and no ID. It runs inside the lock at the start of `dailyRun` and before every app call.
- `addApplication` writes R immediately. It writes S = `Needs Review` when the role is missing, or on a near-match duplicate (§6.4), and appends the reason to P.

### 8.3 Indeed parser (#24) **[PENDING Q11]**
First confirm which Indeed confirmation emails actually arrive (the sender and subject patterns). Then add a branch in `handleMessage` that follows the LinkedIn pattern, with `Source = Indeed` and Needs Review when the title is missing. Keep `match.indeed` (job alerts) ignored.

### 8.4 App access functions (#36) [INTENT Q7; transport CONFLICT C2]
These are plain functions, called by the backend through the **Apps Script API `scripts.run`** (the recommended transport, see C2). Every function takes the script lock, runs `ensureAppIds()`, and returns `{ok, data, error}`.

| Function | Purpose |
|---|---|
| `apiPing()` | Returns the version and sheet name. Used to check the connection. |
| `apiCreateApplication(fields)` | Duplicate check (§6.4), append a row, return the App ID and row. |
| `apiUpdateFields(appId, changes[])` | Each change is `{col, expected, value}`. All-or-nothing: if any `expected` does not match the live cell, nothing is written and `conflicts[]` is returned. Columns A, N, Q, R and P are rejected. |
| `apiSetStatus(appId, expected, value, manualAt)` | Like the above, and also stores `manualAt` so later automation skips older emails (C6). |
| `apiClearReview(appId, expected)` | Clears S. |
| `apiGmailContext(query, maxThreads, maxChars)` | Returns recent thread text for a contact email or company, for AI grounding. It is read-only and capped (default 5 threads, 8,000 characters), and leaves out messages the owner sent unless asked. **[PENDING Q6]** |

The manual-change timestamps are stored in Script Properties as a compact map `{appId: epochMs}` (the rows involved are few), or in a hidden column T if the map grows past 9 KB.

### 8.5 What must not change
- The `seen` property format.
- The 3-day lookback.
- The email recipient (the owner).
- The formula columns.
- The rule that unmatched status emails go to the Today Review list rather than guessing a row.

### 8.6 Testability [DESIGN]
Move the pure functions into a section with no Google API calls, so they can run under Node in CI:
- `norm`, `displayName`, `senderDomainWord`, `matchRow`;
- the subject parsers;
- the rank and lock rules;
- the duplicate rule.

Google services are reached only in thin wrappers. CI loads the pure part with `node:test` (§13.2). Deployment stays manual: paste into the Apps Script editor, as `CLAUDE.md` requires. Using `clasp` is optional and not part of Phase 1.

---

## 9. Backend API

The base is `http://127.0.0.1:8765/api`. JSON bodies use Pydantic models. Errors follow RFC 9457 (`application/problem+json`). Every request needs the session token header (§12.3).

| Method and path | Purpose | FR |
|---|---|---|
| `GET /dashboard` | Totals, counts by status, due follow-ups, upcoming items, Needs Review list, recent activity | 9 |
| `GET /applications` | List with filters `status`, `needs_review`, `q`, `sort` | 10–11 |
| `POST /applications` | Manual add (duplicate check, then the script, then SQLite) | 1, 3 |
| `GET /applications/{id}` | Full detail, including contacts, communications and timeline | 13 |
| `PATCH /applications/{id}` | Edit. Sheet fields go to `apiUpdateFields`; app fields go to SQLite. Returns 409 with conflicts. | 5 |
| `POST /applications/{id}/status` | Manual status change with the expected old value | §6.3 |
| `POST /applications/{id}/review:clear` | Clear Needs Review | 6 |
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
| `POST /sync/sheet`, `GET /sync/runs` | Start a sync and view its history | §6 |
| `GET/PUT /settings`, `POST /settings/gemini-key`, `DELETE /settings/gemini-key` | Settings (the key goes to the keyring and is never returned) | 30 |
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
- **Quotas:** on `QuotaExhausted`, mark Gemini unavailable until the provider's reset time (or 24 h if none is given) and go straight to the hand-off. There is **no retry loop** [INTENT]. On `RateLimited`, make at most **one** retry after `retry_after`, if that is 10 s or less; otherwise hand off.
- Each provider adapter has a fake for tests. There are no live AI calls in CI.

### 10.2 Context builder (the six sources) [INTENT]
| # | Source | Where from | Included when |
|---|---|---|---|
| 1 | Earlier Gmail threads | `apiGmailContext` (§8.4) | Gmail access is connected **[PENDING Q6]** |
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

### 10.4 Preview and exclusion before sending [INTENT Q1]
1. `POST /ai/context-preview` returns the itemised context: source, date, contact, the first 200 characters and the full text on expand, plus the destination ("Gemini (Google)" or "Claude (copy/paste)").
2. Each item has an **Include** checkbox, ticked by default except sources 1 and 3, which start unticked [DESIGN, privacy-protective default; see C1].
3. **Pseudonymisation is on by default [DESIGN, mitigates C1].**
   - Before sending to any external provider, the backend replaces contact names, email addresses, phone numbers and LinkedIn URLs with tokens (`<CONTACT_1>`, `<EMAIL_1>`).
   - The backend swaps the real values back into the draft locally after generation.
   - Company names and the job title are left as they are; they are needed for the message.
   - The preview shows the text exactly as it will be sent.
4. The final send button names the destination: "Send to Gemini (Google)". The manifest of what was included and excluded is stored on the `draft`.

### 10.5 Claude Pro hand-off [INTENT Q1]
- The UI shows the same pseudonymised prompt with a **Copy prompt** button and an "Open Claude" link (`https://claude.ai/new`, new tab).
- The user pastes Claude's reply into a text box. The backend de-pseudonymises it and runs the same post-generation check (§10.3).
- The hand-off is the fallback, and it can also be chosen directly from the provider menu.

### 10.6 Summaries of communication notes
These use the same pipeline (preview, pseudonymise, generate, check). The prompt asks for a neutral structured summary with Who, When, What was said, Commitments and Next step, and for no inference beyond the text. The result is stored as a `pending` summary until approved.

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
| Applications by status (14 classes) | **Ranked horizontal bars in one hue**, in the fixed pipeline order (the statuses have a natural order, so the bars are not re-sorted by size), with a **direct value label** on each bar and a **table view** toggle | More than 7 classes means no colour per status. One sequential hue keeps it legible for colour-blind users. Statuses with a natural order keep that order. |

- **Marks:** thin bars with 4 px rounded ends at the data end, anchored to the baseline, and a 2 px gap between bars. Gridlines are hairline and recede.
- **Hover:** each bar shows a tooltip with the status, count and share of the total, and its hit area is the full row height. Clicking a bar filters the table to that status.
- **No legend:** this is a single series, and the bars carry their names directly.
- **Kanban column headers and status badges** use **neutral** styling: text with a hairline border. Hue is **not** used per status, because 14 hues fail the colour-blind checks and would clash with the reserved status colours.
- **Status colours** (good, warning, serious, critical) are used only for Needs Review (warning), Overdue (serious) and sync errors (critical), and always with an icon and a text label.
- **Dark mode is a chosen palette, not an automatic flip.** It uses the dark steps of the same ramp (§11.6) and follows the OS setting, with a manual toggle.

### 11.6 Visual tokens (stand-in brand, see §2)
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
| `--status-warning` / `serious` / `critical` / `good` | `#fbb315` / `#f18a59` / `#dc3c3d` / `#0aac23` | same | dataviz reference status palette (fixed) |
| Font | `system-ui, -apple-system, "Segoe UI", sans-serif` | same | dataviz; matches the current site |

- **Contrast:** on light surfaces, warning and serious are below 3:1 by design. They are therefore used only as chips with an icon and a dark text label, never as text colour.
- **To verify:** check `--accent` `#3b5bdb` on `#ffffff` with a contrast tool in CI. It must reach at least 4.5:1 for link text. Run the dataviz validator if any token changes (it needs Node; see §2).
- **When the real brand guidelines exist:** replace this table and the `dataviz` parameters together, and re-validate.

### 11.7 Accessibility (stand-in: WCAG 2.2 AA)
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
| **Secret** | Google OAuth refresh token, Gemini API key, local session token | OS keyring only. Never in files, logs, git or the browser's `localStorage`. |
| **Personal: third parties** | Contact names, emails, phones, LinkedIn URLs, message text, Gmail content | SQLite (local), the Sheet (only what exists today: column K free text), and the Gemini or Claude prompts **only after preview and pseudonymisation** [CONFLICT C1] |
| **Personal: owner** | Applications, salary, notes, resumes | SQLite, the Sheet |
| **Public** | Code, the topic bank | git |

### 12.2 Threat model (main threats)
| # | Threat | Control |
|---|---|---|
| T1 | A malicious website calls the local API (CSRF or DNS rebinding against `127.0.0.1`) | Bind to `127.0.0.1` only. Require a random session token header (`X-PrepPilot-Token`), created at start-up and handed to the UI the backend serves, never in a cookie. Check that the `Host` header is `127.0.0.1:8765`. CORS allows only the app's own origin. |
| T2 | The SQLite database or a backup is committed to git or leaks | Data directory `%LOCALAPPDATA%\PrepPilot\` (Windows) or `~/.local/share/preppilot/`, outside the repo. `.gitignore` also blocks `*.db`, `*.sqlite*` and `job-tracker/**/data/`. Backups go to the same directory. Rely on OS disk encryption (BitLocker), and recommend it in the README. |
| T3 | An exposed endpoint returns Gmail content | [CONFLICT C2]: prefer `scripts.run` with OAuth over a public web app URL. |
| T4 | OAuth scopes are too broad | The backend asks only for `spreadsheets.readonly`, the scopes `scripts.run` needs for the functions it calls (see C2), and `openid email` to show the connected account. **No** `gmail.send` and no Drive scope. |
| T5 | Prompt injection in emails or pasted notes | Fenced untrusted blocks, the instruction hierarchy, and a post-generation check (§10.3). Nothing executes or sends automatically; the human always reviews [INTENT]. |
| T6 | XSS from email or note content rendered in the UI | React escaping only. `dangerouslySetInnerHTML` is banned by a lint rule. Links render only for `http`, `https`, `mailto` and `wa.me` URLs, after validation. Content Security Policy: `default-src 'self'`. |
| T7 | A logic error in a script write corrupts the Sheet | The column allow-list in the script, optimistic concurrency (D3), the formula-column guard, and the backup before migration. The Sheet's version history is the last resort. |
| T8 | Secrets in logs | Structured logging with redaction of tokens, keys, email bodies and prompts. Logs keep only IDs and counts. |
| T9 | Supply-chain risk from new dependencies | Pin versions with lock files (`uv.lock` or `requirements.txt` with hashes; `package-lock.json`). Turn on GitHub's dependency alerts in "alerts only" mode. Dependabot PRs were turned off on purpose earlier, so re-enabling them is the owner's call. |

### 12.3 Authentication
- **To the app:** none beyond being on the machine and having the session token (T1). This is single-user and local [PENDING Q4].
- **To Google:** installed-app OAuth (loopback redirect) on first run. The refresh token goes in the keyring. The Settings page shows the connected account, with a Disconnect button that revokes the token.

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
| Apps Script, pure part | Parsers (LinkedIn, Wellfound, Indeed), `norm`, `matchRow`, rank and lock rules, duplicate rule, manual-change guard | `node:test`, with fixtures of real subject lines (anonymised) |
| Backend unit | Duplicate rule (with the same shared test vectors as the Node tests), status rules, follow-up state machine, context builder, pseudonymisation round-trip, post-generation check, provider fallback (quota, rate limit, outage) using fake providers | pytest |
| Backend integration | API routes against a temporary SQLite, with a **fake Apps Script client** (conflict, lock timeout, failure) and a **fake Sheets reader**; sync idempotency (running twice produces zero changes) | pytest and httpx |
| Frontend | Components (states, accessibility roles), the composer flow, Kanban keyboard moves | Vitest and Testing Library; `axe-core` checks |
| End to end | The exit criteria (§3.3), against the backend with the fakes | Playwright |
| Manual (per release) | Paste `Code.js` into Apps Script; run `migrateStatuses(true)`; check the 7 AM run and email; do one real follow-up draft for each channel | A checklist in the PR |

### 13.2 CI changes (`ci.yml`)
Add jobs alongside the existing `lint-and-test` job (which stays unchanged for the topic bank):
- **`backend`** (Python 3.11 and 3.12): `ruff check job-tracker/backend`, `pytest job-tracker/backend`.
- **`frontend`** (Node LTS): `npm ci`, `npm run lint` (with the `dangerouslySetInnerHTML` ban), `tsc --noEmit`, `vitest run`, `vite build`.
- **`apps-script`** (Node LTS): `node --check job-tracker/apps-script/Code.js` and `node --test job-tracker/apps-script/tests`.
- Use path filters so each job runs only when its folder changes. No secrets are used in CI, and no live Google or AI calls are made.

### 13.3 Delivery plan (maps to the GitHub milestones)
| Order | Milestone | Issues | Blocked by |
|---|---|---|---|
| 1 | **J1 Apps Script foundation** | #34 statuses, #35 App ID and Review, #24 Indeed, #36 access functions | C3, C5 for #35/#34; C2 for #36; Q11 for #24 |
| 2 | **J2 Backend and data** | #28 skeleton, #37 models, #38 sync and duplicates, #31 CI | Q8 for #38; Q4 (local run) assumed |
| 3 | **J3 Dashboard** | #30 table, Kanban and panel; #39 Quick Add and Review; #40 application page | Q5 for Kanban rules |
| 4 | **J4 Contacts and log** | #41, #42 | Q10 (phone) |
| 5 | **J5 Follow-ups and AI** | #43, #44, #45 | **C1 must be decided before #44**; Q6, Q9 |
| parallel | **J6 Extension spike** | #26, #25 | Q15 |
| later | **J7 Phase 2** | #46, #29 | Q16 |

Every PR follows `CLAUDE.md`: a feature branch, ruff, pytest and the new CI jobs passing, `security-review` on implementation PRs, a PR body with Summary, Changes, Testing and Notes for review, and the owner merges.

---

## 14. Areas of concern and policy conflicts

These are the places where this spec **cannot satisfy every rule at once**. Each needs an owner decision, or an explicit acceptance of the risk, before the components marked against it are built.

### C1. Privacy rule vs the decided Gemini free-tier default. **Hard conflict.**
- **Rule A** (INTENT > Privacy and security): "No new data about contacts goes anywhere except my own storage."
- **Rule B** (INTENT > AI provider and cost, Q1 decided): Gemini free tier is the default AI provider, and grounding uses Gmail threads and logged conversations, which are third-party personal data.
- **Why both cannot hold:** any external AI provider receives contact data, including the Claude Pro hand-off. In addition, Google's Gemini API terms for **unpaid** use, at the time of writing, allow Google to use submitted content to improve its products, including human review. Verify the current terms before building. Even with pseudonymisation (§10.4), the message *content* leaves the machine.
- **What the spec does:** all mitigations by default: preview and exclusion, Gmail and extension sources unticked by default, pseudonymisation of identifiers, nothing stored beyond a manifest, and the destination named on every send.
- **What it cannot do:** make Rule A true while Rule B is used.
- **Options:**
  1. **Amend Rule A** to "…except where I explicitly send a previewed, pseudonymised excerpt to my chosen AI provider". *Recommended*: it matches the decided Q1 workflow.
  2. Keep Rule A as written and make the default a **local model** (for example Ollama). This conflicts with Q1's Gemini default, and quality and hardware need checking.
  3. Use the paid Gemini tier, whose terms differ. This conflicts with the "no paid API" rule.
- **Blocks:** #44 and #45 (AI drafts), and FR-17 (AI summaries).

### C2. "Run locally, no public endpoint" vs the Apps Script `doPost`/`doGet` web app
- **Rule A** (INTENT Q4, recommended): run locally, "no public endpoint".
- **Rule B** (INTENT Q7, decided): "The app writes to the Sheet only through an Apps Script **`doPost` endpoint**…". Q6 (recommended) adds a `doGet` that returns Gmail thread text, protected by a shared secret.
- **The conflict:** an Apps Script web app that a local server can call without a Google sign-in must be deployed so that *anyone* can reach it, with only a shared secret in between. That is a public internet endpoint that can **write the Sheet** and **read Gmail**. A leaked or guessed secret, or a replayed request, exposes both. Web apps also cannot read custom request headers, so the secret has to travel in the URL or the body, where it tends to end up in logs.
- **This spec's design:** keep Q7's substance (all writes go through the script under the same lock, with optimistic concurrency) but change the transport to the **Apps Script API `scripts.run`**, called with the owner's OAuth token. There is then no anonymous endpoint at all.
- **Costs to verify in a J1 spike:**
  - the script must use a standard Google Cloud project and be deployed as an API executable;
  - the OAuth token must include the scopes the called functions use, which includes Gmail read for `apiGmailContext`, so the backend token is broader than `spreadsheets.readonly` alone;
  - execution-time and quota limits apply.
- **Decision needed:** accept `scripts.run` as the Q7 transport (*recommended*, a wording change to Q7), or keep `doPost`/`doGet` and accept a public endpoint guarded by a secret. In the second case the spec would add HMAC-signed requests with a timestamp and nonce, secret rotation, and a separate read-only Gmail function with tight caps.
- **Blocks:** #36.

### C3. Where the Needs Review flag lives
- **Rule A** (Q2, decided): SQLite owns "…resumes and **review flags**".
- **Rule B** (Q12, recommended) and the INTENT exit criterion: "A LinkedIn 'sent to X' email produces a **row flagged** Needs Review". The flag is set by the **script**, which cannot write to SQLite.
- **Design:** column **S in the Sheet is authoritative** for Needs Review. The script sets it, and the app clears it through the script. SQLite keeps a mirror and the reason text. This follows the exit criterion and Q12, but contradicts the letter of Q2.
- **Decision needed:** confirm that Q2's "review flags" means the app's cached copy (*recommended*), or redesign so that the backend scans for incomplete rows after each sync and owns the flag. That alternative breaks "flagged by the script" whenever the app is not running.

### C4. Notes truncation vs "never discard the original" and "never overwrite a manual correction"
- `Code.js` `addNote` **keeps only the last 300 characters** of column P every time it adds an automatic note. Any longer manual note in P is silently cut from the front.
- This conflicts with INTENT > Data integrity ("never overwrite a correction I made by hand") and with the spirit of "never discard original text".
- **Design:** column P becomes **script-owned** (the automatic log). The app's notes live in SQLite (`notes_long`), and existing P content is imported once as a read-only "Sheet notes" block.
- **Decision needed:** accept this (*recommended*), or change `addNote` to put automatic notes in a new column. That would change the Sheet layout the owner uses every day.

### C5. Status migration vs "never rewrite existing rows"
- **Rule A** (INTENT > Data integrity): "Never delete or rewrite existing rows during migration."
- **Rule B** (Q3, decided): "Rename the existing Sheet values in a single, backed-up migration pass", which rewrites column I of existing rows.
- **Design:** treat this as the one explicitly authorised exception. It is limited to column I and to the four mapped values, with a full backup sheet, a dry-run log, and owner sign-off in the PR.
- **Decision needed:** confirm the exception (*recommended*). The alternative is for the app to map old values on read and leave the Sheet unchanged. But the script would then keep writing old values, so the script and the app would show different vocabularies.

### C6. Automation forward-only rules vs free manual moves (Kanban)
- **Rule A** (Q5, recommended): manual moves between any statuses are allowed.
- **Rule B** (INTENT): "Automation must never overwrite a correction I made by hand without a safeguard."
- **The risk:** if the owner moves a row *backwards*, for example from Interview Scheduled back to Assessment, the script's forward-only logic will move it forward again on the next matching email, even an old one inside the 3-day lookback.
- **Design:** the manual-change guard (§6.3, §8.4). Automation ignores emails dated before the last manual change on that row. This is a safeguard, not a guarantee: a genuinely new email after the manual change still moves the status.
- **Decision needed:** accept this behaviour (*recommended*), or add a per-row "freeze automation" toggle.

### C7. 14 statuses vs the colour and accessibility standard
- This is not a policy contradiction, but a UX constraint the owner might not expect. Giving each of the 14 statuses its own colour, on Kanban headers, badges or the chart, would break the `dataviz` limit (8 categorical hues at most; colour-blind separation fails beyond that) and would collide with the reserved status colours.
- **Design:** neutral status badges, one-hue bars and text labels (§11.5). Colour is used only for the Needs Review, Overdue and error states.

### C8. Policies not provided
As set out in §2: **no brand, security or UX policy documents were available.** Conformance to them is **unverified**, and the stand-in baselines may differ from the real ones. This is the largest residual risk for "ready to hand to engineering". If the real policies exist, a review pass against them is needed before J3, which is the first UI milestone.

### C9. Smaller concerns (no conflict, but worth knowing)
- **Two duplicate rules until Q8 is decided.** The script's current rule (company + source ± 3 days) and the app's differ, so the same email could be treated differently. §6.4 puts both on one shared rule, which needs Q8.
- **The Gemini key is an API key.** The old "no API key" constraint was replaced by Q1. The key is a secret (keyring only) even though the tier is free.
- **Gmail Compose link length.** Very long drafts cannot be passed in the URL, so Copy is the fallback (FR-25).
- **The `Code.js` deployment is manual** (copy and paste). Drift between the repo and the live script is possible. `apiPing` returns a version string, and the app warns when it does not match the repo's expected version.
- **The 45-day Ghosted rule runs automatically** and clears follow-ups. It is not in the requirements interview, and its day count is pending (Q14).
- **The extension and LinkedIn's terms.** Automated reading of LinkedIn pages may break its User Agreement even when it is user-initiated. That is the first gate in the J6 spike.

---

## 15. Decisions still needed

| Item | Needed before | Recommended answer (from INTENT or this spec) |
|---|---|---|
| **C1** Privacy vs Gemini | #44 (J5) | Amend the privacy rule to allow previewed, pseudonymised excerpts sent to the chosen provider |
| **C2** Transport for Q7 | #36 (J1) | Use `scripts.run` with OAuth; no public web app |
| **C3** Owner of Needs Review | #35 (J1) | The Sheet's column S is authoritative; SQLite mirrors it |
| **C4** Ownership of the Notes column | #35 (J1) | P is script-owned; app notes live in SQLite |
| **C5** Migration exception | #34 (J1) | Allow it for column I only, with backup and dry run |
| **C6** Manual-change guard | #34 (J1) | Accept the guard |
| **Q4** Run locally | #28 (J2) | Yes, Phase 1 runs locally |
| **Q5** Kanban rules | #30 (J3) | Any move; confirm the three terminal statuses |
| **Q6** Gmail context source | #44 (J5) | Through the script (with the transport from C2) |
| **Q8** Duplicate rule | #38 (J2) | §6.4 |
| **Q9** Reply detection | #43 (J5) | FR-21 |
| **Q10** Phone field | #41 (J4) | Optional E.164 phone number |
| **Q11** Indeed emails | #24 (J1) | Check the real emails first |
| **Q12** Review column | #35 (J1) | Column S (see C3) |
| **Q13** Resumes | #37 (J2) | A label plus an optional link; no upload |
| **Q14** Ghosted days | #34 (J1) | Keep 45, configurable |
| **Q15** Extension spike | #26 (J6) | 1–2 days, three gates |
| **Q16** Phase 2 scope | #46 (J7) | Out of this spec |
| **Policies** (C8) | J3 | Supply the real brand, security and UX policies, or confirm the stand-ins |

---

## 16. Traceability

| INTENT item | Spec section | Issue(s) |
|---|---|---|
| 1. Application records | §6, §7.1 | #28, #37, #38, #39 |
| 2. Needs Review flag | §6.1 (S), §7.2, §8.2 | #35, #39 |
| 3. Statuses | §6.3, §8.1 | #34 |
| 4. Dashboard | §7.3, §11.2, §11.5 | #30, #39 |
| 5. Application detail | §7.4, §11.2 | #30, #40 |
| 6. Contacts | §6.2, §7.5 | #41 |
| 7. Communication log | §6.2, §7.5, §10.6 | #42 |
| 8. Follow-up scheduling | §7.6 | #43 |
| 9. AI follow-up messages | §7.7, §10 | #44, #45 |
| 10. Chrome extension | §7.8 (FR-31) | #26, #25 |
| 11. Placeholders | §7.8 (FR-29) | #46 |
| Constraints: data integrity | §5.2 (D2, D3, D6), §6.4, §8, C3–C6 | J1, J2 |
| Constraints: AI reliability | §10.2–10.4 | #44, #45 |
| Constraints: user control | FR-25–28, §10.4 | #45 |
| Constraints: privacy and security | §12, C1, C2 | all |
| Q1 (decided) | §10 | #44 |
| Q2 (decided) | §5.2 (D5), §6 | #37, #38 |
| Q3 (decided) | §6.3, §8.1 | #34 |
| Q7 (decided) | §5.2 (D2, D3), §8.4, C2 | #36 |
