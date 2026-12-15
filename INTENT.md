# Intent: personal job-search tracker with grounded AI follow-ups
Author: Vedang Wajge. Status: draft, updated 2026-12-15 (Open questions 1, 2, 3 and 7 decided).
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

**3. Statuses (Confirmed)**
Fixed list for Phase 1 (statuses are not customisable):
Wishlist, Applied, Referral Requested, Assessment, Shortlisted, Interview Scheduled, Technical Interview, HR Interview, On Hold, Offer, Accepted, Rejected, Withdrawn, Ghosted.

Mapping from the statuses the Apps Script writes today (Recommendation; Open question 3):

| Sheet today | New status |
|---|---|
| Wishlist | Wishlist |
| Applied | Applied |
| Referral Asked | Referral Requested |
| Online Assessment | Assessment |
| Interview | Interview Scheduled, which I refine by hand to Technical or HR |
| Offer / Accepted / Rejected / Withdrawn / Ghosted | unchanged |

Shortlisted, Technical Interview, HR Interview and On Hold have no equivalent in the Sheet today.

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
- Profile fields: name, email, LinkedIn URL, company, designation, contact type (Recruiter, HR, Employee, Hiring manager, Referral connection) and notes. A phone number is also needed for WhatsApp; see Open question 10.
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
- No reminder fires when the recruiter has already replied (mechanism: Open question 9).
- AI-based scheduling, for example from what the recruiter promised, is a **future** enhancement, not Phase 1.

**9. AI follow-up messages (Confirmed)**
- Flow: a follow-up becomes due and appears on the dashboard. I pick **one** channel, AI drafts a message for that channel only, I edit it, send it **myself**, log it, and set the next date.
- **Email:** AI drafts the recipient, subject and body. The app opens Gmail Compose with them filled in, and I click Send. A Copy option is always available as a fallback.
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
- **Interview Preparation** (Proposed: the list of 7 features is not yet confirmed):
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
| G | Job link | P | Notes (script appends `[auto date]` notes, capped at 300 chars) |
| H | Applied date | Q | formula (flag), never written |
| I | Status | | |

  The script reads only columns A–Q, so new columns from R onwards will not break it.
- **Gmail**: the source of application emails and of the thread history used to ground follow-ups.
- **This repository (PrepPilot)**: the new FastAPI backend and React frontend live here, under `job-tracker/`, next to `interview-prep/` and `.claude/agents/`, which Phase 2 reuses. The milestones M0–M5 in `docs/PLAN-prep-app-and-job-tracker.md` and on GitHub must be **regrouped around Phase 1 and Phase 2** before work starts.

## Constraints
**Tech direction (Confirmed):** React frontend, Python FastAPI backend, the existing Apps Script and Google Sheet, Gmail.

**Migration (Confirmed: gradual)**
- Phase 1 keeps the Apps Script, its 7 AM run, and its email summary.
- Each Apps Script job is retired only after its FastAPI replacement is stable and tested.

**Data integrity**
- One data model for applications whether they come from email detection or manual entry. Duplicate detection is required.
- Automation must never overwrite a correction I made by hand without a safeguard. **Today the script breaks this rule for the new statuses**: they have no rank, so `setStatus` treats any email as an "upgrade" and would overwrite statuses such as On Hold or Technical Interview. The script must be updated before the new statuses are used.
- Never write to formula columns **A, N or Q**. Never delete or rewrite existing rows during migration.
- Sync is **idempotent**: running it twice changes nothing.
- There must be **one writer per field at a time**. The app and the Apps Script must not both edit the same cells blindly (see Open question 7).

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

**Privacy and security**
- Keep the repository private, and never commit secrets or tokens.
- Personal data, such as phone numbers, is not committed in plain text.
- Credentials and OAuth tokens live in environment variables or local secret storage.
- No new data about contacts goes anywhere except my own storage.

**Scale**
- Personal-first: no multi-user SaaS features such as billing, teams or admin.
- The data model must still allow them later: contacts are separate from applications, and the links between them are stored on their own.

## Open questions
Each question has the author's recommended answer. Open ones need a decision before the coding agent starts the related work.

**Decided on 2026-12-15:** questions 1, 2, 3 and 7. They are now requirements. The rest are still open.

1. **AI provider for Phase 1.** **DECIDED:** a hybrid, provider-independent design. Gemini free tier is the default, and the Claude Pro manual hand-off is the fallback. The full rules are under Constraints > AI provider and cost.
2. **Database and source of truth.** **DECIDED:** all three recommendations accepted.
   - **SQLite with the SQLAlchemy ORM** for Phase 1, so it can move to Postgres later.
   - **Hybrid source of truth:** the Sheet owns the existing application fields (columns B–P). SQLite owns the new entities: contacts, application–contact links, communications, follow-up history, resumes and review flags.
   - A **stable UUID-based App ID** in new column R of the Sheet, because row numbers and the formula column A are not stable.
3. **Status mapping and the Apps Script status logic.** **DECIDED:** accepted.
   - The mapping table above is final.
   - Update `RANK`, `ACTIVE` and `LOCKED` in `Code.js` to the 14 statuses. On Hold, Technical Interview and HR Interview are never moved by automation; Interview emails set Interview Scheduled.
   - Rename the existing Sheet values in a single, backed-up migration pass.
4. **Authentication and deployment.**
   *Recommendation:*
   - **Run locally** for Phase 1, with FastAPI and React on my laptop. This means no hosting cost and no public endpoint, and it fits the manual-fallback AI design.
   - Google OAuth is used only for Sheets and Gmail access.
   - Hosting (Render) and single-user Google sign-in can come once Phase 1 is stable.
5. **Kanban moves and allowed status changes.**
   *Recommendation:*
   - Manual moves between any statuses are allowed. Moves to Rejected, Withdrawn or Accepted ask for confirmation.
   - Drag and drop writes a timeline entry.
   - Automation still only moves statuses forward.
6. **How to fetch Gmail threads for grounding.**
   *Recommendation:*
   - In Phase 1, add an Apps Script `doGet` endpoint, protected by a shared secret, that returns recent thread text for a given company or contact email. It reuses the script's existing Gmail access.
   - Phase 2 can move this to the Gmail API in FastAPI.
7. **How the app and the Apps Script avoid writing over each other.** **DECIDED:** accepted.
   - The app writes to the Sheet **only through an Apps Script `doPost` endpoint that takes the same `LockService` lock** as `dailyRun`, so the two never write at the same moment.
   - Every write carries the App ID and the value I last read. The endpoint rejects the write if the cell has changed since.
8. **One duplicate rule for all sources.** The script uses company + source + date ± 3 days; the old plan used company + title + date ± 1 day + URL.
   *Recommendation:*
   - The same job URL means the same application.
   - Otherwise, a duplicate is the same normalised company, the same normalised title (when both records have one) and an applied date within 3 days.
   - A near-match is flagged **Needs Review** rather than silently dropped.
9. **How to tell the recruiter has replied and stop the reminder.**
   *Recommendation:* any inbound email from the linked contact, or any communication I log for the pair, dated after the last outbound follow-up, pauses that follow-up and shows "Reply received: review" on the dashboard.
10. **Phone number for WhatsApp.** The confirmed contact fields have no phone, but "open WhatsApp with the contact" needs one.
    *Recommendation:* add an optional phone field (with country code) to the contact profile, and build the chat link as `https://wa.me/<number>?text=<message>`.
11. **Indeed detection.** The script has no Indeed parser, and it ignores `match.indeed` emails, which are job alerts.
    *Recommendation:* first check which Indeed confirmation emails actually arrive by searching Gmail. Then add an Indeed parser to `Code.js` that follows the LinkedIn pattern and sets `Needs Review` when a field is missing.
12. **Needs Review in the Sheet.** Column Q is a formula `flag`, so it cannot be used.
    *Recommendation:* add a column after R named `Review` that both the script and the app write. The script sets it when it creates a row with missing fields. Unmatched status emails stay in the Today tab's Review list, because guessing a row would risk a false update.
13. **Storing resumes.**
    *Recommendation:* in Phase 1, store each resume as a label plus an optional file or link (for example `Backend-v3`). Each application records which label was sent. Files are not uploaded to any server in Phase 1.
14. **Ghosted after 45 days.** The script marks Applied rows Ghosted after 45 days with no reply, which the interview did not discuss.
    *Recommendation:* keep this behaviour and make the number of days configurable.
15. **Chrome extension feasibility.**
    *Recommendation:*
    - A one-to-two-day spike, using Manifest V3 and reading only the page I am viewing.
    - Go or no-go decided on three things: whether the page structure is stable enough to read reliably, whether it stays within LinkedIn's terms, and the effort compared with manual logging.
16. **Phase 2 scope still to confirm.** This covers the seven Interview Preparation features and the AI Mock Interview interaction and technical design. Nothing is built until these are confirmed.
