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
