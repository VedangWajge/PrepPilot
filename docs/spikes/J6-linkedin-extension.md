# J6 spike: a Chrome extension for LinkedIn (#26, FR-31)

| | |
|---|---|
| **Decision** | **No-go.** Do not build the extension (#25 is not needed). |
| **Written** | 2026-12-28 |
| **Kind** | Desk research only. No extension was built, and no LinkedIn account, login or page was used. |
| **Asked** | Technical effort, LinkedIn's terms and restrictions, and page-structure reliability (FR-31, decision C9). |

## The short answer

The terms question settles it. FR-31 says nothing that breaks LinkedIn's restrictions is built, and the extension FR-31 describes (a button that copies profile or message text from a LinkedIn page) is the kind of tool LinkedIn's rules name and prohibit, even when the owner clicks the button. The app already covers the same need without it: log a LinkedIn message by hand, and write follow-ups with the AI flow. Nothing in the core app depends on the extension.

## 1. LinkedIn's terms

Read from LinkedIn's own pages on 2026-12-28.

- **User Agreement, effective 3 November 2025, section 8.2 ("Don'ts").** [linkedin.com/legal/user-agreement](https://www.linkedin.com/legal/user-agreement). Items that apply:
  - Item 2: do not "develop, support or use software, devices, scripts, robots or any other means or processes" to "scrape or copy the Services, including profiles and other data". It names "crawlers, browser plugins and add-ons" as examples.
  - Item 4: do not copy or use information from the Services without the content owner's consent, including through third parties.
  - Item 13: do not use bots or other unauthorized automated methods to access the Services, add or download contacts, or send or redirect messages.
  - Item 15: do not overlay or modify the Services or their appearance.
- **Help page "Prohibited software and extensions".** [linkedin.com/help/linkedin/answer/a1341387](https://www.linkedin.com/help/linkedin/answer/a1341387). LinkedIn does not permit unauthorized third-party software, including crawlers, bots, browser plug-ins or extensions, or AI agents, that copy data, change the site's appearance or automate activity. It lists "automatically copying information from LinkedIn" and "performing actions on LinkedIn automatically or via your interaction with the tool" among the features of such tools. Unauthorized tools "may result in a degraded user experience, restricted functionality, or account restriction".
- **Help page "Automated activity on LinkedIn".** [linkedin.com/help/linkedin/answer/90586](https://www.linkedin.com/help/linkedin/answer/90586). The same rule, and it says connections should be made through "official APIs, approved partner workflows, and authorized paths".
- Both help pages show only "last updated 3 weeks ago", so I have no exact date for them.

**What this means for the FR-31 design.** FR-31 limits the extension to a button the owner clicks, which sends the captured text to the local backend. The pages above say a tool that works "via your interaction" is still covered, and Item 2 names browser add-ons that copy profile data. Pressing a button does not move it out of scope. Some commentary argues that reading a page the owner already has open is fine, but that is a third party's view and not LinkedIn's stated position.

**The risk to the owner.** The stated consequence is an account restriction, and this is the owner's job-search account. For a small time saving, that is a poor trade. LinkedIn also says it detects extensions that scrape data. I did not verify press reports about this or about lawsuits over it (secondary sources, dates inconsistent), so nothing here relies on them.

**An approved route exists, but it does not fit.** LinkedIn permits "official APIs and authorized agentic tools" connected through its OAuth client and approved partner programmes. I did not find a route open to a personal, local tool that reads a member's own messages or contacts. I have not confirmed that none exists.

## 2. Technical effort (estimate, not tested)

- A Manifest V3 extension with one popup button, a content script and a `POST` to `127.0.0.1` would be small: about one to two days, as Q15 assumed, plus a token hand-off so the backend accepts it.
- Packaging for personal use is a loaded unpacked extension, with no store review.
- I cannot say more without opening LinkedIn pages, which this spike did not do.

Effort is not the issue. It does not change the decision.

## 3. Page-structure reliability (not tested)

Not measured, by design (no login). From general knowledge of the site and not from this spike: LinkedIn's pages are rendered by script and their markup changes, so a content script that reads names or message text would need repair from time to time. Messages are the least stable part. Treat this as a likely upkeep cost, not a finding.

## 4. What to do instead (nothing built; each needs your sign-off)

1. **Keep the manual route.** *Log communication* already stores a LinkedIn message word for word, and the AI flow uses it. This costs a paste per message.
2. **A later import of LinkedIn's own data export.** LinkedIn lets a member download a copy of their data, which includes messages. Importing a file the owner downloads themselves is user-initiated and does not touch LinkedIn's pages. I did not check the export's current format or contents, so a design would start by looking at a real export.
3. **Revisit only if LinkedIn offers an approved route** for personal tools.

## 5. Effect on the plan

- **#26:** this note is the go/no-go it asked for.
- **#25** (personal use or publish): moot with a no-go.
- **Spec:** FR-31 and the source lines for `extension` and source 3 in §10 describe a feature that is now not planned. Their wording is yours to change, so this PR leaves the spec as it is. The AI context already shows source 3 as unavailable, which is correct.
