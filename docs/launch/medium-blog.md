# I built a job application tracker because my inbox was winning

*A fresher's notes on making a side project that other people can actually use.*

## The problem

I'm a new grad looking for my first software job. A few weeks in, I had applications on Indeed, LinkedIn and a dozen company sites. The proof of each was a confirmation email somewhere in Gmail. I couldn't answer simple questions. Did I hear back from that company? When did I apply? Who should I follow up with?

A spreadsheet helped, but I kept forgetting to update it. So I made the spreadsheet fill itself.

## What PrepPilot does

- A Google Apps Script reads my job emails every morning and writes each application into a Sheet.
- A web app reads that Sheet and shows a dashboard: where each application stands and what needs a follow-up.
- A topic bank helps me practise interview questions.

The first version ran only on my laptop. That was fine until friends asked to use it.

## Going from "mine" to "ours"

Making it multi-user was the real lesson. Three things stood out.

**1. Data isolation is the whole game.** The scary bug is one person seeing another person's applications. Remembering a `WHERE user = ...` on every query isn't safe, because one forgotten filter leaks everything. So I made the database layer add that filter automatically and refuse writes that belong to someone else. Then I tested it by switching the protection off and checking that the tests failed. A test that can't fail proves nothing.

**2. Invite-only is a feature, not a limitation.** The app reads personal email through each person's own script. I don't want strangers on a free server. A single setting turns invite-only on or off, and it starts on.

**3. Setup is part of the product.** My first onboarding was a list of steps only I understood. I rewrote it as a short checklist inside the app, added a "Make a copy" button for a template Sheet, and turned raw Google errors into plain next steps like "Run `setup` in Apps Script". Most of the work was making it clear, not making it work.

## What I'd do differently

- Write the isolation tests before the features.
- Test the sign-up flow with someone who hasn't seen the project. I haven't done that enough yet, and I expect it to find problems.
- Be upfront about limits. It's on a free tier, so it sleeps when idle, and dates use India time for everyone for now.

## Try it

It's invite-only. If you're job hunting and want to try it, ask me and I'll add your Google address: [your link]

Built with FastAPI, React, Postgres and Google Apps Script. Feedback on what breaks is the most useful thing you can send me.
