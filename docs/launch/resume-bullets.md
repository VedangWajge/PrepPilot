# Resume: PrepPilot

**PrepPilot: job application tracker and interview prep** | FastAPI, React, TypeScript, PostgreSQL, Google Apps Script | [your link]

Pick 3 to 4 bullets. Keep only claims that are true when you send the resume.

- Built a multi-user web app that reads job emails through Google Apps Script and shows every application, follow-up and interview in one dashboard.
- Isolated each person's data by adding an owner filter at the database layer and rejecting cross-owner writes. Tested it by disabling the guard and confirming 12+ tests fail.
- Added Google sign-in, an invite-only switch, an admin People list, read-only sharing by Google address, data export and account deletion.
- Deployed with Docker on Render and Neon Postgres, with encrypted per-user secrets and Alembic migrations.
- Wrote 700+ backend tests, 380+ frontend tests and Playwright end-to-end tests, run in GitHub Actions.
- Shipped the work as small reviewed pull requests, each with tests and a written plan.

One-liner: *Built and deployed an invite-only, multi-user job-application tracker (FastAPI, React, Postgres) with per-user data isolation and Google sign-in.*
