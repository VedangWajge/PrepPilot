# 7. System design and messaging

**Why they'll ask:** Jr roles get a lighter version: clarify requirements, sketch components, discuss trade-offs.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | The design framework | Requirements, estimates, API, data model, components, bottlenecks | How do you start a design question? |
| 2 | Back-of-envelope estimation | QPS, storage, bandwidth | Estimate storage for 10M users posting daily. |
| 3 | Scalability | Vertical vs horizontal | What breaks first as traffic grows? |
| 4 | Load balancing | Round robin, least connections, L4 vs L7 | What happens when a server behind the balancer dies? |
| 5 | Caching layers | Browser, CDN, application, database | Where would you cache and what is the invalidation plan? |
| 6 | CDNs | Edge caching of static content | When does a CDN help and when not? |
| 7 | Database scaling | Read replicas, partitioning, sharding | How do you scale a read-heavy vs a write-heavy system? |
| 8 | Consistency models | Strong, eventual | Where is eventual consistency acceptable? |
| 9 | CAP and PACELC | Trade-offs under partition | Pick CP or AP for a chat app and justify it. |
| 10 | Consistent hashing | Ring, virtual nodes | Why does it beat `hash % N` when servers change? |
| 11 | Message queues | Decoupling, buffering, retries | Why put a queue between services? |
| 12 | Kafka fundamentals | Topics, partitions, offsets, consumer groups | How does Kafka keep ordering? What is a consumer group? |
| 13 | Delivery guarantees | At-most, at-least, exactly-once | How do you make a consumer idempotent? |
| 14 | Pub/Sub vs queue | Fan-out vs work distribution | When use each? |
| 15 | Push notifications and real-time | WebSockets, SSE, long polling, FCM | How would you deliver a notification in real time? |
| 16 | Microservices vs monolith | Boundaries, coupling, operations cost | When is a monolith the right answer? |
| 17 | Resilience patterns | Timeouts, retries with backoff, circuit breaker | What is a retry storm? |
| 18 | Observability | Logs, metrics, traces, alerts | How do you debug a slow request across services? |
| 19 | Design: URL shortener | Hashing/ID generation, redirects, cache | Walk through the whole design. |
| 20 | Design: chat, feed or rate limiter | Fan-out, storage, ordering | Pick one and design it in 30 minutes. |

## Answers

### 1. The design framework
**Q: How do you start a design question?**
Clarify requirements first (functional features, scale, latency, consistency needs), state assumptions, estimate load, sketch the API and data model, draw a high-level diagram, then go deeper on the bottleneck and discuss trade-offs and failure cases. Do not start with technology names.

### 2. Back-of-envelope estimation
**Q: Estimate storage for 10M users posting daily.**
Say 10M posts/day x 1 KB of text and metadata = 10 GB/day, about 3.6 TB/year before replication (x3 if replicated). Average QPS: 10M / 86,400 is roughly 115 writes/s, peak maybe 3x. State the assumptions; the reasoning matters more than the exact number.

### 3. Scalability
**Q: What breaks first as traffic grows?**
Usually the database (connections, slow queries, write throughput), then single points of failure and the stateful app servers. Scale the stateless tier horizontally behind a load balancer, add caching, read replicas, and finally partition data.

### 4. Load balancing
**Q: What happens when a server behind the balancer dies?**
Health checks detect it and the balancer stops routing there; in-flight requests may fail and should be retried. L4 balancers route by IP and port (fast), L7 by HTTP content (path or header routing, TLS termination). Algorithms: round robin, least connections, consistent hashing for sticky routing.

### 5. Caching layers
**Q: Where would you cache and what is the invalidation plan?**
Browser cache and CDN for static assets, an application cache (Redis) for hot data and computed results, and the database's own buffer cache. Use TTLs plus explicit invalidation on writes, and decide per data type how stale it may be.

### 6. CDNs
**Q: When does a CDN help and when not?**
It helps for static, widely shared content (images, scripts, video) by serving it from an edge close to the user. It helps little for highly personalised or rapidly changing responses unless those can be cached briefly.

### 7. Database scaling
**Q: How do you scale a read-heavy vs a write-heavy system?**
Read-heavy: caching, read replicas, denormalised read models. Write-heavy: batching, queues to smooth spikes, partitioning (sharding) by a key, and append-friendly storage. Always optimise queries and indexes first.

### 8. Consistency models
**Q: Where is eventual consistency acceptable?**
Where slightly stale data is harmless: like counts, feeds, search indexes, analytics. Not acceptable for balances, inventory at checkout, or anything where a stale read causes wrong money or double booking.

### 9. CAP and PACELC
**Q: Pick CP or AP for a chat app and justify it.**
A chat app usually favours availability (AP): users should still send and receive messages during a partition, with messages reconciled later (ordering via per-conversation sequence numbers). PACELC adds that even without a partition you trade latency against consistency.

### 10. Consistent hashing
**Q: Why does it beat `hash % N` when servers change?**
With `hash % N`, changing N remaps almost every key. On a hash ring only the keys between the affected node and its neighbour move (about 1/N of the data). Virtual nodes spread load evenly.

### 11. Message queues
**Q: Why put a queue between services?**
It decouples producer and consumer (they can fail and scale independently), absorbs traffic spikes, enables retries, and lets slow work happen asynchronously. The cost is eventual consistency and operational complexity.

### 12. Kafka fundamentals
**Q: How does Kafka keep ordering?**
Ordering is guaranteed within a partition, not across a topic. Messages with the same key go to the same partition, so all events for one entity stay in order. Each partition is read by one consumer in a group.

**Q: What is a consumer group?**
A set of consumers sharing a topic's partitions so each message is processed by one member of the group; add consumers (up to the number of partitions) to scale. Different groups each get all messages. Consumers track progress with offsets.

### 13. Delivery guarantees
**Q: How do you make a consumer idempotent?**
Assume at-least-once delivery and design the handler so repeating a message has no extra effect: store processed message ids, use upserts or unique constraints, or make operations naturally idempotent (set a value instead of incrementing). Exactly-once is mostly idempotence plus transactions.

### 14. Pub/Sub vs queue
**Q: When use each?**
A work queue distributes tasks so each task is handled by one worker (image processing). Pub/Sub broadcasts an event to many independent subscribers (order placed: email, inventory and analytics each react).

### 15. Push notifications and real-time
**Q: How would you deliver a notification in real time?**
For connected web clients use WebSockets (two-way) or Server-Sent Events (server to client); long polling is the fallback. For offline or mobile users use a push service such as FCM or APNs. Persist notifications so users can fetch missed ones, and fan out through a queue.

### 16. Microservices vs monolith
**Q: When is a monolith the right answer?**
For small teams, early products and unclear domain boundaries: it is simpler to build, deploy, debug and keep consistent. Microservices add network failures, distributed transactions and operational overhead; split out a service when a part needs independent scaling or team ownership.

### 17. Resilience patterns
**Q: What is a retry storm?**
When many clients retry a struggling service at once, they multiply its load and keep it down. Use timeouts, exponential backoff with jitter, retry limits, circuit breakers (stop calling a failing service for a while) and load shedding.

### 18. Observability
**Q: How do you debug a slow request across services?**
Use a correlation or trace id passed through every service, distributed tracing to see time per hop, metrics (latency percentiles, error rate, saturation) to spot where it degrades, and structured logs searchable by the id.

### 19. Design: URL shortener
**Q: Walk through the whole design.**
Requirements: create short links, redirect fast, high read-to-write ratio. API: `POST /shorten`, `GET /{code}` returning 301/302. Generate codes by base62-encoding a unique id (counter or distributed id generator) or hashing and checking collisions. Store `code -> long_url` in a key-value or SQL store; cache hot codes in Redis; add a CDN or cache for redirects, rate limiting, expiry, and analytics via an async queue. Scale reads with replicas and cache, shard by code.

### 20. Design: chat, feed or rate limiter
**Q: Pick one and design it in 30 minutes.**
Example, a rate limiter: define the rule (N requests per user per window), place it at the gateway, count in Redis with atomic operations (token bucket or sliding window), return 429 with `Retry-After`, handle Redis failure (fail open or closed), and scale with sharding by user id. For a feed: fan-out-on-write for most users, fan-out-on-read for celebrities, a cache of precomputed timelines. For chat: WebSocket gateways, a message queue, per-conversation ordering, delivery and read receipts, and offline push.
