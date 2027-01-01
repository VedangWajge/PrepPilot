I got tired of tracking my job applications in my head, so I built a tool for it. Now I want a few friends to try it.

Job hunting as a fresher is messy. Emails from Indeed, LinkedIn and company portals pile up. I forgot which role I applied to, who replied, and when to follow up.

So I built PrepPilot. It reads the job emails in my Gmail, puts every application in one dashboard, tells me what needs a follow-up, and helps me prep for interviews.

What I learned building it:
- Keeping each person's data apart is harder than it looks. I made the server filter every database query by user, then wrote tests that try to break it.
- Free hosting has real limits. The site sleeps when idle, and I had to design around that.
- A clear error message is a feature. My first sync errors made no sense to anyone but me.

It's invite-only for now because it runs on a free tier and reads personal email. You sign in with Google, copy a template Sheet, and press one button in Apps Script. About five minutes.

If you're job hunting and want to try it, comment or message me and I'll add you. I'd really like feedback on what breaks.

Stack: FastAPI, React, Postgres, Google Apps Script.

Link: [your link]

#jobsearch #freshers #softwareengineering #buildinpublic
