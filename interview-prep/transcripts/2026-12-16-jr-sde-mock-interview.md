# Mock technical interview: Junior Software Development Engineer (SDE-1)

**Company:** Nimbus Labs (fictional)  
**Role:** Junior Software Development Engineer (SDE-1)  
**When:** Wednesday 16 Dec 2026, 11:00-12:15 IST  
**Format:** Video call + shared code editor

**Rounds**
- 1. Introductions (5 min)
- 2. Resume deep-dive: Sciative work (15 min)
- 3. Coding: one medium DSA problem, talk through approach, write code, complexity (20 min)
- 4. CS fundamentals: DBMS/indexing, Node.js or Python runtime, caching (10 min)
- 5. Mini system design tied to the candidate's experience (15 min)
- 6. Behavioural (5 min)
- 7. Candidate's questions and close (5 min)

**Interviewer:** Ananya Iyer, Senior Software Engineer (SDE-3), Backend Platform  
**Candidate:** Vedang Wajge, Junior SDE, Sciative Solutions

> How this transcript was made: Claude played both agents using the system prompts in `interview_sim/personas.py`. Run `python -m interview_sim` to have the two agents hold a fresh interview through the API. Where Vedang gives details the resume doesn't contain (table names, timings per phase), they are **plausible placeholders**: replace them with your real numbers before a real interview.

---

## Round 1: Introductions

**Ananya Iyer:**

Hi Vedang, good morning! I'm Ananya, I'm a senior engineer on the backend platform team here at Nimbus. Can you hear me okay? Great. So, the plan for the next hour or so: quick intros, then I'll dig into some of your work at Sciative, we'll do a coding problem in the shared editor, a few fundamentals questions, a small design discussion, and I'll keep time at the end for your questions. Sound good?

To start, tell me a bit about yourself: your background and what you're working on right now.

**Vedang Wajge:**

Good morning, Ananya, I can hear you clearly. Thanks for having me.

I'm Vedang. I graduated this year in Information Technology from VESIT, Mumbai, with a CGPA of 9.09. Since June I've been working as a Junior SDE at Sciative Solutions, mostly on the backend in Python: Django, FastAPI, MongoDB, MySQL on RDS, and Redis.

At Sciative I've worked on three main things. First, performance: I re-architected an audit reporting service that took about 25 minutes per run and got it to about 7. Second, I extended our push notification system from Android to the web using Firebase Cloud Messaging and Service Workers. Third, I extended our multi-tenant reporting from 30/60-day to 90-day windows and automated a Redis–MongoDB sync for seat allocations that used to be done by hand.

Before that I did two backend internships: at Mesdo on Node.js and Socket.IO, and at XIRCLS on Django integrations with Shopify, Zoho and Meta Lead Ads. Outside work I've solved 250+ LeetCode problems, and I built RV Foods, a small e-commerce site that real customers order from.

I'm looking for a role where I can go deeper on backend and distributed systems, which is why this platform team interests me.

---

## Round 2: Resume deep-dive

**Ananya Iyer:**

Nice, that's a good overview. Let's start with the 25-to-7-minute one, since that's a big number. Walk me through it: what did the service do, and how did you figure out *where* the 25 minutes were going?

**Vedang Wajge:**

Sure. The service generates audit reports for internal teams. For each team it pulls transactional data from MySQL on RDS, configuration and event data from MongoDB, and some raw files from S3, joins them, computes the audit metrics, and produces a report.

When I picked it up, nobody actually knew where the time went, so the first thing I did was add timing logs around each phase and run it against a production-sized dataset. I also ran it once under `cProfile` to see function-level hotspots.

Three things stood out. First, connection setup: the code opened a new MongoDB client and a new MySQL connection inside the per-team loop, and in a couple of places per query. With TLS to RDS and Atlas, that handshake cost added up to several minutes over a full run. Second, repeated lookups: every team's processing fetched the same reference data, like configuration documents and mapping tables, again and again. Third, a few queries were effectively N+1: for each record we did another lookup, and one MongoDB query was doing a collection scan because the filter didn't match any index.

**Ananya Iyer:**

Okay. And what did you change for each of those?

**Vedang Wajge:**

For connections, I made one `MongoClient` and one pooled MySQL connection per process and reused them everywhere. `MongoClient` is thread-safe and already pools connections internally, so creating it once is the intended usage anyway.

For the repeated lookups, I loaded the reference data once at the start of the run into in-memory dictionaries keyed by ID. It's small (a few MB) and it doesn't change during a run, so caching it for the run's lifetime was safe. I deliberately didn't put it in Redis, because there was no need to share it across processes.

For the queries, I replaced the per-record lookups with batched ones, an `IN` clause on the SQL side and `$in` on Mongo, added projections so we only fetched the fields we used, and added a compound index on the Mongo collection that matched the filter, tenant/team first and then the date range. Using `explain`, that query went from a COLLSCAN to an IXSCAN.

Then on top of the speed work, I automated the team-wise generation and distribution, so it runs on a schedule and each team gets its own report without anyone triggering it.

**Ananya Iyer:**

Got it. So, two follow-ups. One, how did you make sure the numbers in the new reports were still *correct*? Two, of the 18 minutes you saved, which change was the biggest?

**Vedang Wajge:**

For correctness, I ran the old and new versions on the same input snapshot and diffed the outputs per team. They had to match exactly before I shipped. I found one mismatch during that: the old code de-duplicated records in a slightly different order, and that changed one count. I matched the old behaviour first and raised it separately with my lead, rather than silently "fixing" it inside a performance change.

For the biggest win, batching the N+1 lookups together with the index was the largest, roughly half the savings. Connection reuse was next, and caching the reference data was the smallest, but it was also the easiest.

**Ananya Iyer:**

That's a good instinct, keeping behaviour changes out of a performance PR. Let's switch to the Redis/MongoDB seat-allocation sync. What's the source of truth, and what happens if a write to Mongo succeeds but the Redis update fails?

**Vedang Wajge:**

MongoDB is the source of truth. Redis holds a fast read copy of seat allocations per tenant, because the application checks it on hot paths.

The write path writes to Mongo first and then updates Redis. You're right that these two writes aren't atomic, so if the Redis update fails, or the process dies in between, Redis is stale. Before my change, the team fixed drift manually when someone noticed.

What I built is a sync job that treats Mongo as truth: it reads the current allocations per tenant from Mongo, compares them with Redis, and rewrites any keys that differ. It's idempotent, so running it twice is harmless. It runs on a schedule and can also be triggered after bulk changes. That's what replaced the manual process.

**Ananya Iyer:**

And between a failed write and the next sync run, there's a window where Redis is wrong. Is that acceptable? What would you do if it weren't?

**Vedang Wajge:**

For our use case it's acceptable, because the critical checks fall back to Mongo, and the window is short. If it weren't acceptable, I see a few options. One is to invalidate instead of update: delete the Redis key on write, so the next read misses and repopulates from Mongo. A failed delete is still a problem, but a short TTL caps how long anything can stay stale. A stronger option is the outbox pattern, or reading MongoDB change streams: you write only to Mongo, and a separate consumer applies every change to Redis with retries, so you never do a dual write in the request path. I think change streams would be the cleanest here, since we're already on MongoDB.

**Ananya Iyer:**

Good. Okay, let's move to coding.

---

## Round 3: Coding

**Ananya Iyer:**

*pastes a problem into the shared editor*

Here's the problem. Design a data structure for a **Least Recently Used (LRU) cache** with a fixed capacity. It should support:

- `get(key)`: return the value if the key exists, else `-1`. Accessing a key makes it most recently used.
- `put(key, value)`: insert or update the key. If the cache exceeds capacity, evict the least recently used key.

Both operations should run in **O(1)** average time. Take a minute to think, and talk me through your approach before you code.

**Vedang Wajge:**

Sure. Let me clarify a couple of things first. Keys and values are integers? And capacity is at least 1? And does `put` on an existing key count as "use", so it moves to most recent?

**Ananya Iyer:**

Yes, integers, capacity ≥ 1, and yes, updating a key makes it most recently used.

**Vedang Wajge:**

Okay. The brute-force idea is to keep a list ordered by recency: `get` finds the key and moves it to the end, and eviction pops the front. But finding and removing from the middle of a list is O(n).

To get O(1), I need two things. One is O(1) lookup by key, which means a hashmap. The other is O(1) "move this item to most recent" and "remove the least recent", which means a doubly linked list, because given a node I can unlink it in O(1) without searching for it.

So the hashmap maps a key to its node in the list. The list is ordered from least recent at the head to most recent at the tail. I'll use dummy head and tail sentinel nodes so I never have to special-case an empty list.

- `get`: look up the node; if it's missing return -1; otherwise unlink it, append it at the tail, and return its value.
- `put`: if the key exists, update the value and move it to the tail. Otherwise create a node, add it to the map, and append it at the tail. If the size exceeds capacity, remove `head.next`, which is the least recent, from both the list and the map.

In Python I could just use `OrderedDict` with `move_to_end` and `popitem(last=False)`, but I assume you want to see the underlying structure?

**Ananya Iyer:**

Yes, please implement it without `OrderedDict`. You can mention it at the end.

**Vedang Wajge:**

```python
class Node:
    __slots__ = ("key", "val", "prev", "next")

    def __init__(self, key: int = 0, val: int = 0):
        self.key = key
        self.val = val
        self.prev: "Node | None" = None
        self.next: "Node | None" = None


class LRUCache:
    def __init__(self, capacity: int):
        self.capacity = capacity
        self.map: dict[int, Node] = {}
        # Sentinels: head.next is least recently used, tail.prev is most recently used.
        self.head = Node()
        self.tail = Node()
        self.head.next = self.tail
        self.tail.prev = self.head

    def _unlink(self, node: Node) -> None:
        node.prev.next = node.next
        node.next.prev = node.prev

    def _append(self, node: Node) -> None:
        last = self.tail.prev
        last.next = node
        node.prev = last
        node.next = self.tail
        self.tail.prev = node

    def get(self, key: int) -> int:
        node = self.map.get(key)
        if node is None:
            return -1
        self._unlink(node)
        self._append(node)
        return node.val

    def put(self, key: int, value: int) -> None:
        node = self.map.get(key)
        if node is not None:
            node.val = value
            self._unlink(node)
            self._append(node)
            return
        node = Node(key, value)
        self.map[key] = node
        self._append(node)
        if len(self.map) > self.capacity:
            lru = self.head.next
            self._unlink(lru)
            del self.map[lru.key]
```

Let me dry-run it with capacity 2:

- `put(1,1)` → list: [1]. `put(2,2)` → [1, 2].
- `get(1)` → returns 1, moves 1 to the tail → [2, 1].
- `put(3,3)` → [2, 1, 3]; the size is 3 > 2, so I evict `head.next`, which is 2 → [1, 3].
- `get(2)` → -1, correct, since it was evicted.
- `put(1, 10)` → updates the value and moves 1 to the tail → [3, 1].

That's also why the node stores the key: when I evict from the list, I need the key to delete it from the map.

Complexity: `get` and `put` are O(1) average, because of the hashmap lookup plus constant pointer updates. Space is O(capacity).

**Ananya Iyer:**

Nice, that's clean. The sentinels and storing the key in the node are exactly what I was looking for. Couple of follow-ups. One: this is used by a web server with multiple threads. What breaks?

**Vedang Wajge:**

The operations aren't atomic. If two threads call `put` at the same time, they could both modify `tail.prev` and corrupt the links, or both see the size over capacity and double-evict. In Python the GIL makes individual bytecodes atomic, but not my multi-step pointer updates.

The simplest fix is a `threading.Lock` around the body of `get` and `put`. Note that `get` also mutates the list, so a read-write lock doesn't help much here; both operations are writes from the list's point of view. If lock contention became a problem, I'd shard the cache: N independent LRU caches, each with its own lock, choosing the shard by `hash(key) % N`. That's roughly what production caches do.

**Ananya Iyer:**

Good. And if I wanted entries to also expire after a TTL, what's the smallest change?

**Vedang Wajge:**

Store an `expires_at` timestamp in each node. On `get`, if `now > expires_at`, treat it as a miss: unlink it, delete it from the map, and return -1. That's lazy expiry. It means expired items can still take up space until they're accessed or evicted, so if memory mattered I'd add a periodic sweep. That's similar to what Redis does: lazy expiry plus active sampling.

---

## Round 4: CS fundamentals

**Ananya Iyer:**

Great, let's do some quick fundamentals. You mentioned adding a compound index on tenant/team and then date. Why that order? Would `(date, team)` have worked just as well?

**Vedang Wajge:**

Not as well for that query. The query is "equality on team, range on date". With `(team, date)`, the index first narrows to that team's entries, and within them the dates are already sorted, so the range is one contiguous scan.

With `(date, team)`, the range on date comes first, so the database scans every entry in that date range across *all* teams and filters by team as it goes. That's many more index keys examined.

The general rule, which MongoDB calls ESR, is Equality fields first, then Sort, then Range. It's the same idea as the leftmost-prefix rule for composite B-tree indexes in MySQL.

**Ananya Iyer:**

Good. Isolation levels: a transaction reads the same row twice and gets different values. What's that called, and what's the lowest isolation level that prevents it?

**Vedang Wajge:**

That's a non-repeatable read. Read Committed doesn't prevent it, because another transaction can commit an update between my two reads. Repeatable Read is the lowest level that prevents it. And MySQL InnoDB's default *is* Repeatable Read, using MVCC snapshots. Phantom reads, where new rows appear in a range, are formally only prevented by Serializable, though InnoDB's next-key locks prevent most phantoms even at Repeatable Read.

**Ananya Iyer:**

Okay. Last one here. You've worked in both Node and Python. In Node, someone puts a 2-second synchronous JSON parse of a huge file inside an Express handler. What happens to the other requests?

**Vedang Wajge:**

They all stall for those 2 seconds. Node runs JavaScript on a single thread with an event loop, so while that synchronous parse runs, the loop can't pick up any other callbacks: no new requests, no responses for I/O that already finished, nothing. Latency spikes for every user, not just the one who sent that request.

To fix it: stream-parse the file, move the work to a `worker_thread`, or better, avoid doing it on the request path at all, for example by preprocessing it in a background job. In Python with something like FastAPI it's the same kind of problem if you do blocking work inside an `async def` endpoint; there you'd use a plain `def` endpoint, which runs in a threadpool, or offload the work.

---

## Round 5: Mini system design

**Ananya Iyer:**

Let's do a small design, related to your notification work. Design a notification service for our product: internal services want to send a user a notification ("your report is ready", "payment failed"), and it should reach the user's Android app and web browser. Assume about 2 million users and peaks of a few thousand notifications per second. Start with requirements.

**Vedang Wajge:**

Okay. Let me list requirements and confirm them with you.

Functional:
1. Internal services can send a notification to a user, or a list of users, with a type, title, body and maybe a deep link.
2. Delivery to every registered device: Android and web.
3. Users can register and unregister devices, and opt out of certain notification types.
4. Some types are critical, like "payment failed", and must not be lost.

Non-functional: peaks of a few thousand sends per second, near-real-time (a few seconds is fine), at-least-once delivery with deduplication, and isolation between tenants if it's multi-tenant.

Out of scope for now: email/SMS channels, rich templates, and analytics dashboards. Is that okay?

**Ananya Iyer:**

That's fine. Go ahead with the high-level design.

**Vedang Wajge:**

*sketches in the editor*

```
 Producer services ──POST /notifications──▶ Notification API
                                              │ validate, assign notification_id,
                                              │ check user preferences
                                              ▼
                                        Kafka topic: notifications
                                        (key = user_id → per-user ordering)
                                              │
                                     Sender workers (consumer group)
                                       │ look up device tokens
                                       │ call FCM (Android + Web)
                                       ▼
                              FCM ──▶ Android app / browser Service Worker
                                       │
                        failures ─▶ retry topic (backoff) ─▶ dead-letter topic
```

**API:** `POST /v1/notifications` with `{idempotency_key, user_ids[], type, title, body, link, priority}`. It returns `202 Accepted` with a notification_id. It's asynchronous, because the producer shouldn't wait for FCM.

**Data model:**
- `devices(user_id, device_id, platform, fcm_token, updated_at, active)`: one user has many devices.
- `preferences(user_id, type, enabled)`.
- `notifications(notification_id, user_id, type, payload, status, created_at)` for history and debugging.

**Flow:** The API validates the request, drops users who opted out, writes the notification record, and publishes to Kafka keyed by user_id. Sender workers in a consumer group read from it, load the user's active device tokens (cached in Redis, since this is a very hot read), and send through FCM. FCM handles both Android and web. On the web side, the Service Worker receives the push and shows it even when the tab is closed. That's exactly the piece I built at Sciative.

**Ananya Iyer:**

What happens when FCM is slow or returns errors? And how do you avoid duplicate notifications?

**Vedang Wajge:**

I'd split errors into two kinds.

- **Permanent token errors** (FCM says the token is unregistered or invalid): mark that device inactive and don't retry. Otherwise dead tokens pile up and waste sends.
- **Transient errors** (timeouts, 5xx, rate limiting): retry with exponential backoff plus jitter. Rather than blocking the main partition, I'd publish the message to a retry topic with a delay, and after N attempts move it to a dead-letter topic and raise an alert. For critical types, the alert or a fallback channel matters more than for informational ones.

For duplicates: Kafka with this setup is at-least-once. If a worker sends to FCM and crashes before committing the offset, another worker will reprocess the message. To avoid sending twice, the worker does a `SET NX` in Redis on `notification_id:device_id` with a TTL before sending, and skips if it already exists. Producers also send an `idempotency_key`, so a retried API call doesn't create a second notification. It's not perfect exactly-once, because a crash between the FCM call and the Redis write can still duplicate, but that's rare, and a duplicate "report ready" is acceptable.

**Ananya Iyer:**

How do you scale this to the peak, and what breaks first?

**Vedang Wajge:**

The API is stateless, so it scales horizontally behind a load balancer. Throughput mostly depends on the number of partitions and workers: Kafka parallelism is capped by the partition count, so I'd provision, say, 32 partitions and scale the workers up to that. Each worker sends to FCM concurrently, using async I/O or a thread pool, since it's I/O-bound.

What breaks first is probably the FCM quota, or the device-token lookups if they hit the database directly. That's why the tokens are cached in Redis, and the workers have a client-side rate limiter so we degrade smoothly instead of getting throttled. For broadcasts, like "all users of tenant X", I wouldn't fan out 2 million messages through the API. I'd use FCM topics, or a separate batch fan-out job.

For monitoring I'd track consumer lag, send success rate, invalid-token rate, and end-to-end latency from the API call to the FCM acknowledgement.

**Ananya Iyer:**

Good, that's a solid design for this level. I like that you separated permanent and transient errors.

---

## Round 6: Behavioural

**Ananya Iyer:**

A couple of quick behavioural questions. You joined Sciative in June, and here you are interviewing in December. Why move so soon?

**Vedang Wajge:**

That's fair to ask. I've learned a lot at Sciative and I'm proud of what I shipped there, and I'm not running away from anything. What I've realised over these six months is that the part of the work I enjoy most is the infrastructure side: queues, caching, making systems faster and more reliable. At Sciative that's a slice of my role; a lot of my time goes to feature work on reporting. A backend platform team like yours is exactly that infrastructure work full time, so it's a deliberate move toward the kind of engineer I want to become, not just a change of company.

**Ananya Iyer:**

Okay. Tell me about a time something you shipped broke in production.

**Vedang Wajge:**

At Sciative, after I extended reporting to 90 days, one tenant's Month 3 numbers looked off the next morning. Their account manager flagged that Month 3 was lower than expected.

I reproduced it with that tenant's data and found that my bucketing used server time in UTC, while that tenant's day boundaries were in IST. Records just after midnight IST were landing in the previous day, and at the month boundary that shifted records into the wrong month.

I pushed a fix the same day that converts to the tenant's timezone before bucketing, and I added test cases right at the boundaries: 23:59 and 00:01 IST on the last day of a month. I also wrote a short note for the team, because the same pattern existed in older 30/60-day code. The lesson for me was that any time-bucketing code needs explicit timezone handling and boundary tests from day one, not after a customer notices.

**Ananya Iyer:**

That's a good story. Honest, and you fixed the class of bug, not just the instance.

---

## Round 7: Candidate's questions and close

**Ananya Iyer:**

We're nearly at time. What questions do you have for me?

**Vedang Wajge:**

Thank you. I have a few.

1. What does the backend platform team own today, and what would a new SDE-1 realistically own in their first three months?
2. How does the team handle on-call and incidents, and how are junior engineers brought into on-call?
3. You've seen many juniors join: what separates the ones who grow fastest on your team?

**Ananya Iyer:**

Great questions. Quickly: we own the shared messaging layer (Kafka and our internal event bus), the caching layer, and a couple of internal APIs other teams build on. A new SDE-1 usually starts with a well-scoped service, often something like the notification fan-out you just designed, honestly, plus improving our observability.

On-call: there's a weekly rotation; juniors shadow for a month first, with a senior as primary, and we have runbooks for most alerts.

And the ones who grow fastest? Honestly, the ones who do what you did with that timezone bug: they ask "where else could this happen?" and write it down. Curiosity plus follow-through.

That's all from my side. Thank you, Vedang, I enjoyed this. The recruiter will get back to you within the week with next steps. Have a good day!

**Vedang Wajge:**

Thank you, Ananya, I really enjoyed the discussion, especially the design part. Have a great day!

---

## Interviewer debrief (Ananya's scorecard)

| Area | Rating (1–4) | Notes |
|---|---|---|
| Communication | 4 | Structured; clarifies before solving; good STAR stories. |
| Resume depth | 4 | Could break the 72% claim down by cause and explain how he checked correctness. Understood the dual-write risk. |
| Coding (LRU cache) | 4 | Optimal on the first attempt, clean code, sentinels, dry run, thread-safety and TTL follow-ups handled. |
| CS fundamentals | 3.5 | Indexing and isolation solid; event-loop answer strong. Could go deeper on InnoDB locking. |
| System design | 3 | Strong for SDE-1: queue, idempotency, error classes, scaling. Missed capacity numbers and priority lanes for critical messages. |
| Behavioural | 3.5 | Good answer on leaving early; good production-bug story. |

**Recommendation:** Hire (SDE-1).

**Things to tighten before a real interview**
1. Know your *real* per-phase timings for the 25 → 7 min story; the ones above are placeholders.
2. In system design, say back-of-envelope numbers out loud (QPS, payload size, storage per day).
3. Mention separate high-priority queues/partitions for critical notifications, so a flood of low-priority messages can't delay them.
4. Have a 1-line answer ready for "why Kafka and not SQS/RabbitMQ".
