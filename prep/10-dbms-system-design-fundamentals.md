# 10. DBMS, SQL and system design fundamentals (Redis, Kafka, scalability)

**Why they'll ask:** Your skills line says "Query Optimization, Indexing, Multi-tenant Architecture, Redis, Kafka", so a Jr SDE gets a light system design or DBMS round to check that those words are backed by understanding.

**Have ready before the interview:** 5 SQL queries written by hand, the ACID/isolation table, and one design (a URL shortener or notification system) you can draw in 15 minutes.

| # | Topic | Expected questions |
|---|---|---|
| 1 | SQL joins | INNER / LEFT / RIGHT / FULL / self join. Write "employees earning more than their manager". |
| 2 | GROUP BY & window functions | Nth highest salary (DENSE_RANK); running totals; GROUP BY vs. PARTITION BY. |
| 3 | Indexes | B-tree index internals; clustered vs. non-clustered; when does an index NOT get used? |
| 4 | Normalisation | 1NF, 2NF, 3NF, BCNF with examples. When do you denormalise on purpose? |
| 5 | ACID | Explain each letter with a bank-transfer example. |
| 6 | Isolation levels | Dirty read, non-repeatable read, phantom read; which isolation level prevents which. |
| 7 | Transactions & locking | Optimistic vs. pessimistic locking; deadlocks and how to avoid them. |
| 8 | SQL vs. NoSQL | When MongoDB, when MySQL? You used both at Sciative: why both? |
| 9 | MongoDB data modelling | Embedding vs. referencing; the 16 MB document limit; schema design for a feed. |
| 10 | CAP theorem | Explain CAP. Where do MongoDB and Redis sit? PACELC (bonus). |
| 11 | Replication & sharding | Leader–follower replication; read replicas; shard keys and hot partitions. |
| 12 | Caching strategies | Cache-aside, write-through, TTLs; cache stampede and how to prevent it. |
| 13 | Redis deep-dive | Why is single-threaded Redis so fast? Data structures; pub/sub; distributed locks. |
| 14 | Message queues | Why use a queue? Kafka vs. RabbitMQ vs. SQS; back-pressure; dead-letter queues. |
| 15 | Load balancing | L4 vs. L7; round robin vs. least connections; health checks; sticky sessions. |
| 16 | Horizontal vs. vertical scaling | Stateless services; where does session state go? |
| 17 | API design | REST principles, idempotent methods (PUT vs. POST), versioning, pagination, rate limiting. |
| 18 | Networking basics | What happens when you type a URL in the browser (DNS, TCP, TLS, HTTP)? HTTP/1.1 vs. HTTP/2. |
| 19 | OS basics | Process vs. thread; context switching; deadlock conditions; virtual memory and paging. |
| 20 | Mini system design | Design a URL shortener, a notification service, or a rate limiter: requirements, API, data model, scaling. |

## Five SQL queries to write by hand
1. Second highest salary (handle no-second-row → NULL).
2. Department-wise top 3 earners (DENSE_RANK + PARTITION BY).
3. Customers who never ordered (LEFT JOIN … IS NULL / NOT EXISTS).
4. Duplicate emails (GROUP BY HAVING COUNT > 1).
5. 7-day rolling average of daily revenue (window frame).
