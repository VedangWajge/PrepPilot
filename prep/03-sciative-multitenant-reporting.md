# 3. Sciative: multi-tenant SaaS reporting (90-day) & Redis↔MongoDB sync

**Why they'll ask:** "Multi-tenant", "large datasets" and "data consistency across Redis and MongoDB" are senior-sounding phrases. Expect follow-ups on consistency and tenant isolation.

**Have ready before the interview:** how a tenant is identified in each query, how Week 1–12 / Month 1–3 buckets are computed, and exactly what "seat-allocation sync" does and when it runs.

| # | Topic | Expected questions |
|---|---|---|
| 1 | Multi-tenancy models | Shared DB with shared schema, schema per tenant, or DB per tenant? Which does your product use, and what are the trade-offs? |
| 2 | Tenant isolation | How do you guarantee every query is filtered by tenant? What happens if a developer forgets the filter? |
| 3 | Extending 30/60 → 90 days | What changed in the code? Was it just a parameter, or did data volume force a redesign? |
| 4 | Time bucketing | How do you compute Week 1–12 and Month 1–3 buckets? Timezones and partial weeks? |
| 5 | Aggregation logic | Did you aggregate in the DB or in Python? Why? `$group` + `$dateTrunc` vs. pandas. |
| 6 | Large-dataset workflows | 90 days is 3x the data: how did you keep memory and time under control (cursors, chunking, pre-aggregation)? |
| 7 | Pre-aggregation / rollups | Would daily rollup tables help? How do you keep them correct when late data arrives? |
| 8 | Indexes for time-range queries | Which index serves `tenant_id + date range`? Why put the equality field before the range field? |
| 9 | Columnar stores (ClickHouse) | Why is ClickHouse faster for analytics than MongoDB? Row vs. column storage. |
| 10 | Redis data structures | Strings, hashes, sets, sorted sets: which would you use for seat allocations and why? |
| 11 | Seat-allocation sync | What exactly was synced? Which store is the source of truth? What triggers a sync? |
| 12 | Cache consistency patterns | Cache-aside, write-through, write-behind: which did you use? What is a race condition here? |
| 13 | Dual-write problem | Writing to Mongo and Redis isn't atomic. What if one write fails? How did you reconcile? |
| 14 | Reconciliation jobs | How does a periodic reconciler detect and fix drift? How did "100% automated" replace manual work? |
| 15 | Redis persistence & eviction | RDB vs. AOF. What happens if Redis restarts? Eviction policies (allkeys-lru, etc.). |
| 16 | Atomic operations in Redis | INCR, MULTI/EXEC, Lua scripts: how do you prevent two requests from taking the same seat? |
| 17 | Production defects | Tell me about one production bug you fixed. How did you find the root cause? How did you stop it recurring? |
| 18 | Testing reports | How do you verify a 90-day report is numerically correct? Golden datasets, comparing against SQL. |
| 19 | Backward compatibility | How did you ship 90-day without breaking the existing 30/60-day consumers and the frontend? |
| 20 | Performance under concurrency | 50 tenants request 90-day reports at 9 AM: what happens? Caching results, queueing, rate limits. |

## Consistency answer to rehearse
"MongoDB is the source of truth and Redis is a fast read copy. Writes go to Mongo first, then update Redis. Because those two writes aren't atomic, an automated sync job reconciles them so Redis always converges back to Mongo. That replaced the manual sync step entirely."
