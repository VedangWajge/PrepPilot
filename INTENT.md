# Intent: personal job-search tracker with grounded AI follow-ups
Author: Vedang Wajge. Status: draft, updated 2026-12-16 (all sixteen open questions decided; spec conflicts C1–C9 and interpretations I1–I7 decided; C10 makes the Sheet intake only; see the Decision log at the end).
Sources: `docs/requirements/final_talk.md` (requirements interview, the latest decision wins), `job-tracker/apps-script/Code.js` (the live Apps Script), `docs/PLAN-prep-app-and-job-tracker.md` (earlier plan, now superseded where it disagrees with this file).

How to read this file: **Confirmed** means decided in the requirements interview. **Proposed** means suggested but not yet decided. **Recommendation** is the author's suggested default for an open question and is not a requirement until it is accepted. A coding agent must not turn Proposed or Recommendation items into features without that sign-off.

## Problem
I apply to jobs through LinkedIn, Wellfound, Indeed and company sites. A Google Apps Script already reads Gmail every day at about 7 AM IST, updates a Google Sheet, builds a "Today" tab and emails me a summary. It still leaves gaps:

- **Missed applications.** Indeed applications are never detected: the script has no Indeed parser. LinkedIn confirmations of the form "Your application was sent to X" arrive without a job title. Easy Apply flows that send no email are never captured.
- **Contacts are just text.** Recruiters, referrers and employees are a free-text `Contact` cell. The same recruiter on three applications is three unrelated strings, and referral state is not tracked.
- **Conversations are not recorded.** LinkedIn messages, WhatsApp chats, calls and in-person talks are not stored anywhere, so a follow-up starts from memory.
- **Follow-ups are manual and generic.** The script knows when a follow-up is due (applied date + 7 days) but not what to say or whom to say it to. It also has no idea whether the recruiter already replied.
- **The Sheet is the only interface.** There is no dashboard, pipeline view or per-application detail page.

## Proposed outcome
One personal web app, a **command centre for the job search**, that works alongside the existing Apps Script. It shows every application in one place, keeps one profile per contact, records every conversation, and drafts grounded follow-ups that I always send myself.

### Phase 1: core job tracking and follow-ups (the build target)

**1. Application records (Confirmed)**
- Applications created by email detection and those I enter myself share one data model and one dashboard.
- Manual entry exists from the first release. Only **Company** and **Job title** are required; everything else can be filled in later.
- Fields: company, job title, full job description, location, work mode, source, job URL, applied date, status, resume used, salary/CTC, notes. Last communication and next follow-up are tracked automatically.
- An application can link to **many contacts** (recruiter plus referral contacts) and records **which resume** was sent. Multiple resumes are supported.
- Duplicate detection stops the same application from appearing twice, whether it came from email detection, manual entry or the extension.

**2. Needs Review flag (Confirmed)**
- When email detection finds an application but a field is missing, ambiguous or uncertain, it **still creates the record** and marks it `Needs Review`. A LinkedIn "sent to X" confirmation, which has no job title, is the main case.
- `Needs Review` is a **data-quality flag, separate from status**. A record can be `Applied` and `Needs Review` at the same time.
- I open the record, fill or correct the fields, and clear the flag.
- **Superseded by C10 (2026-12-16):** the flag now lives in the app; the Sheet's Review column is read as intake only, and the flag is cleared in the app. Original: **Where the flag lives (Decided, C3):** the Google Sheet is the source of truth for the Needs Review flag. The Apps Script sets it, even when the app is closed. The app reads and shows it, and clears it only through the authenticated Apps Script write path. SQLite keeps a synchronised copy, with the review reasons and related details.

**3. Statuses (Confirmed)**
Fixed list for Phase 1 (statuses are not customisable):
Wishlist, Applied, Referral Requested, Assessment, Assessment Submitted, Shortlisted, Interview Scheduled, Technical Interview, HR Interview, On Hold, Offer, Accepted, Rejected, Withdrawn, Ghosted.

Mapping from the statuses the Apps Script writes today (Decided; Open question 3):

| Sheet today | New status |
|---|---|
| Wishlist | Wishlist |
| Applied | Applied |
| Referral Asked | Referral Requested |
| Online Assessment | Assessment |
| Interview | Interview Scheduled, which I refine by hand to Technical or HR |
| Offer / Accepted / Rejected / Withdrawn / Ghosted | unchanged |

Shortlisted, Technical Interview, HR Interview and On Hold have no equivalent in the Sheet today.

Status rules (Decided, C6):
- Manual status changes are unrestricted, subject to the normal confirmation and validation.
- Every manual status change records a timestamp. Automation ignores email events received before the latest manual change on that application; email events after it may update the status under the automation rules.
- Automation never changes On Hold, Technical Interview or HR Interview, and never moves an application back to an earlier stage.
- No separate per-application "freeze automation" toggle in Phase 1.
- Ghosted (Decided, C9 and I3): applications still Applied after 45 days with no reply become Ghosted, as today. The number of days is configurable, and the safeguards above still apply. The 45-day count restarts **only when I manually move an application into Applied**; other status changes and edits do not reset it.
- Direct edits to the Status column in the Sheet count as manual changes too (Decided, I1). **Superseded by C10 (2026-12-16):** status changes are made in the app; a hand edit in the Sheet is treated as intake, like the script's changes.

**4. Dashboard (Confirmed: all seven elements)**
1. Total applications.
2. Applications grouped by status.
3. Follow-ups due today.
4. Upcoming interviews and assessments.
5. Applications marked Needs Review.
6. Recent activity.
7. Quick Add Application.

- **Table view** is the default the first time; **Kanban** (columns by status) is also available. Both views read the same data, and the app remembers the last view I chose.
- Table columns: Company, Job title, Status, Applied date, Location, Work mode, Next follow-up, Review flag, quick actions.

**5. Application detail (Confirmed: side panel plus full page)**
- Clicking an application opens a **side panel** without leaving the dashboard. It shows company and title, status, applied date, next follow-up, location and work mode, and linked contacts. Actions: Edit, Change status, Generate follow-up.
- From the panel, **Open full page** shows all fields, the full job description, resume used, contacts, referral history, the communication records (email, LinkedIn, manual), one chronological activity timeline, notes, and an Interview Preparation section marked "Coming Soon".

**6. Contacts (Confirmed)**
- One **central contacts directory**, with one profile per real person, linked to any number of applications.
- Profile fields: name, email, LinkedIn URL, company, designation, contact type (Recruiter, HR, Employee, Hiring manager, Referral connection) and notes. An optional phone number with country code is stored for WhatsApp chat links; messages are still sent by hand (Decided, Open question 10).
- **Per-application relationship** (stored on the link between application and contact, not on the contact): referral status, connection status, next follow-up, last communication.

**7. Communication log (Confirmed)**
- I can log a conversation from **both** the application page and the contact profile. Channels: WhatsApp, phone, in person, LinkedIn, other. No WhatsApp export or automatic WhatsApp access is needed.
- Flow: paste the original notes, save them, and **optionally** ask AI to structure them. I review and approve the summary, which is then stored next to the original and appears on the timeline.
- Rules:
  - Never discard the original text.
  - Mark AI summaries as AI-generated.
  - An unapproved summary is never treated as fact.
  - Keep the date, channel, contact and application with each entry.
  - One conversation appears once, even though it is visible from both the application and the contact.

**8. Follow-up scheduling (Confirmed)**
- Default interval is **7 days**, and I can change it per application and per contact.
- After sending, I log the interaction and reschedule. Follow-up history is kept.
- No reminder fires when the recruiter has already replied: a reply dated after the last follow-up pauses it and shows "Reply received: review" (Decided, Open question 9).
- AI-based scheduling, for example from what the recruiter promised, is a **future** enhancement, not Phase 1.

**9. AI follow-up messages (Confirmed)**
- Flow: a follow-up becomes due and appears on the dashboard. I pick **one** channel, AI drafts a message for that channel only, I edit it, send it **myself**, log it, and set the next date.
- **Email:** AI drafts the recipient, subject and body. The app opens Gmail Compose with them filled in, and I click Send. A Copy option is always available, and it replaces the Gmail button when the compose link would be too long (Decided, C9).
- **LinkedIn:** AI drafts the message. The app offers Copy and a link that opens the contact's profile or conversation.
- **WhatsApp:** AI drafts the message. The app offers Copy and a link that opens a chat with the contact.
- Grounding: the draft may use only these six sources:
  1. Earlier Gmail threads.
  2. LinkedIn messages I logged by hand.
  3. LinkedIn messages captured by the extension, if it is built.
  4. The application details and job description.
  5. Earlier follow-ups, referral requests and replies.
  6. Communication updates I entered by hand.
- The newest verified communication carries the most weight. The AI must **never invent** a conversation, a promise or a reply.

**10. Chrome extension (Confirmed: investigate in Phase 1, build only if feasible)**
- Investigate whether it can capture LinkedIn contact details and conversation snippets from the page I am viewing and link them to a contact and an application.
- The investigation covers technical effort, LinkedIn's terms and restrictions, and how reliable the page structure is. If it is feasible within Phase 1, build it; otherwise move it to Phase 2.
- The app must work fully without the extension.
- Feasibility comes first (Decided, C9). No scraping or automation that breaks LinkedIn's restrictions is built in any case.

**11. Placeholder sections (Confirmed)**
Interview Preparation, AI Mock Interviews and Learning appear in navigation, each labelled "Coming Soon", with no working features.

**Phase 1 is done when:**
- The Apps Script still runs at 7 AM and sends its email summary unchanged.
- Every existing Sheet row appears in the app, with nothing lost and no duplicates.
- A manual application with only company and title is saved and appears on the dashboard and the Kanban board.
- A LinkedIn "sent to X" email produces a row flagged Needs Review.
- A logged WhatsApp note is kept word for word, and its approved AI summary sits next to it.
- An email follow-up opens a filled-in Gmail Compose and is never sent automatically.
- A drafted follow-up contains no facts that are missing from the six sources.

### Phase 2: interview preparation and advanced features
- **Interview Preparation** (accepted provisionally, Open question 16: shown as "Coming Soon" in Phase 1; confirmed before it is built):
  1. Company overview.
  2. Technical topics from the job description.
  3. Technical questions and answers.
  4. HR questions.
  5. Coding questions for the role.
  6. Questions about my resume.
  7. A personal preparation roadmap.

  The existing `interview-prep/topics/` bank (11 files with answers) is the starting content.
- **AI Mock Interviews**: live mock interviews in text or voice mode, with questions tailored to the job description, live transcripts, answer scoring and feedback, weak-area detection, and take-over mode. The interaction and technical design are still open. The existing `.claude/agents/interviewer.md` and `vedang.md` and the `/interview` command are the working prototype.
- **Learning and progress**: topic tracking, weak areas, a revision list, interview readiness, and priorities driven by interview results.
- The **Chrome extension**, if it is not built in Phase 1.
- **AI job-description extraction** from pasted text, and from the job URL where the site allows it. Manual entry always remains.
- Better contact and networking workflows.

### Future (not Phase 1 or 2)
AI-based follow-up scheduling, custom statuses, a dedicated Networking Dashboard, advanced referral management, moving the Apps Script's work into FastAPI piece by piece, and multiple users.

### Out of scope
- Any automatic sending of email, LinkedIn or WhatsApp messages.
- Scraping or automating LinkedIn or Indeed.
- Importing WhatsApp chat exports.
- The "shared investment dashboard" mentioned once in the interview; it is unrelated until clarified.

## Affected users and systems
- **Me (single user).** I am the only user in Phase 1. The data model must still allow more users later; for example, every record carries an owner.
- **Contacts** (recruiters, HR, employees, hiring managers, referrers). They are only ever messaged by me, by hand.
- **Google Apps Script (`job-tracker/apps-script/Code.js`).** It must keep working during Phase 1, even when the app is not open. What it does today:
  - It runs `dailyRun` at 7 AM IST, protected by a `LockService` script lock. It scans Gmail over the last 3 days and skips message IDs it has already seen (the last 600, kept in Script Properties).
  - It detects new applications from **LinkedIn** ("your application was sent to X", "Your application to ROLE at X") and **Wellfound** ("Application to X successfully submitted"), plus Wellfound "expired" digests, which it marks Ghosted.
  - It reads other emails for offer, rejection, assessment and interview keywords and matches them to a row by company name. Emails it cannot match go to a **Review** list in the Today tab, not into a row.
  - Status changes are never downgrades. Rows marked Offer, Accepted or Withdrawn are never touched, and Applied rows with no reply for 45 days become Ghosted.
  - New Applied rows get `Next follow-up = applied + 7 days`.
  - Each run rewrites the **Today** tab and emails me the summary. (The earlier CallMeBot WhatsApp reminder was removed on 2026-12-14.)
  - Duplicate rule: the same normalised company and source, with an applied date within 3 days.
- **Google Sheet `Sheet1`, columns A–Q:**

| Col | Field | Col | Field |
|---|---|---|---|
| A | formula, never written | J | Resume |
| B | Company | K | Contact (free text) |
| C | Role | L | Last communication |
| D | Location | M | Next follow-up |
| E | Work mode | N | formula (days), never written |
| F | Source | O | Salary |
| G | Job link | P | Notes (script appends `[auto date]` notes; today it keeps only the last 300 chars, which C4 removes) |
| H | Applied date | Q | formula (flag), never written |
| I | Status | | |

  The script reads only columns A–Q, so new columns from R onwards will not break it.
- **Gmail**: the source of application emails and of the thread history used to ground follow-ups.
- **This repository (PrepPilot)**: the new FastAPI backend and React frontend live here, under `job-tracker/`, next to `interview-prep/` and `.claude/agents/`, which Phase 2 reuses. The milestones M0–M5 in `docs/PLAN-prep-app-and-job-tracker.md` and on GitHub must be **regrouped around Phase 1 and Phase 2** before work starts.

## Constraints
**Tech direction (Confirmed):** React frontend, Python FastAPI backend, the existing Apps Script and Google Sheet, Gmail. (**Changed by C10, 2026-12-16:** the Apps Script and the Sheet stay, as the email intake; the app's own database is the record.)

**Migration (Confirmed: gradual)**
- Phase 1 keeps the Apps Script, its 7 AM run, and its email summary.
- Each Apps Script job is retired only after its FastAPI replacement is stable and tested.

**Data integrity**
- One data model for applications whether they come from email detection or manual entry. Duplicate detection is required.
- Automation must never overwrite a correction I made by hand without a safeguard. **Today the script breaks this rule for the new statuses**: they have no rank, so `setStatus` treats any email as an "upgrade" and would overwrite statuses such as On Hold or Technical Interview. The script must be updated before the new statuses are used.
- Never write to formula columns **A, N or Q**. Never delete or rewrite existing rows during migration.
  - **The one authorised exception (Decided, C5)** is the status rename from Open question 3. It needs:
    - a complete backup first;
    - a dry-run report of the proposed changes;
    - changes to column I (Status) only, and only to the agreed old values;
    - unknown or unmapped statuses flagged for manual review, not changed;
    - my approval before the real run;
    - every other column and value preserved.
- **Notes are never truncated (Decided, C4).**
  - The script's 300-character cut of the Notes column (P) is removed.
  - Existing P content is kept, and stays accessible as historical notes.
  - Automatic notes are only appended and never overwrite what I wrote.
  - New detailed notes I enter in the app are stored in SQLite.
- Sync is **idempotent**: running it twice changes nothing.
- There must be **one writer per field at a time**. The app and the Apps Script must not both edit the same cells blindly (see Open question 7).
- **One duplicate rule (Decided, C9):** manual and automatic creation use the same duplicate-detection rule, so neither creates a duplicate of the other. The rule itself is Open question 8.
- **Apps Script version drift (Decided, C9, corrected by I7):** the app detects when the deployed Apps Script version differs from the version it expects. A warning alone is not enough: **all writes through the script are blocked until compatibility is verified.** Read-only access stays available where it is safe.

**AI reliability**
- The AI uses only the six sources and never invents a conversation, a promise or a reply.
- Original notes are always kept, and AI summaries are labelled as AI-generated.
- Only summaries I approve count as verified context.

**User control**
- Nothing is sent automatically. Email needs me to click Send in Gmail; LinkedIn and WhatsApp messages are sent by hand.
- Every generated message can be edited.
- Every automated step has a manual alternative.

**Integration reliability**
- The Apps Script keeps working whether or not the app is running.
- Not every email can be parsed, so the app must handle partial records gracefully.
- The extension is never a prerequisite.

**AI provider and cost (Confirmed 2026-12-15, Open question 1)**
- **No mandatory paid AI API in Phase 1.** All external AI use stays under my control. The app never switches to a paid API by itself.
- AI sits behind a **provider-independent interface**. Phase 1 has two providers: **Gemini free tier** (the default) and **Claude Pro manual hand-off** (the fallback). Claude API, Ollama or other models can be added later without redesigning the app.
- Generation flow:
  1. Gather context from the six approved sources and build a structured prompt.
  2. Try an eligible Gemini free-tier model.
  3. On success, show the result as an editable draft.
  4. If the quota is exhausted, a rate limit applies or the service is down, offer the Claude Pro hand-off. I copy the prepared prompt into Claude, then paste the reply back.
  5. The reply is shown as an editable draft. I review it, edit it and send it myself.
- Quota and rate-limit errors are handled quietly. When the quota is exhausted the app does **not** retry repeatedly; it goes straight to the hand-off.
- **Before anything leaves the app**, I see exactly which communication context will be sent to the external provider, and I can remove sensitive or irrelevant parts first.
- Free-tier terms can allow the provider to use submitted content to improve its products; check Google's current terms before sending real recruiter conversations. This is the reason for the preview-and-exclude rule above.
- **Privacy controls for every AI request (Decided, C1):**
  - Contact and communication data stays in local storage by default.
  - The app sends selected information to Gemini or Claude only after I explicitly approve **each individual request**.
  - Before sending, it shows exactly what will be shared and which provider will receive it.
  - Names, email addresses, phone numbers and other identifying details are pseudonymised by default.
  - I can exclude specific communication sources or excerpts. Editing an excerpt in the preview changes only the outgoing text, never the stored original (Decided, I4).
  - I can turn pseudonymisation off for one request only, after an explicit warning and a confirmation (Decided, I5).
  - Recruiter conversations and personal data are never sent automatically or in the background.
  - The same controls apply to the Gemini API and the Claude manual hand-off.
  - Pseudonymisation does not guarantee anonymity: message content may still identify people.
  - The provider's current data-use terms are checked before external generation is enabled.
- The Gemini API key is stored in the OS keyring or another secure secrets store. It is never exposed in frontend code and never committed to git (Decided, C9).

**Privacy and security**
- Keep the repository private, and never commit secrets or tokens.
- Personal data, such as phone numbers, is not committed in plain text.
- Credentials and OAuth tokens live in environment variables or local secret storage.
- No new data about contacts goes anywhere except my own storage, **except** information I approve for one AI request under the privacy controls above (Decided, C1).
- **Hosted use (Decided, C11).** When hosted, my data (applications, contacts, notes, salary) is stored on the host's database and the app is reachable from the internet. It is protected by a password sign-in and by the controls in `spec.md` §12.2 (T10 to T17). The Google refresh token and the Gemini key are stored encrypted in the database, with the key held only in the host's environment settings. I accepted this change to "local only" knowingly.
- **No public endpoints (Decided, C2).** The Apps Script exposes no publicly reachable `doPost` or `doGet`. The app calls it through Google's authenticated Apps Script API (`scripts.run`) with OAuth.

**Working standards (Decided, C8: temporary, until real policies are supplied)**
- Branding: the existing PrepPilot design, including its colours and dark-mode conventions.
- Security: OWASP ASVS Level 1 as the baseline.
- Accessibility: WCAG 2.2 AA as the target.
- Dashboard charts: the `dataviz` skill and its pre-checked colour guidance.
- These are working standards, not claims of verified compliance. Branding, contrast, accessibility and security requirements are reviewed before J3, the first UI milestone.
- **Status colours (Decided, C7):** neutral status badges rather than 14 colours, and a small consistent palette. Meaningful colours are reserved for warnings, overdue follow-ups, errors and important alerts. Charts stay consistent and readable.

**Scale**
- Personal-first: no multi-user SaaS features such as billing, teams or admin.
- The data model must still allow them later: contacts are separate from applications, and the links between them are stored on their own.

## Open questions
Each question is now decided. The original context is kept so the reasoning stays visible.

**Decided on 2026-12-15:** all sixteen questions. Questions 1, 2, 3, 7 and 14 were decided first; questions 4–6, 8–13, 15 and 16 were decided later the same day. Decisions C3 and C2 clarify questions 2 and 7, as noted under each.

1. **AI provider for Phase 1.** **DECIDED:** a hybrid, provider-independent design. Gemini free tier is the default, and the Claude Pro manual hand-off is the fallback. The full rules are under Constraints > AI provider and cost.
2. **Database and source of truth.** **DECIDED:** all three recommendations accepted.
   - **SQLite with the SQLAlchemy ORM** for Phase 1, so it can move to Postgres later.
   - **Superseded by C10 (2026-12-16):** SQLite is the source of truth for all application data. Original: **Hybrid source of truth:** the Sheet owns the existing application fields (columns B–P). SQLite owns the new entities: contacts, application–contact links, communications, follow-up history and resumes, plus the review reasons and related details.
   - **Clarified by C3:** the operational **Needs Review flag** lives in the Sheet, which is its source of truth. SQLite keeps a synchronised copy. (The earlier wording gave "review flags" to SQLite.)
   - A **stable UUID-based App ID** in new column R of the Sheet, because row numbers and the formula column A are not stable.
3. **Status mapping and the Apps Script status logic.** **DECIDED:** accepted.
   - The mapping table above is final.
   - Update `RANK`, `ACTIVE` and `LOCKED` in `Code.js` to the 14 statuses. On Hold, Technical Interview and HR Interview are never moved by automation; Interview emails set Interview Scheduled.
   - Rename the existing Sheet values in a single, backed-up migration pass, under the safeguards of C5 (Constraints > Data integrity).
4. **Authentication and deployment.** **DECIDED:** local deployment for Phase 1.
   - FastAPI and React run on my laptop. No hosting cost and no public endpoint.
   - Google OAuth is used only for Sheets and Gmail access.
   - Hosting and single-user Google sign-in can be considered once Phase 1 is stable; that would need its own decision.
   - **Amended 2026-12-28 (C11): hosting is now decided.** The app may also run on Render's free tier with a Neon Postgres database so I can use it from any device; running it on my laptop stays supported. See the Decision log and `docs/hosting.md`.
5. **Kanban moves and allowed status changes.** **DECIDED:**
   - Manual changes between any statuses are allowed (as C6 also says).
   - Moves to **Accepted, Rejected or Withdrawn** ask for confirmation.
   - **Every** manual status change writes a timeline entry.
   - Automation still only moves statuses forward (C6).
6. **How to fetch Gmail threads for grounding.** **Unavailable after C10 (2026-12-16)** until a new decision (the `scripts.run` path was rejected). Original: **DECIDED:** an Apps Script function returns recent thread text for a given company or contact email. The app calls it through the authenticated Apps Script API (`scripts.run`), **subject to the blocking risk R1** (see question 7). Phase 2 can move this to the Gmail API in FastAPI.
7. **How the app and the Apps Script avoid writing over each other.** **Superseded by C10 (2026-12-16):** the app does not write to the Sheet, so they cannot write over each other. Original: **DECIDED:** accepted; transport set by C2.
   - The app writes to the Sheet **only through the Apps Script**, in functions that take the same `LockService` lock as `dailyRun`, so the two never write at the same moment.
   - **Transport (C2):** the app calls these functions through Google's authenticated Apps Script API (`scripts.run`) with OAuth. There is no public `doPost` or `doGet` endpoint. (The earlier wording named a `doPost` endpoint.) A small feasibility test of deployment, OAuth scopes and quotas comes before the full build.
   - **Blocking risk (R1):** `scripts.run` may require the app's token to carry every scope the script uses, including full Gmail and send-mail. The full integration does not start until the test shows the actual scopes, and whether authenticated access, the shared lock, minimum necessary permissions and the existing Gmail automation can all hold together. Security is not compromised just to keep this architecture; if they cannot all hold, I decide the way forward.
   - Every write carries the App ID and the value I last read. The script validates it and rejects the write if the cell has changed since, with clear error handling.
8. **One duplicate rule for all sources.** (Before: the script used company + source + date ± 3 days; the old plan used company + title + date ± 1 day + URL.) **DECIDED:**
   - The same job URL means the same application: a duplicate.
   - The same normalised company and title, applied within ±3 days: a duplicate.
   - **Refined:** no job title on one side, but the same company and a confirmation within 3 days, **from any source** (for example, a second LinkedIn "sent to Acme" email, or LinkedIn and then Indeed for Acme, both without a title): a **possible duplicate**. A different source does not prove a different job. No new row is created; the existing row is flagged for review, with the email's details, so a genuinely different application is never silently discarded.
   - Anything else is a new application. Two applications to the same company are not assumed to be the same job.
9. **How to tell the recruiter has replied and stop the reminder.** **DECIDED** (the Gmail half is unavailable after C10 until a new decision; logged communications still work): any inbound email from the linked contact, or any communication I log for the pair, dated after the last outbound follow-up, pauses that follow-up and shows "Reply received: review" on the dashboard. **Until R1 passes**, Gmail thread retrieval (question 6) and automatic reply detection from Gmail are unavailable; communications I log by hand still work, and authentication or security is never weakened to get around R1.
10. **Phone number for WhatsApp.** **DECIDED:** an optional phone field (with country code) on the contact profile, used only to build the chat link `https://wa.me/<number>?text=<message>`. Sending stays manual. Phone numbers stay in local SQLite, are never committed to git, and are replaced with placeholders before any AI request. Tests use made-up numbers.
11. **Indeed detection.** (The script has no Indeed parser, and it ignores `match.indeed` emails, which are job alerts.) **DECIDED:** first inspect which Indeed emails actually arrive, then add a parser for **genuine application confirmations only**, following the LinkedIn pattern and setting `Needs Review` when a field is missing.
12. **Needs Review in the Sheet.** (The script still sets column S; after C10 the app reads it as intake and clears the flag in its own database.) **DECIDED:** Sheet column **S**, named `Review`. Formula column Q stays as it is. The script sets the flag when it creates a row with missing fields; the app clears it through the script (C3). Unmatched status emails stay in the Today tab's Review list, because guessing a row would risk a false update.
13. **Storing resumes.** **DECIDED:** each resume is a label (for example `Backend-v3`) plus an optional local path or link. Each application records which label was sent. No files are uploaded to any server in Phase 1.
14. **Ghosted after 45 days.** **DECIDED (through C9):** keep the 45-day default, make the number of days configurable, and keep the agreed status safeguards.
15. **Chrome extension feasibility.** **DECIDED:** a one-to-two-day spike, using Manifest V3 and reading only the page I am viewing. Go or no-go is decided on page-structure stability, LinkedIn's terms, and effort compared with manual logging. It is built in Phase 1 only if it is feasible **and** compliant.
16. **Phase 2 scope.** **DECIDED, provisionally:** the Phase 2 scope above (Interview Preparation, AI Mock Interviews, Learning and progress) is accepted as provisional. In Phase 1 these appear only as "Coming Soon" sections. Nothing in Phase 2 is implemented until its requirements and technical design are approved separately.

## Decision log
**2026-12-15: conflicts C1–C9 from the spec review (`spec.md` §14).** All nine were accepted as approved requirements. Each is written into the section it changes:

| # | Decision | Where it is recorded here |
|---|---|---|
| C1 | AI privacy controls: approval of each request, preview, pseudonymisation, exclusion, nothing in the background | Constraints > AI provider and cost; Privacy and security |
| C2 | No public `doPost`/`doGet`; `scripts.run` with OAuth; feasibility test first | Privacy and security; Open questions 6 and 7 |
| C3 | The Sheet is the source of truth for the Needs Review flag | Phase 1 item 2; Open questions 2 and 12 |
| C4 | No Notes truncation; append-only automatic notes; new notes in SQLite | Constraints > Data integrity |
| C5 | Status migration allowed as the one authorised exception, with safeguards | Constraints > Data integrity; Open question 3 |
| C6 | Manual-change timestamps; automation never touches On Hold, Technical or HR Interview, never downgrades; no freeze toggle | Phase 1 item 3; Open question 5 |
| C7 | Neutral status badges and a small reserved palette | Constraints > Working standards |
| C8 | Temporary working standards until real policies are supplied; review before J3 | Constraints > Working standards |
| C9 | One duplicate rule; Gemini key in the keyring; Copy fallback; version-drift warning; Ghosted 45 days and configurable; extension feasibility first | Data integrity; Privacy and security; Phase 1 items 3, 9 and 10; Open question 14 |

**2026-12-28: C11, hosting on Render and Neon.** Decided, replacing the local-only rule of question 4 and `spec.md` D1 and D8:

| Point | Decision |
|---|---|
| Where | One Render free web service (Docker) and my own Neon Postgres database. Free tiers only. Local use still works. |
| Privacy | Data lives on the host's servers. I accepted this, with the safeguards in `spec.md` §12.2 (T10 to T17). |
| Sign-in | One password, no second factor, 7-day sessions, lock-out after repeated wrong passwords. |
| Secrets | Google token and Gemini key encrypted in the database; the key is in the host's environment. |
| Deploys | Manual, from the Render dashboard, after I merge a change. |
| Viewers (C12, 2026-12-29) | I can share my tracker with people by Google address (Settings, Sharing; the older `PREPPILOT_VIEWER_EMAILS` list was removed under C13). They see the Dashboard and Applications read-only (no contacts, messages, follow-ups or Settings). No registration, and they never get a password. |
| People (C13, 2026-12-31) | PrepPilot is multi-user. Each person signs in with Google and has their own applications, contacts, Google connection and Sheet, kept apart by the server on every query. It is invite-only while `PREPPILOT_INVITE_ONLY` is true; the admin adds people under Settings, People. A person can share their tracker read-only with another Google address (Settings, Sharing), which appears under "Shared with me" for that person. Anyone can download their data or delete their account. This replaces the viewer list of C12. |
| Known limits | The free service sleeps after about 15 minutes idle (the first load then takes up to a minute) and the 10-minute sync only runs while it is awake. Free-tier terms can change. |

**2026-12-15: design interpretations I1–I7 (`spec.md` §15.3).** I1, I2, I4 and I6 accepted. I3 accepted only for a manual move into Applied. I5 accepted with an explicit warning and confirmation. I7 changed: writes are blocked until the script version is verified. **R1** (the `scripts.run` OAuth scopes) is a blocking risk, unresolved until the feasibility test.

**2026-12-15: remaining open questions 4–6, 8–13, 15 and 16.** All decided, as written under each question above. Earlier decisions are unchanged: SQLite + SQLAlchemy, the hybrid source of truth, C2, C3, C5, C6, I1–I7, and **R1** as a blocking risk (it now also covers questions 6 and 9's Gmail part). Question 8 was then refined the same day: a title-less possible duplicate, from any source, flags the existing row instead of creating a new one; I decide whether to merge it or add it separately.

`spec.md` §14.2 lists the implementation risks these decisions create, and §15 lists the owner checks that still gate work.

**2026-12-16: C10, the Sheet becomes intake only (`spec.md` §14.4).** The R1 check on #36 showed that calling the script through `scripts.run` would give the app's token full Gmail, send-mail and trigger access. That was **not approved**. A narrower writer script could not share the daily run's lock or its manual-change records, so I chose to stop writing to the Sheet:
- My own database (SQLite) is the source of truth for every application field and the Needs Review flag. I maintain applications in the dashboard.
- The app never writes to the Sheet. Its Google access stays read-only.
- The Apps Script and the 7 AM Gmail run stay as they are. The app reads the Sheet as an **intake**: new rows become applications; a change from the script is applied when I haven't changed that field in the app, and otherwise becomes a suggestion I accept or dismiss; a status is never changed automatically if mine is a locked one; rows removed from the Sheet are kept.
- The database is backed up automatically every day to a local backups folder, which can later point to Google Drive.
- Superseded: C2, C3, the hybrid source of truth in question 2, question 7 and I1. Gmail context (question 6) and Gmail reply detection (question 9) are unavailable until I decide another way.

**2026-12-16: duplicate rule for the intake.** Each new Sheet row is checked against every application in the app, imported or added by hand. The same job link as exactly one application means it is the same job: the row is linked to it and nothing new is created. A less certain match (the same link as several applications, or the same company and job title within 3 days of each other) is created and flagged for review, naming the matches; nothing is merged automatically. No match: a new application.
