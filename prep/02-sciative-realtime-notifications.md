# 2. Sciative: event-driven real-time notifications (FCM, Service Workers, Kafka)

**Why they'll ask:** "Designed and deployed" plus "event-driven" invites a mini system design question: draw the flow from event to device.

**Have ready before the interview:** a box diagram (event source → Kafka/queue → notification worker → FCM → Android / web Service Worker), and how you handled failures.

| # | Topic | Expected questions |
|---|---|---|
| 1 | End-to-end architecture | Draw the flow from a business event to a notification on a user's screen. Which component owns what? |
| 2 | Event-driven vs. request-driven | Why event-driven here? What do you gain and what gets harder (debugging, ordering)? |
| 3 | Apache Kafka basics | Topic, partition, offset, consumer group: explain each. How does Kafka differ from RabbitMQ? |
| 4 | Kafka ordering & keys | How is ordering guaranteed? Why choose a message key such as user_id or tenant_id? |
| 5 | Delivery semantics | At-most-once, at-least-once, exactly-once: which did you get? How do you dedupe on the consumer side? |
| 6 | Consumer failures | Consumer crashes after sending the push but before committing the offset: what happens? Retry topics / dead-letter queue. |
| 7 | Firebase Cloud Messaging | How does FCM deliver to Android vs. web? What is an FCM registration token? |
| 8 | Notification vs. data messages | Difference between FCM notification and data payloads; how each behaves when the app is backgrounded. |
| 9 | Token lifecycle | Where do you store device tokens? How do you handle token refresh and remove invalid or unregistered tokens? |
| 10 | Service Workers | What is a Service Worker? Its lifecycle (install, activate, fetch). Why does web push need one? |
| 11 | Web Push permissions | How do you ask for notification permission without annoying users? What happens on "denied"? |
| 12 | VAPID keys | What are VAPID keys and why does web push require them? |
| 13 | Multi-device fan-out | One user, 3 devices: how do you send to all? Topics vs. multicast vs. per-token sends. |
| 14 | Rate limiting & batching | FCM quotas; how would you send 100k notifications without being throttled? |
| 15 | Business-critical delivery | How do you know a critical alert actually reached someone? Delivery receipts, fallback to email/SMS. |
| 16 | Push vs. WebSockets vs. polling | When would you use Socket.IO instead of push? Compare latency, battery use, and behaviour when the app is closed. |
| 17 | Security | How do you stop one tenant's notifications from reaching another tenant's users? Where are server credentials kept? |
| 18 | Testing notifications | How did you test across Android, Chrome and Firefox? How do you test Service Worker code? |
| 19 | Monitoring | Which metrics would you track (sent, failed, invalid tokens, consumer lag)? |
| 20 | Scaling to 10x | What breaks first at 10x users? Partitions, worker count, FCM batching. |

## One-line pitch
"Business events are published to a queue; a notification worker consumes them, looks up each user's device tokens, and sends through FCM. Android already had this, and I extended it to web with a Service Worker that receives the push and shows it even when the tab is closed."

> Be honest about which parts you owned (for example the web Service Worker and the backend workflow) and which existed already (for example the Kafka cluster).
