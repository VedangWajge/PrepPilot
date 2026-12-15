# PrepPilot: instructions for Claude

## Git workflow (human in the loop)
Vedang reviews and merges every change. Claude never changes `main` directly.

1. **Never commit to `main` or push to `main`.** No force pushes to any shared branch. Never merge a PR, approve one, or turn on auto-merge (`gh pr merge`, `--admin`, merge buttons): merging is Vedang's job.
2. **One branch per task, started from the latest `main`:**
   `git fetch origin` then `git switch -c <type>/<short-description> origin/main`.
   Types: `feat/`, `fix/`, `docs/`, `chore/`, `refactor/`, `test/`. Example: `feat/indeed-email-parser`.
3. **Before every push, check:**
   - `ruff check .` passes.
   - `pytest -q` passes.
   - If `interview-prep/topics/` changed, run `python scripts/build_html.py` and commit the regenerated page.
   - `git status` shows nothing private: no `private/`, PDFs, `.env`, tokens, keys or phone numbers.
4. **Commits:** small and focused. Messages start with a verb in the imperative ("Add …", "Fix …") and explain why when it isn't obvious.
5. **Push the branch and open a PR into `main`:**
   `git push -u origin <branch>`, then `gh pr create --base main` with:
   - **Summary:** what changed and why, in 1–3 sentences.
   - **Changes:** the files or areas touched.
   - **Testing:** the commands run and their results, plus anything not tested.
   - **Notes for review:** risks, follow-ups, manual steps (for example "paste Code.js into Apps Script").
6. **Then stop.** Give Vedang the PR link and wait. To change a PR after feedback, push more commits to the same branch.
7. **After Vedang merges:** `git switch main` and `git pull`, then delete the local branch.

The *Build study pages* workflow commits the regenerated `topics.html` to `main` as `github-actions[bot]` after a merge. That is automation, not Claude, and it is expected.

## Verifying your work
- Build: `python scripts/build_html.py`
- Test: `pytest -q`, `node --check job-tracker/apps-script/Code.js` and `node --test job-tracker/apps-script/tests` (never skip a failing test)
- Lint: `ruff check .` (zero warnings)

Run all three before reporting done, and paste the output. On this Windows machine, run the Python tools from the repo's virtual environment: `.venv\Scripts\python.exe`, `.venv\Scripts\ruff.exe`.
If a test fails, fix the code, not the test.
When the job-tracker backend and frontend exist, add their commands here (see `spec.md` §13.2).

## Project basics
- `interview-prep/`: the topic bank (markdown is the source), the generated pages in `site/`, the candidate profile and the transcripts.
- `job-tracker/`: the job-search app. `INTENT.md` is the requirements source of truth; build nothing marked Proposed or Recommendation without Vedang's sign-off. `apps-script/Code.js` is the live Google Apps Script. Changes there must also be pasted into Apps Script by hand, so say so in the PR.
- `.claude/agents/` and `.claude/commands/interview.md`: the mock-interview agents. They are prompts, so test them by running `/interview`.
- Explain the plan before structural or multi-file changes, and wait for a go-ahead.
- The repo is private and holds work history. Never commit secrets or personal contact details.
