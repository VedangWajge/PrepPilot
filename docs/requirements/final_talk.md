Product Requirements Interview — Complete Discussion Transcript
Interview decisions consolidated
 For sharing with Claude


This document consolidates the decisions, requirements, workflows, technical considerations and future plans discussed so far. It is intended to be shared with Claude as the context for generating the project's INTENT.md.

Important: This is a requirements transcript, not the final INTENT.md. Confirmed decisions are distinguished from recommendations and unresolved details. Where later decisions changed earlier ones, the latest decision takes precedence.

1. Product vision and objectives
1.1 Product objective
Build a personal-first Job Search, Application Tracking and Interview Preparation System.

The application should help manage the complete job-search lifecycle:
- Discover and capture job opportunities.
- Track applications and their statuses.
- Manage recruiters, employees and referral contacts.
- Maintain communication history.
- Schedule and manage follow-ups.
- Generate personalized AI follow-up messages.
- Prepare for interviews.
- Conduct AI mock interviews.
- Track learning progress and interview readiness.
The system should initially serve one person but have an architecture that can support multiple users in the future.
1.2 Product philosophy
- Build a useful personal application first.
- Avoid unnecessary SaaS complexity in the initial release.
- Keep workflows simple and practical.
- Automate repetitive tasks wherever reliable.
- Always provide manual alternatives when automation fails.
- Keep the user in control of external communication.
- Build a foundation that supports future AI capabilities.

2. Existing system and technical starting point
2.1 Existing Google Apps Script
An existing Google Apps Script already automates parts of the job-tracking workflow.

It currently:
1. Reads job-related emails from Gmail.
2. Detects applications and application updates.
3. Updates a Google Sheet.
4. Identifies stale applications.
5. Creates a daily task list in a Today tab.
6. Sends daily email summaries.
7. Sends WhatsApp notifications through CallMeBot.
The existing automation runs daily at approximately 7 AM IST.

It supports email detection involving LinkedIn and Wellfound, as well as generic assessment, interview, rejection and offer updates. Indeed support is part of the intended job-capture scope and should be validated against the existing implementation.

The Google Sheet contains application details such as:
- Company
- Role
- Location
- Work mode
- Source
- Job link
- Applied date
- Status
- Resume
- Contact
- Last communication
- Next follow-up
- Salary
- Notes
The existing script also maintains formula-driven columns. These must be protected during integration.
2.2 Existing project repository
The repository currently contains a project plan and milestone definitions, but implementation has not started.

The original milestone plan includes:
- M0: Email parsing using Apps Script.
- M1: Chrome extension and Apps Script endpoint.
- M2: FastAPI and React application shell.
- M3: Live mock interview functionality.
- M4: Applications dashboard.
- M5: Deployment and polish.
These milestones should be reviewed and reorganized around the newly confirmed Phase 1 and Phase 2 priorities.
2.3 Technology direction
The previously discussed architecture includes:
- Frontend: React.
- Backend: Python FastAPI.
- Existing automation: Google Apps Script.
- Existing data: Google Sheets.
- Email source: Gmail.
- Future AI integration for follow-ups, JD processing, interview preparation and mock interviews.
The exact database choice, authentication strategy, deployment architecture and AI provider remain open for technical evaluation.
2.4 Migration strategy
Confirmed
Use a gradual migration approach.

Initial phase:
- Continue using the existing Google Apps Script.
- Keep its daily 7 AM automation operational.
- Integrate the new application with the existing Google Sheet.
- Preserve existing email and WhatsApp reminders.
- The automation must work independently of whether the React application is open.
Later phase:
- Gradually migrate Gmail parsing and automation responsibilities into FastAPI.
- Migrate follow-up scheduling and related backend workflows.
- Retire Apps Script functionality only after equivalent backend features are stable and tested.
Important technical considerations:
- Prevent duplicate applications.
- Avoid competing writers updating the same records.
- Preserve existing data.
- Protect formula columns.
- Make synchronization idempotent.
- Secure credentials and tokens.

3. Application tracking
3.1 Automatic application detection
Confirmed
The system should automatically detect job application emails.

The agreed workflow:
1. Automation checks incoming job-related emails.
2. It extracts available application details.
3. If essential details are confidently identified, it automatically creates an application record.
4. If information is missing, ambiguous or uncertain, it still creates the record but marks it as Needs Review.
5. The user can open the record, review the information and complete missing fields.
6. Once verified, the review flag can be cleared.
Important distinction:

Needs Review is a data-quality indicator, not an application status.

For example:
- Application status: Applied
- Review status: Needs Review
These must remain independent.
3.2 Manual application entry
Confirmed
Manual entry is essential and must be available from the initial release.

The system must not depend entirely on email detection.

Only two fields are mandatory:
- Company name.
- Job title.
All other fields are optional and can be completed later.

Manually created applications and automatically detected applications must appear in the same dashboard.

Duplicate detection should prevent the same application from appearing twice.
3.3 Application fields
The following fields were explicitly confirmed:
Field	Requirement
Company	Required
Job title	Required
Full job description	Optional
Location	Optional
Work mode	Optional
Application source	Optional
Job URL	Optional
Applied date	Optional
Application status	Supported
Resume used	Optional
Salary/CTC	Optional
Recruiter contact	Optional
Referral contacts	Optional
Last communication	Tracked
Next follow-up	Tracked
Notes	Optional

An application must support multiple associated contacts.

The system should also support multiple resumes and record which resume was submitted for each application.
3.4 AI job description extraction
Later enhancement
AI-based JD extraction is not required for the initial release.

Future functionality may include:
- Extracting information from pasted job descriptions.
- Extracting information from job URLs where accessible.
- Identifying company and role.
- Extracting location and work mode.
- Identifying experience requirements.
- Extracting technical skills and responsibilities.
- Extracting qualifications and keywords.
- Identifying salary information when available.
Manual entry must remain available regardless of whether AI extraction works.

URL-based extraction may fail because some job websites restrict access. Pasted job descriptions should remain a fallback.

4. Application status system
Confirmed: Improved predefined statuses
The initial version will use a predefined set of improved statuses.
1. Wishlist
2. Applied
3. Referral Requested
4. Assessment
5. Shortlisted
6. Interview Scheduled
7. Technical Interview
8. HR Interview
9. On Hold
10. Offer
11. Accepted
12. Rejected
13. Withdrawn
14. Ghosted
Customizable statuses are not required in Phase 1.

They may be introduced in a future enhancement.

The implementation should also define how existing Google Sheet statuses map to the new status names during migration.

5. Main dashboard
All seven confirmed for Phase 1
The dashboard should be the central command centre of the application.

It must prioritize all of the following:
1. Total applications.
2. Applications grouped by status.
3. Follow-ups due today.
4. Upcoming interviews and assessments.
5. Applications marked Needs Review.
6. Recent activity.
7. Quick Add Application.
The dashboard should provide an overview of the user's job-search progress without requiring navigation through multiple screens.
5.1 Dashboard views
The agreed design:
- Table view is the default for first-time users.
- Kanban view is also available.
- Both views use the same underlying application data.
- Switching between views must not create separate datasets.
- The application remembers the user's last-selected view.
5.2 Suggested table columns
- Company
- Job title
- Status
- Applied date
- Location
- Work mode
- Next follow-up
- Review flag
- Quick actions
5.3 Kanban view
Applications should be grouped by application status.

Users should be able to view their application pipeline visually.

Exact drag-and-drop and transition rules remain to be finalized during design.

6. Application details and navigation
Option C confirmed
The selected approach is a side panel combined with a full application details page.
6.1 Side panel
When the user clicks an application, a side panel should open without navigating away from the dashboard.

It should display essential information:
- Company and job title.
- Current application status.
- Applied date.
- Next follow-up.
- Location and work mode.
- Associated recruiter and referral contacts.
Quick actions should include:
- Edit application.
- Change status.
- Generate follow-up.
6.2 Full application page
The side panel should provide an option to open a full details page.

The detailed page should contain:
- Complete application details.
- Full job description.
- Resume used.
- Associated contacts.
- Referral history.
- Email communication records.
- LinkedIn communication records.
- Manual communication records.
- Complete chronological activity timeline.
- Notes.
- Interview preparation section.
Interview preparation functionality itself belongs to Phase 2.

7. Follow-up management
Core Phase 1 feature
AI-powered follow-up management is an important core feature.

The system should identify when a follow-up is due and help generate personalized messages.
7.1 Follow-up scheduling
Confirmed
- Follow-up scheduling must be configurable.
- Default follow-up interval: 7 days.
- Users can change the follow-up date or interval.
- Scheduling should be configurable per application and per contact.
- Users can manually reschedule after sending a follow-up.
- Follow-up history must be maintained.
- Unnecessary reminders should be avoided when a recruiter responds.
AI-powered intelligent scheduling based on recruiter commitments, conversation history and application stage is a future enhancement.

It is important but must not be implemented in the initial version.
7.2 Follow-up workflow
The agreed workflow:
1. Follow-up becomes due.
2. It appears on the dashboard.
3. User selects the communication channel.
4. AI generates a personalized message.
5. User reviews and edits the message.
6. User sends it manually.
7. User records the interaction.
8. User schedules the next follow-up if necessary.
No automatic message sending is permitted.
7.3 Supported follow-up channels
The user must choose exactly one channel before generating a message.

Supported channels:
- Email.
- LinkedIn.
- WhatsApp.
The system must generate only the selected channel's message, not all three simultaneously.
Email
Confirmed workflow
- Generate recipient.
- Generate subject.
- Generate body.
- Open Gmail Compose with the fields prefilled.
- User reviews or edits the email.
- User manually clicks Send.
A Copy option must also be available as a fallback.
LinkedIn
- Generate a LinkedIn-appropriate message.
- Provide a Copy button.
- Provide an option to open the relevant LinkedIn profile or conversation.
- User manually sends the message.
- User can record the interaction afterward.
WhatsApp
- Generate a WhatsApp-appropriate message.
- Provide a Copy button.
- Provide an option to open WhatsApp with the relevant contact.
- User manually sends the message.
- User can record the interaction afterward.
The system must not automatically send LinkedIn or WhatsApp messages.

8. AI follow-up context and communication history
Six sources confirmed
AI should not generate generic follow-ups using only the application title.

It should consider the complete available context.

The six agreed sources are:
1. Previous Gmail conversations.
2. Manually recorded LinkedIn conversations.
3. LinkedIn conversations captured through the Chrome extension, if implemented.
4. Application details and job description.
5. Previous follow-ups, referral requests and recruiter responses.
6. Manual communication updates entered by the user.
The goal is to help AI understand:
- Who the user is communicating with.
- What was discussed previously.
- What the recruiter promised.
- Whether a referral was requested.
- Whether the recruiter responded.
- What the next appropriate communication should be.
AI must not invent conversation details or claim that something was discussed when it was not.

The most recent verified communication should carry appropriate weight when generating follow-ups.
8.1 Manual communication updates
Confirmed Phase 1 requirement
The user must have an option to manually enter or paste communication information.

Examples:
- WhatsApp conversations.
- Phone calls.
- In-person discussions.
- LinkedIn conversations.
- Other relevant communication.
Example input:

"On 13 December, I spoke with the recruiter. They said the technical interview would probably happen next week and asked me to wait for confirmation."

This feature must work without requiring WhatsApp chat exports or automatic WhatsApp integration.

There is no requirement to import WhatsApp chat exports or automatically access WhatsApp conversations.
8.2 Manual communication workflow
The selected approach is both original-text preservation and optional AI structuring.
1. User enters or pastes original communication notes.
2. System saves the original content.
3. AI can optionally structure the notes into a clearer summary.
4. User reviews and approves the AI-generated summary.
5. The approved summary is stored alongside the original entry.
6. The communication becomes part of the permanent chronological timeline.
7. AI can use this information for future follow-ups.
Important data rules:
- Never discard the original text.
- Keep original user input distinguishable from AI-generated summaries.
- Do not treat unapproved AI summaries as confirmed facts.
- Preserve the date and communication channel.
- Preserve the associated contact and application.
- Avoid duplicate activity entries when the same communication is visible from both application and contact profiles.
8.3 Where manual logging should be available
The user explicitly requested access from both locations:
- Individual application details page.
- Individual contact profile.


9. Contacts and referral management
Centralized directory confirmed
The system should maintain a central contacts directory with unique contact profiles.

A contact may be associated with multiple job applications.

For example, the same recruiter might be associated with three different job opportunities.

Instead of creating three separate recruiter records, the application should maintain one contact profile linked to all three applications.
9.1 Contact information
Each contact profile should support:
- Name.
- Email address.
- LinkedIn profile URL.
- Company.
- Designation.
- Contact type.
- Notes.
Contact types may include:
- Recruiter.
- HR.
- Employee.
- Hiring manager.
- Referral connection.
9.2 Application-specific relationship tracking
Although a contact is stored centrally, each application must maintain its own relationship information.

For example:
Information	Scope
Name and email	Contact profile
LinkedIn URL	Contact profile
Company and designation	Contact profile
Referral status	Application-contact relationship
Connection status	Application-contact relationship
Last communication	Application/contact activity
Next follow-up	Application-contact relationship
Communication history	Linked to the relevant contact and application

This avoids duplicate contact records while preserving application-specific history.
9.3 Networking dashboard
Future enhancement
A dedicated Networking Dashboard is desirable but is not a Phase 1 priority.

Potential functionality:
- Central contacts overview.
- Pending connection requests.
- Referral tracking across applications.
- Networking reminders.
- Contact activity.
- Response tracking.
- Follow-up management.
The underlying centralized contact model should support this future feature.

10. Chrome Extension
Phase 1 feasibility investigation; implementation conditional
The Chrome Extension should be investigated as part of the technical plan.

The user wants to understand how to build it and will attempt implementation if feasible.

It should not be a dependency for the core application.
10.1 Potential functionality
The extension may help capture:
- LinkedIn contact details.
- LinkedIn conversation information.
- Relevant networking activity.
Captured information should eventually be associated with the appropriate contact and job application.
10.2 Implementation decision
The latest decision supersedes the earlier proposal to place the extension entirely in Phase 2.
- Investigate feasibility during Phase 1.
- Evaluate technical complexity and implementation effort.
- Evaluate LinkedIn restrictions and reliability.
- If feasible within Phase 1, implement it in Phase 1.
- Otherwise, move implementation to Phase 2.
Manual contact entry and manual communication logging must work regardless of extension availability.

The application must never depend on the extension to function.

11. Interview Preparation
Phase 2 — Coming Soon in Phase 1
Interview Preparation is explicitly deferred to Phase 2.

In Phase 1, the application should show a visible Interview Preparation section with a Coming Soon label.

The initial release should not attempt to implement the actual preparation functionality.
11.1 Planned Phase 2 features
The proposed scope includes:
1. Company research and overview.
2. JD-based technical topics.
3. Technical interview questions and answers.
4. HR interview questions.
5. Role-specific coding questions.
6. Resume-based interview questions.
7. Personalized preparation roadmap.
The goal is to provide preparation tailored to the specific company, job description and resume.

These seven capabilities were proposed, but the user had not yet explicitly confirmed the complete list before requesting this transcript. Treat them as proposed Phase 2 scope rather than individually finalized specifications.

12. AI Mock Interviews
Phase 2 — Coming Soon in Phase 1
AI Mock Interviews are deferred to Phase 2.

The initial application should display the section as Coming Soon.

The planned capabilities discussed include:
- Live AI mock interviews.
- Voice-based interview mode.
- Text-based interview mode.
- Questions tailored to the job description.
- Live interview transcripts.
- Answer evaluation.
- Feedback on answers.
- Weak-area identification.
- Interview take-over mode.
The system should eventually use mock interview performance to help improve preparation recommendations.

The exact technical design and interaction workflow remain open.

13. Learning and Progress Tracking
Phase 2 — Coming Soon in Phase 1
Learning is also explicitly deferred to Phase 2.

The user confirmed that the Learning section should not be implemented in the initial release.

It should appear as a visible Coming Soon section.
13.1 Planned capabilities
- Technical skills and topic tracking.
- Identification of weak areas.
- Learning progress.
- Revision list.
- Interview readiness.
- Learning priorities based on interview performance.
The objective is to connect learning progress with actual interview preparation needs rather than provide a generic learning tracker.

14. Phase-wise scope
The following is the consolidated scope based on the decisions so far.
Phase 1 — Core Job Tracking and Follow-up System
Primary implementation priority
Feature	Phase 1 requirement
Existing Apps Script integration	Yes
Automatic email-based application detection	Yes
Manual application creation	Yes
Needs Review flag	Yes
Improved application statuses	Yes
Unified application dashboard	Yes
Table and Kanban views	Yes
Remember last-selected dashboard view	Yes
Application side panel	Yes
Full application details page	Yes
Central contacts data model	Yes
Application-specific referral tracking	Yes
Manual communication logging	Yes
AI-structured communication summaries	Yes
Configurable follow-up scheduling	Yes
AI-generated follow-up messages	Yes
Email follow-up with Gmail Compose	Yes
LinkedIn follow-up message generation	Yes
WhatsApp follow-up message generation	Yes
Human review before sending	Yes
Chrome Extension feasibility investigation	Yes
Chrome Extension implementation	Conditional on feasibility
Interview Preparation	Coming Soon
AI Mock Interviews	Coming Soon
Learning	Coming Soon

Phase 2 — AI Interview Preparation and Advanced Capabilities
Planned:
- Interview Preparation.
- AI Mock Interviews.
- Learning and Progress Tracking.
- Chrome Extension implementation if not feasible in Phase 1.
- AI-based JD extraction.
- Potential improvements to contact and networking workflows.
Future enhancements
Planned but not part of the initial release:
- AI-powered intelligent follow-up scheduling.
- Customizable application statuses.
- Dedicated Networking Dashboard.
- Advanced contact and referral management.
- Gradual migration of Apps Script responsibilities to FastAPI.
- Multi-user support as the product evolves.

15. Important technical and product constraints
These requirements should be preserved when Claude generates the technical intent.
Data integrity
- Automatically detected and manually created applications must share one data model.
- Duplicate detection is essential.
- Manual corrections must not be overwritten by automation without appropriate safeguards.
- Google Sheet formula columns must be protected.
- Existing application records must be preserved during migration.
AI reliability
- AI must not invent communication history.
- Original manual notes must remain available.
- AI-generated summaries must be identifiable as AI-generated.
- User approval is required before AI summaries become verified communication context.
- Follow-up messages must be grounded in actual available information.
User control
- No automatic sending of follow-up messages.
- Email must require the user to click Send in Gmail.
- LinkedIn and WhatsApp messages must be manually sent.
- User must be able to edit generated messages.
- Manual workflows must remain available when automation fails.
Integration reliability
- Apps Script should continue functioning independently.
- Gmail integration should not assume that every relevant email can be parsed successfully.
- Chrome Extension must not be a prerequisite.
- The application should handle missing or incomplete data gracefully.
Future scalability
- Keep the initial system personal-first.
- Avoid overengineering for multi-user SaaS functionality.
- Use a data model that can support multiple users in the future.
- Separate contacts from applications.
- Maintain application-contact relationships independently.
- Keep the backend architecture suitable for gradual migration.

16. Decisions and unresolved questions register
This section is particularly important for Claude. It distinguishes decisions that have been made from things that still need discussion.
Confirmed decisions
Area	Decision
Target audience	Personal-first, scalable later
Initial architecture	Existing Apps Script + new application
Migration	Gradual migration to FastAPI
Application detection	Automatic save + Needs Review flag
Manual entry	Available from Phase 1
Mandatory fields	Company and job title
Status system	Improved predefined statuses
Dashboard	All seven proposed dashboard elements
Dashboard views	Table and Kanban
Default view	Table
View preference	Remember last-selected view
Application navigation	Side panel + full details page
Follow-up management	Phase 1
Follow-up default	7 days, configurable
AI scheduling	Future enhancement
Email follow-up	Gmail Compose + Copy fallback
LinkedIn follow-up	Copy + open profile/conversation
WhatsApp follow-up	Copy + open contact
Automatic sending	Not permitted
AI context	Six information sources
Manual communication	Original text + optional AI summary
Communication logging	Application page and contact profile
Contact storage	Centralized unique contacts directory
Networking Dashboard	Future enhancement
Chrome Extension	Phase 1 feasibility investigation; implementation conditional
JD extraction	Later enhancement
Interview Preparation	Phase 2
AI Mock Interviews	Phase 2
Learning	Phase 2

Proposed or not fully finalized
1. The exact seven features proposed for Interview Preparation need final confirmation.
2. The exact AI Mock Interview interaction and technical design need specification.
3. The precise data model and database choice need technical evaluation.
4. Authentication and deployment architecture need to be decided.
5. Exact Kanban interactions and permitted status transitions need to be designed.
6. The Gmail thread-retrieval strategy needs technical validation.
7. Chrome Extension feasibility needs investigation.
8. The exact migration and synchronization mechanism between Google Sheets and FastAPI needs design.
9. The exact mechanism for recognizing recruiter responses and suppressing follow-up reminders needs specification.
Separate topic mentioned
A shared investment dashboard was briefly mentioned during the discussion. It was unclear whether this referred to a separate project or a possible addition to the job-search application. No requirement or implementation decision was established for it. It should not be included in this product's scope without clarification.

17. Instructions for Claude
When this transcript is shared with Claude, the following should guide the next step:
1. Treat this transcript as the consolidated requirements source.
2. Preserve all confirmed decisions.
3. Do not silently turn proposed features into confirmed requirements.
4. Separate Phase 1, Phase 2 and future enhancements.
5. Review the existing repository and project plan before proposing changes.
6. Review the existing Google Apps Script before designing the integration.
7. Identify architectural risks, especially data synchronization and duplicate prevention.
8. Recommend a practical architecture suitable for a personal-first product.
9. Do not implement features prematurely.
10. Generate a detailed INTENT.md that a coding agent can use as the source of truth for implementation.

End of consolidated transcript.

This transcript covers the discussion and decisions available in the conversation so far. It does not claim that every product detail has been finalized.