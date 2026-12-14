# 10. DevOps, Git, testing and cloud

**Why they'll ask:** Shows you can ship code, not just write it.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | Git basics | Commit, branch, merge, remote | Difference between `git fetch` and `git pull`? |
| 2 | Merge vs rebase | History shape, conflicts | When rebase and when merge? What should you never rebase? |
| 3 | Undoing changes | `reset`, `revert`, `restore`, `reflog` | You pushed a bad commit. How do you undo it safely? |
| 4 | Branching strategies | Trunk-based, Git Flow | How does your team handle releases? |
| 5 | Code review | Small PRs, review checklist | What do you look for in a review? |
| 6 | Docker concepts | Image vs container, layers | Container vs virtual machine? |
| 7 | Writing a Dockerfile | Base image, caching, multi-stage | How do you make an image smaller and builds faster? |
| 8 | Docker Compose and networking | Services, volumes, ports | How do two containers talk to each other? |
| 9 | CI/CD | Build, test, deploy pipelines | What does a CI pipeline do on a pull request? |
| 10 | GitHub Actions | Workflows, jobs, secrets, matrix | Where do you store secrets? |
| 11 | Testing pyramid | Unit, integration, end-to-end | What do you test at each level? |
| 12 | Unit testing and mocking | Arrange-act-assert, test doubles | Mock vs stub vs fake? |
| 13 | Test design | Edge cases, coverage vs quality | Is 100% coverage enough? |
| 14 | Environment config | Env vars, secrets, twelve-factor | Why not commit `.env` files? |
| 15 | Logging and monitoring | Levels, structured logs, alerts | What do you log and what never? |
| 16 | Deployment strategies | Rolling, blue-green, canary | How do you roll back a bad release? |
| 17 | Cloud basics | Regions, IAM, managed services | What is least privilege? |
| 18 | AWS essentials | EC2, S3, RDS, Lambda, SQS | When use Lambda vs EC2? |
| 19 | Linux and shell scripting | Pipes, cron, permissions | Schedule a job with cron. |
| 20 | Security hygiene | Dependency scanning, secrets handling | What do you do if a key leaks? |

## Answers

### 1. Git basics
**Q: Difference between `git fetch` and `git pull`?**
`fetch` downloads new commits from the remote without changing your working branch. `pull` is `fetch` plus a merge (or rebase) into your current branch. Fetching first lets you inspect changes before integrating them.

### 2. Merge vs rebase
**Q: When rebase and when merge?**
Merge combines branches with a merge commit and keeps the true history. Rebase replays your commits on top of another branch for a linear history, good for tidying a local feature branch before opening a PR.

**Q: What should you never rebase?**
Commits that others have already pulled (shared or public branches such as `main`), because rebasing rewrites history and forces everyone else to reconcile.

### 3. Undoing changes
**Q: You pushed a bad commit. How do you undo it safely?**
Use `git revert <sha>`, which adds a new commit that reverses the change and is safe on shared branches. `git reset` rewrites history and is for local, unpushed work. `git restore` discards working-tree changes, and `git reflog` can recover commits you thought were lost.

### 4. Branching strategies
**Q: How does your team handle releases?**
Describe a simple model: short-lived feature branches off `main`, pull requests with review and passing CI, merge to `main`, and deploy from `main` (trunk-based), using feature flags for unfinished work. Git Flow uses long-lived `develop` and `release` branches and suits scheduled releases.

### 5. Code review
**Q: What do you look for in a review?**
Correctness and edge cases, readability and naming, tests, security (input validation, secrets), performance concerns, and consistency with the codebase. Keep PRs small, be specific and kind, and explain why.

### 6. Docker concepts
**Q: Container vs virtual machine?**
A VM includes a full guest OS on a hypervisor (heavy, strong isolation). A container shares the host kernel and packages only the app and dependencies, so it starts in seconds and is lightweight. An image is the read-only template (built in layers); a container is a running instance.

### 7. Writing a Dockerfile
**Q: How do you make an image smaller and builds faster?**
Use a slim base image, multi-stage builds (build in one stage, copy only the result), order instructions so rarely changing layers (installing dependencies) come before frequently changing ones (copying source) to use the cache, add a `.dockerignore`, and run as a non-root user.

### 8. Docker Compose and networking
**Q: How do two containers talk to each other?**
Containers on the same Compose or user-defined network reach each other by service name through Docker's built-in DNS (`http://db:5432`). Use `ports` only to expose a service to the host, and `volumes` to persist data.

### 9. CI/CD
**Q: What does a CI pipeline do on a pull request?**
Checks out the code, installs dependencies, runs lint, type checks and tests, builds the artifact, and reports status so merging is blocked on failure. CD then deploys a passing build automatically (or after approval).

### 10. GitHub Actions
**Q: Where do you store secrets?**
In the repository or environment secrets (Settings, Secrets), referenced as `${{ secrets.NAME }}`, never in code. Pass them through environment variables, limit workflow permissions, and avoid printing them in logs.

### 11. Testing pyramid
**Q: What do you test at each level?**
Many fast unit tests for individual functions, fewer integration tests for modules working together (including a real database), and a small number of end-to-end tests of key user flows. The higher the level, the slower and flakier the test, so keep most at the bottom.

### 12. Unit testing and mocking
**Q: Mock vs stub vs fake?**
A stub returns canned answers. A mock also records calls so you can verify interactions. A fake is a working lightweight implementation (an in-memory database). Mock only external boundaries, not your own logic.

### 13. Test design
**Q: Is 100% coverage enough?**
No. Coverage shows which lines ran, not whether behaviour is verified. Good tests check outcomes, edge cases (empty, null, boundaries) and failure paths; a test without assertions still adds coverage.

### 14. Environment config
**Q: Why not commit `.env` files?**
They contain secrets and environment-specific values; once in git history they are hard to remove and leak to everyone with access. Commit a `.env.example` with placeholder names, load real values from environment variables or a secret manager, and add `.env` to `.gitignore`.

### 15. Logging and monitoring
**Q: What do you log and what never?**
Log events with context (request id, user id, error, duration) using levels (debug, info, warn, error) and a structured format like JSON. Never log passwords, tokens, full card numbers or personal data. Monitor metrics and set alerts on error rate and latency.

### 16. Deployment strategies
**Q: How do you roll back a bad release?**
Keep the previous version deployable: redeploy it (or revert the commit), or switch traffic back in a blue-green setup. Canary releases send a small share of traffic to the new version first, rolling updates replace instances gradually, and feature flags turn off a feature without redeploying. Make database migrations backwards compatible.

### 17. Cloud basics
**Q: What is least privilege?**
Give each user, service or role only the permissions it needs and nothing more (IAM policies for specific actions and resources), reducing the damage of a mistake or compromised credential.

### 18. AWS essentials
**Q: When use Lambda vs EC2?**
Lambda: short, event-driven or spiky workloads where you want no server management and pay per execution (limits on duration and cold starts). EC2: long-running or steady services needing full control of the environment. S3 stores objects, RDS is managed relational databases, SQS is a managed queue.

### 19. Linux and shell scripting
**Q: Schedule a job with cron.**
Edit with `crontab -e`: `0 2 * * * /path/script.sh >> /var/log/job.log 2>&1` runs daily at 02:00 (minute, hour, day of month, month, day of week). Use absolute paths, make the script executable (`chmod +x`), and log output.

### 20. Security hygiene
**Q: What do you do if a key leaks?**
Revoke or rotate it immediately (deleting the commit is not enough because it stays in history and clones), check logs for misuse, replace it in all environments, and find out how it leaked. Prevent repeats with secret scanning, pre-commit hooks and a secret manager. Also run dependency scanning and keep packages updated.
