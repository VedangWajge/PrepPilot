I promised to show the workflow on a real project. Here is what it looked like building PrepPilot, my job-application tracker.

The project: it reads job emails from Gmail, shows every application in one dashboard, and now supports many people, each with their own private data.

How the six steps played out:
- Intent first: before any multi-user code, I wrote down the decision. Invite-only, separate data per person, and a relative who can view read-only.
- Plan before code: I asked for the plan, and it proposed eight small PRs. I reordered them so data isolation came before accounts. That way an invited person could never see my data.
- Tests as the safety net: for isolation, I switched the protection off and checked the tests failed. A test that can't fail proves nothing.
- Human merge: I merged every PR myself.

What went wrong, because it did:
- I stacked the PRs, each one built on the last. I merged them in order, but each merged into the previous branch, so only the first two reached `main`. The live site was missing most of the work until I noticed and opened one PR to bring it all in.
- A Docker build failed because an ignore file excluded the one script the image needed. CI caught it, and I had never run the Docker build locally.
- The admin menu was missing because of a start-up rule I hadn't tested against someone who connected Google earlier.

What I took from it: the workflow didn't stop mistakes. It made them small, visible and cheap to fix.

Full write-up on Medium: [your link]
Try the app (invite-only): [your link]

#softwareengineering #ai #freshers #buildinpublic
