# Narrow-scope design for the app's Sheet writes (#36): investigation

**Status: PROPOSAL, UNRESOLVED, NOT APPROVED.** Nothing is implemented. `Code.js` is untouched.
The original design (the app calling the existing script through `scripts.run`) is **not
approved**: it would give the app's token full Gmail, send-mail and trigger access
(R1 result, recorded on #36 on 16 Dec 2026).

How to read this: **[D]** = stated in Google's documentation (source named). **[C]** = read from
the live `Code.js`. **[U]** = not documented, so it must be tested before anyone relies on it.
I have not run anything against real Google for this investigation.

## 1. Verdict: requires another compromise

A narrow writer is **feasible in principle** but **not "free"**. Three problems can't be solved
while the existing script stays unchanged, so you must choose how to accept each (§9):

| # | Problem | Why it can't be fixed with the existing script unchanged |
|---|---|---|
| P1 | The two scripts **cannot be proven to share a lock** | Docs: script lock is "scoped to the script"; document lock "scoped to the script and current document" [D]. A separate project is a separate script. Treated as **not shared**. |
| P2 | App status changes are **invisible to the manual-change safeguard** (decision C6) | `dailyRun` reads `manual:<appId>` Script Properties [C]. Docs: "Properties are never shared between scripts" [D]; "Script executions and API requests don't cause triggers to run" [D], so `recordManualEdit` never fires for an app write. |
| P3 | A write during `dailyRun` can be **overwritten** | `dailyRun` holds its own lock for the whole run and appends at `lastDataRow(ctx)+1` from a snapshot taken at the start [C]. Another script's new row in that window gets the same row number. |

Mitigations exist for P3 and partly for P1 (§6). P2 needs either one small reviewed change to
`Code.js` or a smaller app (status changed by hand in the Sheet).

## 2. What Google documents, and what it doesn't

| Question | Answer | Source |
|---|---|---|
| Caller's token must hold which scopes? | "all the scopes used by the script, not just the ones used by the called function" [D] | Apps Script API how-to |
| So what sets the app token's power? | **Every scope in the called project.** A project with no Gmail code can have a token with no Gmail. | derived |
| Requirements | Standard Cloud project; API executable; same project as the caller; no service accounts [D] | how-to |
| Limits | 6 min per execution; 30 simultaneous executions per user [D]. No `scripts.run` daily quota or response cap is stated [U]. | how-to, quotas |
| Triggers via the API | "The API cannot create Apps Script triggers." [D] | how-to |
| Script lock across projects | **Not answered.** "A lock scoped to the script." [D, partial] | LockService |
| Document lock | "scoped to the script and current document"; **null in a standalone script** [D] | LockService |
| Script Properties | "never shared between scripts" [D] | Properties guide |
| Script/API edits and triggers | "Script executions and API requests don't cause triggers to run." Sheets API not named explicitly [D, partial] | Installable triggers |
| Sheets API scopes | `spreadsheets` = all sheets; "cannot be limited to a specific sheet"; `drive.file` = per-file, non-sensitive [D] | Sheets scopes |
| Does `drive.file` work on a Sheet the app didn't create? | Not answered [U] | |
| `@OnlyCurrentDoc` for a standalone script | Not answered; `spreadsheets.currentonly` isn't on the pages I read [U] | Authorization guide |
| Sheets API compare-and-set / etag / lock | None found; the concurrency guide URL returned 404, so **not exhaustive** [U] | Sheets values guide |
| Can another script's *running* executions be listed? | `processes.listScriptProcesses` takes a `scriptId` and a `statuses` filter that includes RUNNING; scope `script.processes`. Whether a caller can see another project's processes is not stated [U]. | Processes reference |
| A sheet can have only one bound script | Not checked in the docs; **assumed**. So the writer is a **standalone** script using `openById`. [U] | |

## 3. Proposal: Design A, a separate narrow "Sheet Writer" script

```
PrepPilot backend (local) ──scripts.run──▶  Sheet Writer (NEW, standalone, Sheets scope only)
      │  token: spreadsheets (no Gmail)              │ openById
      │                                              ▼
      └─ Sheets API read (existing sync) ◀──────  the tracker Sheet  ◀── Existing script (UNCHANGED:
                                                                          Gmail, 7 AM dailyRun, onEdit)
```
- The **existing script is unchanged** and keeps all seven scopes. It is not exposed to the app.
- The **writer** has the `api*` functions of spec §8.4 minus Gmail: `ping`, `createApplication`,
  `updateFields`, `setStatus`, `clearReview`. **`apiGmailContext` and `apiSetConfig` are not in it**
  (Gmail context needs its own decision: Phase 2 already plans the Gmail API in FastAPI; `apiSetConfig`
  writes the *existing* script's `STALE_DAYS` property, which the writer can't reach, so Ghosted days
  would be edited in the Sheet's script settings or need P2's compromise).
- Rules the writer enforces (same as §8.4): the App ID must exist; a column allow-list; the
  **expected value** must match; the writer's own lock; `{ok, data, error, scriptVersion}`;
  nothing is written on failure.
- **Column R (App ID) is immutable:** the writer writes R only when it appends a new row, in the
  same call that writes the row, and never changes an existing R. Columns A, N, Q (formulas) and P
  (notes, owned by the existing script and read-only in the app, C4) are rejected.
- **Column S (Review) is operational:** the writer only *clears* it, only when the live value equals
  `Needs Review`, and only through `clearReview`. It never sets it (spec FR-8a).
- **No save is reported as successful unless the Sheet update succeeded (spec FR-1 acceptance
  criterion: "nothing is saved half-way", "Not saved: Sheet unavailable", with Retry):** the writer
  returns success only after it has read the cell back. The backend then re-reads through the
  Sheets API and only then updates SQLite and tells the UI. If either check fails, the UI says
  "Not saved" and keeps the user's input. FR-5 (edits with the expected old value, conflicts shown
  as two values) is the conflict rule the writer implements.

### Design B, for comparison only: the backend writes with the Sheets API directly
Same token power (`spreadsheets`), **no second Apps Script, no Cloud-project deployment, no
manual paste (R9), no version check**, and the allow-list and validation live in tested Python.
It gives up the in-Sheet compare-then-write (the window becomes two HTTP calls instead of one
execution). It does **not** change P1 to P3 (neither design can lock `dailyRun` out) and it
reverses decision C2 (Apps Script as the single writer), so it needs your decision. I include it
because the second script adds less protection than it costs; §9 asks you to choose.

## 4. Exact OAuth scopes

| Holder | Scopes | Notes |
|---|---|---|
| **Existing script (unchanged)** | `https://mail.google.com/`, `.../script.send_mail`, `.../spreadsheets`, `.../script.scriptapp`, `.../userinfo.email`, `email` | From the step 4 log, minus `script.external_request` (added by the test only). Never given to the app. |
| **Sheet Writer script (Design A)** | `https://www.googleapis.com/auth/spreadsheets` | Set explicitly in `oauthScopes` ("least permissive scope set possible" [D]). Whether `@OnlyCurrentDoc` or a narrower scope works for `openById` is **[U]**: tested in §8. |
| **App token, Design A** | `spreadsheets` (+ `openid`, `userinfo.email` as today). Optional: `script.processes` (metadata of executions, no Sheet or mail access) | Must cover the **writer's** scopes. No Gmail. |
| **App token, Design B** | `spreadsheets` (+ `openid`, `userinfo.email`) | Replaces today's `spreadsheets.readonly`. No Apps Script API at all. |
| **App token, original design** | the existing script's six scopes | **Not approved.** |

## 5. Security comparison

| | Original | Design A | Design B |
|---|---|---|---|
| Can the app's token read, send or delete email? | **Yes** | No | No |
| Can it create triggers or send mail as you? | **Yes** | No | No |
| Can it write to every Sheet in your Drive? | Yes | **Yes** (`spreadsheets` can't be limited to one file or sheet [D]) | **Yes** |
| Token theft impact | Mailbox read/delete, send as you, all Sheets | All Sheets (tracker data and any other) | Same as A |
| Gmail automation independent of the app's permissions | No (shared project) | **Yes** | **Yes** |
| New moving parts | Cloud project, API executable, version check, manual paste | Same, for a second script | **None** |
| Server-side validation near the data | In the Sheet | In the Sheet | In the backend (CI-testable) |

Residual risk in both A and B: "all your Sheets". A narrower scope (`drive.file`, or
`@OnlyCurrentDoc`) would remove it, but whether either works on this existing Sheet is **[U]**.
Both are tested in §8. If neither works, accepting `spreadsheets` is a decision for you.

## 6. Concurrency and locking

### What actually exists
| Mechanism | Protects | Reliability | Verdict |
|---|---|---|---|
| Writer's own `LockService` script lock | writer vs writer | Reliable (same project) [D] | **Use** |
| Document lock | script and document only; `null` for a standalone script [D] | Not usable | Reject |
| Existing script's lock | `dailyRun` vs `dailyRun`/`recordManualEdit` | n/a to the writer | Can't be taken by the writer [D, partial; **U**: confirm unshared in the test] |
| Backend single-flight (one write at a time) | app vs app | Reliable (one local process) | **Use** (also under Design B) |
| Per-cell optimistic check (`expected` value) | stale reads, human edits since the app loaded the row | Detects stale values. Leaves a window of milliseconds (Design A) or a few hundred ms (Design B) between compare and write | **Use** |
| Quiet window (the app refuses writes around 7 AM) | the scheduled `dailyRun` | Good for the schedule; **blind to a manual run** from the editor. The trigger fires "near" 07:00 and the minute varies, so the window must be wide (proposal 06:30 to 08:00 IST, confirmed from the Executions history) | **Use** |
| Running-process check (`listScriptProcesses`, status RUNNING, scope `script.processes`) | any `dailyRun`, including manual | **[U]**: needs access to the existing script's processes and a fresh listing | **Test**, then use if it works |
| Lock *cell* in the Sheet | only writers who check it | `dailyRun` doesn't, and must stay unchanged | Reject |
| `dailyRun` checks a "writer busy" flag | everything | Reliable, but **changes `Code.js`** | The compromise (§9, C2) |
| Read-back verification after every write | silent loss, wrong row, overwritten row | Detects, doesn't prevent | **Use** (also gives FR-5) |
| The existing pull sync | divergence after the fact | Detects within 10 minutes | Already built |

### Who can race with whom
| Pair | Result | Handled by |
|---|---|---|
| Writer ↔ writer | safe | lock + single-flight |
| Writer ↔ you editing a cell by hand | stale write refused as a conflict | expected-value check; window of ms |
| Writer ↔ **`dailyRun` on the same cell** (Status, Review, Next follow-up) | last write wins; `dailyRun` decides from its start-of-run snapshot, so it may overwrite the app's value | quiet window + process check; detected by read-back/sync |
| Writer **appends** ↔ **`dailyRun` appends** | `dailyRun` picks `lastDataRow(ctx)+1` from its snapshot [C], so it can **overwrite the row the app just added**, including its App ID (silent loss of an application) | quiet window + process check; read-back on App ID; the writer appends with the Sheet's own append, not `lastRow+1`, to avoid two *writer* appends colliding |
| App status change ↔ automation | automation can't see the manual change (P2) | decision in §9 |

## 7. Failure scenarios and recovery

| Scenario | What happens | Recovery |
|---|---|---|
| Writer call fails or times out | UI: "Not saved." SQLite unchanged. | Retry; the expected-value check makes retries safe |
| Writer says ok, read-back differs | UI: "Not saved: the Sheet changed." Nothing in SQLite | Reload the row, show the live value |
| Expected value no longer matches | `conflict` with the live value; nothing written | UI shows both, user chooses |
| Writer can't get its lock in 30 s | `busy`; nothing written | "Try again in a minute" |
| Request during the quiet window | refused before any call | "Writes pause around the daily run (06:30 to 08:00)" |
| `dailyRun` overwrites an app row | next pull sync finds the App ID missing or changed (it reports conflicts) | the app shows the row as "removed from the Sheet"; re-enter. Hard to fully prevent without the Code.js change |
| Token expired or revoked | 401 from Google | re-run `POST /api/google/connect` (R3: weekly while in Testing) |
| Writer redeployed or an old version live | `ping` shows a different `scriptVersion` | backend refuses all but `ping` (409), as in the spec |
| Existing script's lock held by `dailyRun` | no effect on the writer | n/a |

## 8. Second feasibility test plan (a copied Sheet; no Gmail scope on any app token)
I'd build and test the kit with fakes first (as for #69) and **only after you approve this plan**.
Setup: copy the Sheet (the copy keeps its own bound `Code.js`); create a standalone writer
script that opens the copy by ID. The app token never holds a Gmail scope. Running `dailyRun`
by hand in the copy is you in the editor, not the app's token.

| # | Unknown | Method | Passes if |
|---|---|---|---|
| T1 | Is the lock shared across projects? | Writer holds its lock for 60 s; meanwhile the copy's script calls `tryLock(1000)`. Repeat with a document lock. | Both return `true` (not shared) or both `false` (shared). **Either way I design to "not shared".** |
| T2 | Minimal scope | Writer with only `spreadsheets` in `oauthScopes`; get a token with *only* that scope; call it | Works; `tokeninfo` shows no Gmail |
| T3 | Narrower than `spreadsheets` | Try `@OnlyCurrentDoc`, then `drive.file` (opening the file through the Picker) | Records which, if any, works on an existing Sheet |
| T4 | Do script/API edits fire `recordManualEdit`? | Writer changes a Status cell; then a Sheets API write; look for `manual:<id>` in the copy | **Expected: no** (P2). Confirms the compromise is needed |
| T5 | `dailyRun` append collision | Start `dailyRun` in the copy; during it, append a row with the writer | Records whether the app's row survives, and **how long `dailyRun` runs** (sets the quiet window) |
| T6 | Process check | Call `listScriptProcesses` for the copy's script with the app token (`script.processes`) while `dailyRun` runs | RUNNING is visible, or it isn't (then drop it) |
| T7 | Lock-busy, conflict, read-back | Same round trips as #69, against the writer | `busy`, `conflict`, and "ok only after read-back" |
| T8 | Token lifetime with these scopes | Keep the token 8 days; also see whether "In production, unverified" removes the 7-day expiry for a personal app | Recorded, not assumed |
| T9 | Design B | Same write cases through the Sheets API directly | Recorded timings and the compare-to-write gap |

## 9. Decisions I need from you (nothing proceeds without them)
1. **Approve the second feasibility test (§8)?** It uses only a copy and no Gmail scope.
2. **P2, app status changes.** Pick one:
   - a. A small, reviewed change to `Code.js` so `dailyRun` also honours manual records written by the app (needs its own PR, a paste into Apps Script and tests);
   - b. The app's "Change status" opens the row in the Sheet for you to edit by hand (the existing `onEdit` records it). Kanban drag-and-drop then doesn't save. Everything else the app edits stays writable.
3. **P3, the `dailyRun` collision.** Accept the quiet window plus the process check (detective for the rest), or allow the Code.js change in 2a to also add a "writer busy" check.
4. **Design A or Design B.** B removes a deployment and the manual paste, but reverses decision C2.
5. **"All your Sheets" risk.** Accept `spreadsheets` if T3 finds nothing narrower?

## 10. Recommendation
**Requires another compromise.** A narrow writer removes Gmail and send-mail from the app's token
and leaves the existing script independent, so the main concern (R1) is solved. It does **not** solve
cross-script locking, and with `Code.js` unchanged it cannot make app status changes visible to the
automation. My lean (not a decision): run the §8 test, and expect to choose **Design B or Design A
with option 2b** and the quiet window. That keeps `Code.js` unchanged and the app's write power at
"Sheets only".

The #69 runbook's steps 5 to 7 describe the broad-scope test and are superseded by §8.
