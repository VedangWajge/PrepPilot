# 5. NoSQL: MongoDB and Redis

**Why they'll ask:** Common in Python/Node backend roles. Know when each is the right tool.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | NoSQL families | Document, key-value, column, graph | Give an example database and use case for each. |
| 2 | CAP theorem | Consistency, availability, partition tolerance | What does "CP" vs "AP" mean in practice? |
| 3 | MongoDB data model | Documents, collections, BSON, `_id` | How is a document different from a row? |
| 4 | Embedding vs referencing | Read patterns decide the schema | When embed comments in a post and when reference them? |
| 5 | CRUD and query operators | `$set`, `$inc`, `$in`, `$and`, `$exists` | Update a nested field. Find documents matching two conditions. |
| 6 | Indexes in MongoDB | Single, compound, text, TTL | What is a compound index and why does field order matter? |
| 7 | `explain` and query plans | COLLSCAN vs IXSCAN | How do you confirm a query uses an index? |
| 8 | Aggregation pipeline | `$match`, `$group`, `$project`, `$lookup`, `$sort` | Why put `$match` first? Write a group-by with a sum. |
| 9 | Replication and sharding | Replica sets, shard keys | What makes a good shard key? What happens on primary failure? |
| 10 | Transactions and consistency | Multi-document transactions, write concern | When do you need a transaction in MongoDB? |
| 11 | Redis basics | In-memory, single-threaded, key-value | Why is Redis fast? What is it used for? |
| 12 | Redis data structures | String, hash, list, set, sorted set | Which structure for a leaderboard, a queue, unique visitors? |
| 13 | Caching patterns | Cache-aside, write-through, write-back | Explain cache-aside step by step. |
| 14 | Cache invalidation and TTL | Expiry, stale data | How do you keep the cache consistent with the database? |
| 15 | Eviction policies | LRU, LFU, `maxmemory-policy` | What happens when Redis runs out of memory? |
| 16 | Cache problems | Stampede, penetration, avalanche | How do you prevent a cache stampede? |
| 17 | Persistence | RDB snapshots vs AOF | Can Redis lose data? How do you reduce that risk? |
| 18 | Pub/Sub and streams | Fire-and-forget vs durable | Redis Pub/Sub vs Kafka? |
| 19 | Rate limiting with Redis | `INCR` with expiry, token bucket | Design a rate limiter for an API. |
| 20 | Distributed locks | `SET NX PX`, Redlock concerns | How would you stop two workers doing the same job? |

## Answers

### 1. NoSQL families
**Q: Give an example database and use case for each.**
Document (MongoDB): product catalogues and user profiles with varying fields. Key-value (Redis, DynamoDB): caches, sessions, counters. Column-family (Cassandra): huge write-heavy time-series and logs. Graph (Neo4j): relationships such as social networks and recommendations.

### 2. CAP theorem
**Q: What does "CP" vs "AP" mean in practice?**
During a network partition a distributed system must choose: stay consistent by refusing some requests (CP, for example a bank ledger) or stay available but possibly return stale data (AP, for example a social feed). Partition tolerance is not optional, so the real choice is C or A when a partition happens.

### 3. MongoDB data model
**Q: How is a document different from a row?**
A document is a JSON-like (BSON) object that can hold nested objects and arrays and does not need the same fields as its neighbours, while a row has a fixed set of flat columns. Every document has a unique `_id`.

### 4. Embedding vs referencing
**Q: When embed comments in a post and when reference them?**
Embed when the child data is small, bounded, and read together with the parent (a few addresses on a user). Reference when it can grow without limit (thousands of comments), is shared between documents, or is updated independently; the 16 MB document limit makes unbounded arrays dangerous.

### 5. CRUD and query operators
**Q: Update a nested field.**
`db.users.updateOne({_id: id}, {$set: {"address.city": "Pune"}})`; use `$inc` for counters and `$push` for arrays.

**Q: Find documents matching two conditions.**
`db.orders.find({status: "paid", total: {$gt: 500}})`; multiple fields are AND by default, `$or` is explicit.

### 6. Indexes in MongoDB
**Q: What is a compound index and why does field order matter?**
An index on several fields, for example `{userId: 1, createdAt: -1}`. It supports queries on a left-to-right prefix and uses the order for sorting. Put equality fields first, then sort fields, then range fields. A TTL index automatically deletes expired documents.

### 7. `explain` and query plans
**Q: How do you confirm a query uses an index?**
`db.coll.find(q).explain("executionStats")`. IXSCAN means an index was used; COLLSCAN is a full collection scan. Compare `totalDocsExamined` to `nReturned`: a large gap means the query is inefficient.

### 8. Aggregation pipeline
**Q: Why put `$match` first?**
It reduces the number of documents early (and can use an index), so later stages process less data.

**Q: Write a group-by with a sum.**
```javascript
db.orders.aggregate([
  { $match: { status: "paid" } },
  { $group: { _id: "$customerId", total: { $sum: "$amount" } } },
  { $sort: { total: -1 } }
])
```

### 9. Replication and sharding
**Q: What makes a good shard key?**
High cardinality, even distribution of reads and writes, and matching common query filters so queries hit few shards. A monotonically increasing key (timestamp, ObjectId) creates a hot shard; a hashed key spreads load.

**Q: What happens on primary failure?**
The replica set holds an election and promotes a secondary to primary, usually within seconds. Drivers reconnect automatically; writes pause meanwhile.

### 10. Transactions and consistency
**Q: When do you need a transaction in MongoDB?**
When one logical change touches several documents or collections that must succeed together (moving money between accounts). Single-document operations are already atomic, so good schema design (embedding) often avoids transactions. Write concern (`w: "majority"`) controls how durable an acknowledged write is.

### 11. Redis basics
**Q: Why is Redis fast?**
It keeps data in memory, uses efficient data structures, and its single-threaded command execution avoids locking overhead and context switches (newer versions use I/O threads for networking).

**Q: What is it used for?**
Caching, session storage, rate limiting, leaderboards, queues, pub/sub, and short-lived locks.

### 12. Redis data structures
**Q: Which structure for a leaderboard, a queue, unique visitors?**
Leaderboard: sorted set (`ZADD`, `ZREVRANGE`). Queue: list (`LPUSH` / `BRPOP`) or a stream. Unique visitors: a set (`SADD`) or HyperLogLog for approximate counts at tiny memory. Hash: an object with fields, such as a user profile.

### 13. Caching patterns
**Q: Explain cache-aside step by step.**
The app reads the cache first; on a hit it returns the value. On a miss it reads the database, writes the result to the cache with a TTL, then returns it. Writes update the database and then delete (or update) the cache entry. Write-through writes to the cache and database together; write-back writes to the cache first and persists later (faster, riskier).

### 14. Cache invalidation and TTL
**Q: How do you keep the cache consistent with the database?**
Set a TTL so stale data eventually expires, delete or update the key whenever the database record changes, and accept short staleness where it is acceptable. For stronger consistency, invalidate in the same code path as the write or use change events.

### 15. Eviction policies
**Q: What happens when Redis runs out of memory?**
It depends on `maxmemory-policy`: `noeviction` returns errors on writes; `allkeys-lru` / `allkeys-lfu` evict the least recently or frequently used keys; `volatile-*` policies evict only keys with a TTL. For a cache, `allkeys-lru` is the usual choice.

### 16. Cache problems
**Q: How do you prevent a cache stampede?**
When a hot key expires, many requests hit the database at once. Prevent with a lock so one request rebuilds the value, randomised TTLs (jitter), refreshing before expiry, or serving slightly stale data while one request refreshes. Penetration (requests for keys that never exist) is handled by caching "not found" or a Bloom filter; avalanche (many keys expiring together) by jittering TTLs.

### 17. Persistence
**Q: Can Redis lose data? How do you reduce that risk?**
Yes: RDB snapshots can lose the changes since the last snapshot; AOF logs every write and can fsync every second (losing at most about a second) or on every write (slower). Use AOF (often with RDB), replicas, and treat Redis as a cache unless durability is configured.

### 18. Pub/Sub and streams
**Q: Redis Pub/Sub vs Kafka?**
Redis Pub/Sub is fire-and-forget: if a subscriber is offline it misses the message and nothing is stored. Kafka persists messages in a log with offsets, supports replay and consumer groups, and handles much larger volumes. Redis Streams sits in between, with persistence and consumer groups.

### 19. Rate limiting with Redis
**Q: Design a rate limiter for an API.**
Fixed window: `INCR rate:{user}:{minute}` with `EXPIRE` 60 s and reject above the limit; simple but allows bursts at window edges. Better: sliding window using a sorted set of timestamps, or a token bucket. Use a Lua script so check-and-update is atomic, and return `429` with `Retry-After`.

### 20. Distributed locks
**Q: How would you stop two workers doing the same job?**
Acquire a lock with `SET lock:job-id <unique-token> NX PX 30000`; only the holder proceeds, and release by deleting the key only if the token matches (use a Lua script). The TTL prevents a crashed worker from holding it forever. For strict correctness, add fencing tokens or make the job idempotent, because locks can expire mid-work.
