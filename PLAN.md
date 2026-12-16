# Plan: job-search tracker, Phase 1 (from INTENT.md and spec.md, 2026-12-15)

Covers milestones J1–J6. J7 (Phase 2) is not planned here; its sections stay "Coming Soon". The design, and every rule this plan relies on, is in [`spec.md`](spec.md). This plan replaces the job-tracker parts of `docs/PLAN-prep-app-and-job-tracker.md`.

## Files that change
**Apps Script (J1)**
- `job-tracker/apps-script/Code.js`: statuses, safeguards, columns R and S, Notes fix, the `api*` functions, `SCRIPT_VERSION`, the Indeed parser.
- `job-tracker/apps-script/tests/*.test.js` (new): `node:test` tests of the pure functions.
- `job-tracker/apps-script/tests/fixtures/` (new): anonymised email subjects, and the duplicate-rule test vectors shared with the backend.

**Backend (J2–J5), all new, under `job-tracker/backend/`**
- `pyproject.toml`: runtime dependencies and ruff settings extended from the root.
- `alembic/`: database migrations.
- `app/main.py`, `app/config.py`, `app/security.py`: app start-up, settings and the data directory, the session token and Host check.
- `app/models.py`: SQLAlchemy models (spec §6.2).
- `app/google/sheets_reader.py`, `app/google/script_client.py`: the read-only Sheets API, and `scripts.run` with the version check.
- `app/sync.py`, `app/duplicates.py`: idempotent sync and the shared duplicate rule.
- `app/routes/*.py`: the API in spec §9.
- `app/followups.py`: the follow-up state machine.
- `app/ai/provider.py`, `app/ai/gemini.py`, `app/ai/handoff.py`, `app/ai/context.py`, `app/ai/pseudonymise.py`, `app/ai/check.py`: the AI subsystem.
- `tests/`: unit and integration tests, with fakes for the script, Sheets and AI providers.

**Frontend (J3–J5), all new, under `job-tracker/frontend/`**
- `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `eslint.config.js` (bans `dangerouslySetInnerHTML`).
- `src/tokens.css`: design tokens (spec §11.6).
- `src/pages/`: Dashboard, Applications, ApplicationPage, Contacts, ContactPage, FollowUps, Settings, and the three Coming Soon pages.
- `src/components/`: the side panel, the Kanban board with a "Move to…" menu, the follow-up composer, the context preview, the status bar chart with a table view, and the banners.
- `src/**/*.test.tsx` and `e2e/*.spec.ts`: Vitest and Playwright tests.

**Repository**
- `.github/workflows/ci.yml`: adds the `backend`, `frontend` and `apps-script` jobs, with path filters.
- `.gitignore`: adds `*.db`, `*.sqlite*`, `job-tracker/**/data/`, `node_modules/`.
- `README.md`: how to run the app locally.

**Extension (J6), only if the spike is a go:** `job-tracker/extension/`.

## Order of work
Each step is one issue and one PR. A **Gate** line means stop until the owner has done that.

**J1: Apps Script foundation**
1. Move the pure functions in `Code.js` into a section that Node can load. Add `node:test` tests and the `apps-script` CI job. Behaviour does not change.
2. **#35:** App ID in R, Review in S, and the append-only `addNote` with no 300-character cap. (Q12: column S; Q8: the refined duplicate rule, where a possible duplicate flags the existing row. Both decided.)
3. **#34:** the 14 statuses, the lock rules, manual-change timestamps (`onEdit`, one `manual:<appId>` Script Property per row), and the Ghosted count with `STALE_DAYS` and the manual move into Applied. Then the migration:
   1. The owner runs the dry run.
   2. Gate: the owner approves the report.
   3. The owner runs the approved migration.
4. ~~**#36, step 1:** the `scripts.run` feasibility test, against a copy of the Sheet. Gate (**R1, blocking**): the owner accepts the scopes, or decides the way forward.
5. **#36, step 2:** the `api*` functions and `SCRIPT_VERSION`.~~ **Superseded by C10 (2026-12-16, spec §14.4):** the scope check showed full Gmail access; the app no longer writes to the Sheet, so #36 is closed as superseded.
6. **#24:** the Indeed parser. First inspect which Indeed emails actually arrive, then parse genuine confirmations only (Q11, decided).

Steps 2, 3 and 4 can run in parallel once step 1 is merged.

**J2: Backend and data.** Runs locally (Q4, decided).
1. **#28:** the backend skeleton: config, data directory outside the repo, session token, Host check, and the Google OAuth flow with keyring storage.
2. **#37:** SQLAlchemy models and the first Alembic migration. Resumes are labels with an optional local path or link (Q13, decided).
3. **#38:** the Sheet sync and the shared duplicate rule (Q8, decided).
4. **#31:** the `backend` CI job.
5. **C10 intake sync** (spec §14.4): a baseline per Sheet row, apply-or-suggest changes, Sheet rows linked to existing applications, removed rows kept.
6. **Local write API:** create, edit, status change and clear review, saved in SQLite, each with an activity entry.
7. **Daily backups** of the database to `backups/` in the data directory (a setting, so it can move to a Drive folder later).

**J3: Dashboard and applications.** Gate: the pre-J3 review (C8), recorded on #30 (passed 2026-12-15). After C10, J3's write actions save locally and no longer wait for #36.
1. Frontend skeleton, tokens and the `frontend` CI job.
2. **#30:** the table view, Kanban and side panel. Confirmation for Accepted, Rejected and Withdrawn; a timeline entry for every manual change (Q5, decided).
3. **#39:** Quick Add and the Needs Review list. **#40:** the full application page.

**J4: Contacts and communication log**
1. **#41:** contacts and application–contact links. Optional phone with country code (Q10, decided).
2. **#42:** the communication log and AI summaries. The summaries use the Claude hand-off only until the J5 Gemini gate passes.

**J5: Follow-ups with AI**
1. **#43:** follow-up scheduling and history. Reply detection (Q9, decided); the Gmail part is unavailable after C10 until a new decision.
2. **#44:** the provider interface, context preview, pseudonymisation and check, with the Claude hand-off first. Gate before Gemini is turned on: the owner checks Google's current terms. Gmail context (Q6) is unavailable after C10 until a new decision.
3. **#45:** the email, LinkedIn and WhatsApp drafts.

**J6: Extension spike** (in parallel with J2–J5)
1. **#26:** a time-boxed spike and a go or no-go note. One to two days (Q15, decided); built in Phase 1 only if feasible and compliant.
2. **#25:** personal use or publish, only if the spike is a go.

## Risks
- **Resolved by C10 (2026-12-16):** R1 (blocking): the `scripts.run` OAuth scopes. The token may need full Gmail and send-mail access. Mitigation: no #36 step 2 work before the owner accepts the scopes.
- **R2–R4: deployment, token expiry and triggers.** Moving the script to a standard Cloud project could affect the 7 AM trigger, Testing-mode tokens may expire every 7 days, and `onEdit` or `Spreadsheet.copy` may need extra scopes. Mitigation: the feasibility test checks each one.
- **The live Sheet is the only copy of the real data.** Mitigation:
  - every J1 change is tried on a copy of the Sheet first;
  - the migration needs a dry run, a fingerprint approval and a full backup;
  - the Sheet's version history is the fallback.
- **Manual paste of `Code.js` (R9).** If the paste is missed, the app blocks Sheet writes. Mitigation: every PR that touches `Code.js` bumps `SCRIPT_VERSION` and says "paste into Apps Script" under Notes for review.
- **Node.js version drift.** Node v26 is installed on the dev machine (checked 2026-12-15: `node --check Code.js` passes). CI must pin the same major version (`actions/setup-node` with `node-version: 26`), so local and CI results agree.
- **Status chip contrast (found with the dataviz contrast check).** No text colour reaches 4.5:1 on a filled critical chip (`#dc3c3d`). Mitigation: a spec change proposed separately, with chips that have a status-coloured icon and border and the label in the normal text colour. Decided on 15 Dec 2026 (pre-J3 review, #30): chips are outlined, and the light-mode warning and serious colours are darkened so their icon and border reach 3:1 (spec §11.6).
- **Owner checks still gate some steps** (all open questions are decided). Mitigation: a gated step waits; the gates above name the check (R1, migration approval, pre-J3 review, Gemini terms).
- **Gemini free-tier quotas and terms (R6).** Mitigation: the Claude hand-off works without Gemini, so J5 can ship before the Gemini gate passes.

## Proof
The Phase 1 exit criteria (spec §3.3), each with its evidence:

| Exit criterion | Proof |
|---|---|
| The 7 AM run and the summary email are unchanged | Owner check after each `Code.js` paste: the next morning's email arrives and the Today tab is rebuilt. |
| Every existing Sheet row appears in the app, with no losses or duplicates | A sync test against a fixture Sheet: the row count matches, and a second run changes nothing. Then one real sync with the counts compared. |
| A manual entry with only company and title appears on the dashboard and Kanban | A Playwright test and a backend integration test. |
| A LinkedIn "sent to X" email is flagged Needs Review | A `node:test` parser fixture, then one real email seen in column S. |
| A logged WhatsApp note is kept word for word, with its approved summary beside it | A backend test (no route can update the original) and a Playwright test. |
| An email follow-up opens a filled-in Gmail Compose and is never sent automatically | A Playwright test of the compose URL, plus a check that the backend has no sending code. |
| A draft contains no facts missing from the six sources | Post-generation check tests with planted facts, and an owner review of one real draft per channel. |

Also in each PR:
- `ruff` and `pytest` pass, and all CI jobs are green.
- `security-review` has run on implementation PRs.
- Accessibility (`axe-core`) and the keyboard-only Kanban tests pass.
- From J3 on: screenshots of each screen in light and dark mode.
