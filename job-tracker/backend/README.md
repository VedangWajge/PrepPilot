# PrepPilot job tracker: backend

A local FastAPI app. It listens on `127.0.0.1:8765` only and keeps its data outside the repository.
Design: [`spec.md`](../../spec.md) §5, §9 and §12. This has the settings, the local-API
protections, Google sign-in (#28) and the database models (#37). Sync and the screens come in later PRs.

## Run it
From the repository root, with the repo's virtual environment (Windows shown):

```
.venv\Scripts\python.exe -m pip install -r job-tracker/backend/requirements-dev.txt
cd job-tracker/backend
..\..\.venv\Scripts\python.exe -m app
```

Then open <http://127.0.0.1:8765/>. The page is the built frontend: build it first (see
[`../frontend/README.md`](../frontend/README.md)); without a build the page says so. Local settings, such as the hosted database address, can go in `job-tracker/backend/.env`
(copy `.env.example`). The file is ignored by git, real environment variables override it, and only
`PREPPILOT_*` and `DATABASE_URL` are read from it. Never put real values in `.env.example`.

Tests and lint, from the repository root:

```
.venv\Scripts\python.exe -m pytest job-tracker/backend -q
.venv\Scripts\ruff.exe check .
```

## The database
SQLite, in the data directory as `preppilot.db`. The models are in `app/models.py` (spec §6.2) and
the schema is changed only through Alembic migrations in `alembic/versions/`. The app applies any
pending migration when it starts. To make a new one after changing a model, from `job-tracker/backend`:

```
..\..\.venv\Scripts\alembic.exe revision --autogenerate -m "describe the change"
```

Read the generated file before committing it: autogenerate misses CHECK constraints and some type
changes. The tests fail if the models and the migrations disagree.

## Where the data lives
`%LOCALAPPDATA%\PrepPilot\` on Windows, `~/.local/share/preppilot/` elsewhere. Set
`PREPPILOT_DATA_DIR` to use another folder. The app refuses a folder inside a git repository, and
`.gitignore` also blocks `*.db`, `*.sqlite*` and `job-tracker/**/data/`. Turn on disk encryption
(BitLocker on Windows) so the database is protected if the laptop is lost.

## How the local API is protected
- It binds to `127.0.0.1` and checks the `Host` header, so DNS rebinding fails.
- Every `/api` request needs the `X-PrepPilot-Token` header. The token is random, created at
  start-up and never logged. The page at `/` carries it in a `<meta name="preppilot-token">` tag.
- Requests with a foreign `Origin` are refused, and there is no CORS.
- Responses carry `Content-Security-Policy: default-src 'self'`; the API docs are switched off.

This stops malicious websites. It doesn't stop other programs running as you, which can read the
same files anyway.

## Connect Google (needed from the sync PR onwards)
1. In your Google Cloud project, create an OAuth client of type **Desktop app** and download its JSON.
2. Save it as `google_client.json` in the data directory.
3. `POST /api/google/connect` opens the browser sign-in. The refresh token goes to the OS keyring
   (Windows Credential Manager); nothing is written to a file.

Only `openid`, the account email and `spreadsheets.readonly` are requested. The scopes that
`scripts.run` needs are added after the feasibility test (#36) and your explicit acceptance (R1).

## Sync from the Sheet
1. Connect Google (above). The Sheets API must be enabled in your Cloud project.
2. Tell the app which Sheet to read: `PUT /api/settings` with `{"sheet_id": "<link or ID>"}`.
   The ID is stored in the local database, never in git.
3. `POST /api/sync/sheet` runs a sync now. While the app is open it also syncs every 10 minutes.

The sync only reads the Sheet, and it is an **intake** (decision C10): the app's database is the
source of truth, and the Sheet only brings in what the Apps Script found in Gmail. It is safe to
run any number of times: a second run changes nothing.

- Rows are matched by their App ID (column R). For each one the app keeps a **baseline**, the
  row as last seen, and acts only on what changed since.
- A **new row** is checked against every application:
  - the same job link as exactly one application: the row is **linked** to it (no new
    application; the row's later changes reach it);
  - the same job link as several, or the same company and job title (or a missing title) with
    dates within 3 days: it is created and **flagged** as a possible duplicate, naming the
    matches. Nothing is merged automatically;
  - otherwise it becomes a new application.
- A **changed field** is applied if the app still holds the old value. If you changed that
  field in the app, the Sheet's value becomes a **suggestion** instead. A status is never
  changed automatically when the app's status is On Hold, Technical Interview, HR Interview,
  Offer, Accepted or Withdrawn, or when it isn't one of the 14 statuses.
- A new `Needs review: …` note, or Review (S) being set, flags the application. Only the app
  clears the flag; clearing S in the Sheet does nothing.
- A row taken out of the Sheet is **kept and shown** in the app, marked as removed.
- Rows with no App ID, copied App IDs and unreadable dates are listed in the run's `conflicts`
  and never guessed at. If the headers have moved, the sync stops and names the column.

The first sync after this change takes each application's current values as its baseline, so
nothing already imported changes.

## Reading applications
- `GET /api/applications` lists them for the table and Kanban. Query: `status` (repeat it for
  several), `needs_review=true|false`, `q` (searches company, job title and location, matching
  `%` and `_` literally), `sort` (for example `-applied_on`; empty values always come last),
  `limit` (default 500, at most 1000) and `offset`. The reply is `{total, items}`.
- `GET /api/applications/{id}` returns the full record for the side panel and full page: the
  long notes, the job description, linked contacts (without phone numbers), communications and
  the activity timeline, newest first, and the Sheet changes waiting as `suggestions`.

Both are read-only. Each application carries `pending_suggestions` (how many Sheet changes wait
for you) and `removed_from_sheet_at` (set when its Sheet row was removed; it is still listed).

## Changing applications
All changes are saved in the local database only (decision C10); nothing is written to the Sheet.
Each one is a single transaction with its entry in the activity timeline, and any change can be
made with the session token only.
- `POST /api/applications`: Quick Add. Needs `company` and `role`; `status` defaults to
  `Applied`. The same job link as one existing application is a **409** naming it. A possible
  duplicate (the rule above) is created and flagged for review, never merged.
- `PATCH /api/applications/{id}` with `{"changes": {"location": {"expected": "Pune", "value":
  "Mumbai"}}}`. Each field carries the value the screen was showing; if any has changed since,
  the reply is a **409** listing `conflicts` and nothing is saved. An empty value clears an
  optional field. Editable: company, role, location, work_mode, source, job_link, applied_on,
  resume_label, last_communication_on, next_followup_on, salary, notes_long, job_description.
- `POST /api/applications/{id}/status` with `{"expected": "Applied", "value": "Assessment"}`.
  Any of the 14 statuses can move to any other. Accepted, Rejected and Withdrawn are a **409**
  with `confirmation_required` until the request repeats with `"confirm": true`.
- `POST /api/applications/{id}/review:clear` clears the flag and never touches the status.
- `POST /api/applications/{id}/suggestions/{suggestion_id}/accept` applies the Sheet's value
  (a status follows the same rules, including `confirm`); `.../dismiss` keeps yours. A dismissed
  suggestion comes back only if the Sheet changes that field again.
Errors are `application/problem+json`: 404 for an unknown application or suggestion, 409 for a
conflict or a missing confirmation, 422 for a value that isn't valid.

## AI requests (the Claude hand-off)
Nothing in `app/ai/` calls the network, and a test checks that. The only provider is the Claude
hand-off: the app builds a masked prompt, you copy it into Claude yourself, and you paste the reply
back.

| Route | What it does |
|---|---|
| `GET /api/ai/providers` | The providers and which one is the default. |
| `POST /api/ai/context-preview` | Builds the request and shows it: the six sources (Gmail and the extension are shown as unavailable), each item with an Include choice and its text, the masked prompt exactly as it would be sent, and who receives it. It only reads: nothing is stored or sent. |
| `POST /api/ai/drafts` | Needs `approved: true` and the `prompt_sha256` from the preview, so only what you saw can be used. Turning masking off for one request also needs `confirm_unmasked`. Returns the prompt to paste (hand-off). |
| `POST /api/ai/drafts/{id}/handoff-response` | Takes Claude's reply once, puts the real names back, and checks it against your records. |
| `GET` and `PATCH /api/ai/drafts/{id}` | Read a draft, edit its text (it is checked again) or mark it used or discarded. |

Names, email addresses, links, phone numbers, employee IDs and street addresses become tokens such
as `<CONTACT_1>` before anything is shown for approval. Phone numbers stay hidden even when masking
is turned off. Masking is not anonymity. The prompt itself is never stored: a draft keeps a manifest
of what went in (ids, dates and choices, not text), the prompt's hash, and, only until the reply is
saved, the map from tokens back to real values.

## Gemini (off until you turn it on)

Gemini is a second AI provider. It stays off until Settings has all three of: an API key (kept only in
the OS keyring), a model name (the app does not pick one), and a record that you read Google's current
Gemini API data-use terms and found them acceptable (decision C1). Until then only the Claude hand-off
is available.

- Code: `app/ai_providers/` (the only place with AI network code; `app/ai/` has none, and a test says so).
  It calls one fixed Google host over HTTPS, sends the key in a header, and never logs or returns it.
- Limits: no retry loop. After a rate limit of 10 seconds or less it retries once; after a daily quota
  limit it pauses Gemini until Google's reset (or 24 hours) and the dialog offers the Claude hand-off,
  which needs its own approval.
- Every request is still previewed and approved one at a time, and the button names the receiver.
- Tests use a fake HTTP session. No live call is made in tests or CI, and tests never touch the real keyring.

## Backups
The database is the only record of your edits (decision C10), so the backend backs it up every
day it runs: at start-up if today's copy is missing, and then checked every hour.
- Where: `backups\` inside the data directory (`%LOCALAPPDATA%\PrepPilot\backups`), one file per
  day, named `preppilot-YYYY-MM-DD.db`. Copies older than 30 days are removed; the newest is always
  kept. A folder inside a git repository is refused.
- Move it (for example to a Google Drive folder later): set `PREPPILOT_BACKUP_DIR` to that folder
  and restart the backend.
- Back up now: `POST /api/backup`. See them: `GET /api/backups`. The last one is also in
  `GET /api/system/status`.
- Each copy is made with SQLite's online backup and must pass `PRAGMA integrity_check` before it
  is kept.

**Restore:**
1. Stop the backend.
2. In the data directory, rename `preppilot.db` **and** any `preppilot.db-wal` and
   `preppilot.db-shm` next to it (for example add `.old`). Keep them together until you are sure:
   the `-wal` file holds the old database's latest changes.
3. Copy the backup you want into the data directory as `preppilot.db`.
4. Start the backend.
