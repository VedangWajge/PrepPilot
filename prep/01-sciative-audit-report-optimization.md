# 1. Sciative: audit reporting service, 25 min → 7 min (72%)

**Why they'll ask:** It's the first bullet on your resume and it has a number. Expect to be pushed until you can explain where the 18 minutes went, step by step.

**Have ready before the interview:** a before/after breakdown (how long each phase took), the single biggest win, how you measured it, and what you would do next.

| # | Topic | Expected questions |
|---|---|---|
| 1 | Profiling a slow service | How did you find the bottleneck? What did you use (cProfile, timing logs, py-spy)? What were the top 3 time sinks before your change? |
| 2 | Measuring the 72% claim | How did you measure 25 → 7 minutes? Same data volume both times? Single run or averaged? |
| 3 | Database connection reuse | What was wrong with the old connection handling? What does opening a new DB connection cost? |
| 4 | Connection pooling | Pool vs. a single reused connection: what's the difference? How do you size a pool? What happens when the pool is exhausted? |
| 5 | PyMongo client lifecycle | Why should `MongoClient` be created once per process? Is it thread-safe? What does `maxPoolSize` control? |
| 6 | SQL connections (RDS/MySQL) | How did you reuse RDS connections? What happens to a pooled connection after `wait_timeout`? How do you detect stale connections? |
| 7 | In-memory caching | What exactly did you cache, and why was it safe to cache? Dict, `functools.lru_cache`, or Redis? What is the cache's lifetime? |
| 8 | Cache invalidation | When would your cached data go stale? What happens if the source changes mid-run? |
| 9 | N+1 query problem | Did the old code query inside a loop? How do you replace N queries with one (IN clause, `$in`, joins, `$lookup`)? |
| 10 | SQL query optimization | Walk through `EXPLAIN` output. Which indexes did you add or use? Composite index column order: why does it matter? |
| 11 | MongoDB query optimization | `explain("executionStats")`: what do COLLSCAN vs. IXSCAN mean? Projections and why they help. |
| 12 | Aggregation pipelines | Did you move computation into `$group` / `$match` pipelines? Why put `$match` first? |
| 13 | Batching and bulk reads | How did you batch reads and writes? What batch size did you choose, and why? |
| 14 | AWS S3 access patterns | How did you read from and write to S3 (boto3)? Pagination with `list_objects_v2`. Streaming vs. loading the whole file. |
| 15 | Concurrency in Python | Would threads help here? GIL: I/O-bound vs. CPU-bound work. `ThreadPoolExecutor` vs. `multiprocessing` vs. `asyncio`. |
| 16 | Memory vs. speed trade-off | Did caching raise memory use? How large was the data? How would you avoid OOM on 10x data? |
| 17 | Automated team-wise reports | How is the report generated per team and sent out? Triggered by cron, a scheduler, or Celery? What happens if one team's report fails? |
| 18 | Idempotency and retries | If the job crashes halfway, can it safely rerun? How do you avoid sending duplicate emails? |
| 19 | Observability | How do you know the job ran and succeeded? Logging, alerting, run duration metrics. |
| 20 | Next steps / scaling further | How would you get from 7 minutes to 1? Incremental computation, precomputed aggregates, ClickHouse, parallelism by team. |

## Model answer skeleton (STAR)
- **Situation:** Audit report service took ~25 min; it pulled from RDS, MongoDB and S3.
- **Task:** Cut runtime and automate per-team distribution.
- **Action:** Profiled → found repeated connection setup, repeated identical lookups, and unindexed or N+1 queries → reused connections (one client per process), cached reference data in memory for the run, rewrote queries (batched, projected, indexed), automated generation and distribution per team.
- **Result:** 25 → 7 min (72%), reports reach teams without anyone running them by hand.

> Fill in your real numbers per phase. Interviewers trust "connection setup was ~6 min of it" far more than "it got faster".
