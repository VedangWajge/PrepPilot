# How I built a multi-user app with an AI assistant, and the three things that broke

*A fresher's case study of an intent-first, human-reviewed workflow.*

In the last post I described the workflow. Here is what it looked like on a real project.

## The project

PrepPilot tracks job applications. A Google Apps Script reads my job emails into a Sheet, a FastAPI and React app shows them as a dashboard, and it deploys on Render with a Postgres database on Neon. It started as a tool for me alone. I wanted friends and family to use it too, each with their own private data, and one uncle to view our applications and guide us.

## Step 1: intent

Before writing code I wrote the decision into the project's decision log:

- Many people, each with their own applications.
- Invite-only, with a setting in the environment that turns it on or off. It starts on.
- A shared free database, with every row tied to a person.
- Sharing: one person can let another view their tracker read-only.

I also wrote the risks: one person seeing another's data, and a stranger joining.

## Step 2: plan

I asked for a plan and got eight small pull requests. I made one change to the order: data isolation first, accounts second. An invited person should never be able to reach my data, so the protection had to exist before the invites did.

## Step 3 and 4: branches and tests

Each PR was one branch and one idea: isolation, accounts, sharing, account settings, onboarding, script help, docs, cleanup.

The isolation design is what I'm proudest of. Remembering a `WHERE owner = ...` on every query would leak the first time I forgot one. So the database layer adds the filter automatically and refuses writes for another owner. To test it I turned the protection off and watched twelve tests fail, then turned it back on. That told me the tests could actually catch a leak.

By the end there were over 700 backend tests, about 380 frontend tests and browser tests for the main flows, all running in CI.

## Step 5: honest PRs

Each PR listed what I tested and what I didn't. For this project, the honest list was short and important: I had never run real Google sign-in, the Docker build, or Postgres locally.

## Where it went wrong

**1. The stacked PRs.** Each PR was based on the one before, so that I could keep moving without waiting for reviews. When I merged them in order, each one merged into the previous branch instead of `main`. Only the first two reached `main`. The live site ran for a while without accounts, sharing or the Google sign-in button, and I spent time wondering why a menu was missing. The fix was one PR from the top branch into `main`. Lesson: stacked PRs need a plan for the final merge, and I should have checked the live site after the first merge.

**2. The Docker build.** A new line in the Dockerfile copied a script that an ignore file excluded. CI's Docker job failed and pointed at it. I had only ever tested the code, not the image.

**3. The admin menu.** I had tested what happens to a fresh database, but not to one where the owner had already connected Google. Real data behaves differently from test data, and I only saw it in the real deployment.

## What I'd tell another fresher

- Write the intent document before you prompt. It's the cheapest thing you can do.
- Make the AI show you the plan. Reordering two steps saved me from a security problem.
- Ask for tests that can fail. Check that they do.
- Merge small, and check the live site after the first merge, not the last.
- Read every diff. The review step is where you learn.

If you'd like to try the app, it's invite-only: [your link]. If you want to talk about the workflow, leave a comment.
