# Runbook: the scripts.run feasibility test (#36 step 1, spec §8.7)

**What this answers.** Can the app call the Apps Script through the authenticated Apps Script API
(`scripts.run`) and still keep all four of these?
1. Authenticated access, with no public endpoint.
2. The shared lock with `dailyRun`.
3. The minimum permissions for the app's token.
4. The existing 7 AM Gmail automation, unchanged.

It also records the deployment, token-lifetime, quota and trigger answers (risks R1 to R4).
**Nothing here touches your live Sheet or live script.** Everything runs on a **copy**.
Allow about an hour, plus a 5-minute check 8 days later.

**You are the one who decides.** If the result shows the app needs broad Gmail access, stop at
step 5 and tell me. Saying "no" is a valid outcome; the app already works read-only without it.

**Not yet run against real Google.** The kit's own logic is tested with fakes, but the menu names
below are from memory and Google renames them. If a step doesn't match what you see, write down
what you saw instead: that is part of the answer.

## Safety rules
- Work only in the copy. Never paste `FeasibilityTest.js` into the live script.
- In the copy, **never run `setup()`**. It would install the 7 AM trigger, and the copy would read
  your Gmail and email you daily. Step 9 runs `dailyRun()` by hand **once**, which is allowed.
- Keep `scopes.txt` outside the repo (use `%LOCALAPPDATA%\PrepPilot\scopes.txt`).
- The client never prints a token. Don't paste tokens anywhere.

## 1. Make the copy (2 min)
1. Open your tracker Sheet. **File → Make a copy.** Name it `FEASIBILITY COPY (delete after test)`.
2. In the copy: **Extensions → Apps Script.** Check that `Code.js` is there. (Triggers are not copied.)
3. In the copy's `Sheet1`, add one row by hand with a **fake** company and, in column R (App ID),
   the text `feasibility-1`. This is the row the test writes to (column O, and it is put back).

## 2. Link the copy to your Cloud project (5 min) — checks R2
1. In the Apps Script editor: **Project Settings (gear) → Google Cloud Platform (GCP) Project →
   Change project.** Enter the **project number** of the Cloud project that holds your OAuth client
   (Cloud console → Dashboard → "Project number").
2. In that Cloud project: **APIs & Services → Library → "Apps Script API" → Enable.**
3. Open <https://script.google.com/home/usersettings> and turn **Google Apps Script API** on.
4. Write down anything that went wrong or needed a different step. That is a result.

## 3. Add the test functions (2 min)
1. In the copy's editor: **+ → Script**, name it `FeasibilityTest`, paste all of `FeasibilityTest.js`.
2. Save. Copy the **Script ID** (Project Settings → IDs).

## 4. Find the exact scopes (5 min) — checks R1
1. Run `feasibilityListScopes` from the editor. Google asks you to authorize: **read this screen
   carefully and write down each permission it lists.** That list *is* the R1 finding.
2. Open **Execution log.** It prints one scope per line.
3. Save them, one per line, in `%LOCALAPPDATA%\PrepPilot\scopes.txt`. Delete the line
   `https://www.googleapis.com/auth/script.external_request` (only this test function added it).
4. Delete the `feasibilityListScopes` function from the copy and save. Then run `feasibilityPing`
   once from the editor, so the script is authorized for exactly its real scopes.

## 5. Decide whether to go on (R1) — **you decide here**
If `scopes.txt` contains full Gmail (`https://mail.google.com/`) or send-mail
(`.../script.send_mail`), the app's token would have that power too. That is what R1 warns about.
- To continue the test: add the same scopes to the Cloud project's **OAuth consent screen**
  (Google Auth Platform → Data access → Add scopes), keep it in **Testing**, and make sure your own
  account is a **test user**.
- To stop here: skip to step 11 (cleanup) and paste step 4's list into #36 as the result.

## 6. Run the check from your PC (3 min) — dev mode
```powershell
cd c:\Vedang\Projects\InterviewPrep
.venv\Scripts\python.exe job-tracker\feasibility\run_feasibility.py `
  --script-id <SCRIPT_ID> --app-id feasibility-1 `
  --scopes-file $env:LOCALAPPDATA\PrepPilot\scopes.txt --copy-probe --keep-token
```
A browser opens for the sign-in. The run takes about a minute (the lock check waits 40 s).
It prints a results table and the scopes the token actually got. Paste it into #36.
`--copy-probe` makes one file called `feasibility probe copy`: delete it by hand.
`--keep-token` stores the refresh token under its own keyring name, for step 10.

## 7. Deploy as an API executable and run again (5 min) — checks R2
1. Editor: **Deploy → New deployment → ⚙ → API Executable.** Access: **Only myself.** Deploy.
2. Re-run step 6 with `--deployed` added (and without `--keep-token`).
3. If the deploy option is missing or the call fails, write down the exact message.

## 8. The onEdit trigger (R4) (3 min)
1. Run `feasibilityInstallEditTrigger` from the editor.
2. In `Sheet1`, change the **Status** cell (column I) of the `feasibility-1` row.
3. **Project Settings → Script Properties:** a `manual:feasibility-1` property should appear.
   **Executions:** `recordManualEdit` should be listed as succeeded.

## 9. The existing automation, unchanged (check 4) (5 min)
1. Run `dailyRun` **once** by hand in the copy.
2. Expect: new rows from your last 3 days of email **in the copy only**, and **one** summary email.
   Your live Sheet must not change. Then **delete the copy's triggers** (editor → Triggers).
3. Write down whether anything failed after the Cloud-project switch.

## 10. Token lifetime (R3): a 5-minute check 8 days later
```powershell
.venv\Scripts\python.exe job-tracker\feasibility\run_feasibility.py --check-token
```
Google documents that a refresh token from a client in **Testing** mode can expire after 7 days.
"Still works" means yours survived past that. "No longer works" means a re-sign-in about weekly
(risk R3). Record which one you saw; don't assume.

## 11. Quotas
Read the current numbers for `scripts.run`, the per-execution time limit and the lock wait from
Google's quotas page for Apps Script and the Cloud console (APIs & Services → Apps Script API →
Quotas). Paste the numbers with the date. The run's own timings are in the results table.

## 12. Clean up (do not skip)
1. Drive: delete `FEASIBILITY COPY (delete after test)` and `feasibility probe copy`; empty the bin.
2. `.venv\Scripts\python.exe job-tracker\feasibility\run_feasibility.py --forget`
3. <https://myaccount.google.com/permissions>: remove access for your PrepPilot client if you are
   not going ahead.
4. Delete `scopes.txt`. If you stopped at step 5, remove any scopes you added to the consent screen.

## Results to post on #36
- Step 2: could the copy use your standard Cloud project? Any extra steps?
- Step 4: the exact scope list, and the permissions text on Google's consent screen.
- Step 6 and 7: the two results tables.
- Step 8: did the trigger write `manual:feasibility-1`?
- Step 9: did the daily run and the summary email work after the switch?
- Step 10: did the refresh token last 8 days?
- Step 11: the quota numbers and the date.

## How the answer is read (the spec says you decide; these are options, not recommendations)
- **All four hold:** I build #36 step 2, and the app gets write actions (Quick Add, edit, status
  change, clear Needs Review).
- **They don't hold:** I stop. Options to think about: accept the broad scopes knowingly; look for
  a narrower design (for example the app calling only a Sheets-scoped script, which needs its own
  answer for the shared lock); or keep the app read-only and edit in the Sheet. The spec does not
  fall back to `doPost` or `doGet` on its own.
