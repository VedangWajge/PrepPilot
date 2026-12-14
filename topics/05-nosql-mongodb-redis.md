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
