# 4. Mesdo: Node.js/Express APIs, Socket.IO, MongoDB indexing, RBAC

**Why they'll ask:** Tests whether you understand the Node runtime as well as Express routes, and gives an easy opening for a question on the event loop.

**Have ready before the interview:** what the memory problem with Socket.IO was and how you fixed it, a pagination example, and the RBAC permission model.

| # | Topic | Expected questions |
|---|---|---|
| 1 | Node.js event loop | Explain the event loop phases. Why is Node good for I/O and bad for CPU-heavy work? |
| 2 | Async patterns | Callbacks vs. Promises vs. async/await. How do you handle errors in async Express handlers? |
| 3 | Express middleware | What is middleware? What order do `app.use` handlers run in? Write a logging middleware. |
| 4 | REST API design | Design the endpoints for "connections" (send/accept/reject/list). Status codes for each. |
| 5 | Feed module design | How did you build the feed? Fan-out-on-write vs. fan-out-on-read. Sorting by recency. |
| 6 | Pagination | Offset vs. cursor pagination: why is offset slow on large collections? Implement cursor pagination on `_id` or `createdAt`. |
| 7 | MongoDB indexing | Which indexes did you add? Compound index on `{userId, createdAt}`, the ESR rule. Cost of too many indexes. |
| 8 | Mongoose projection & lean | How did projection shrink the payload? What does `.lean()` do and why is it faster? |
| 9 | populate vs. $lookup | How does Mongoose `populate` work under the hood? When is `$lookup` better? |
| 10 | Socket.IO fundamentals | How does Socket.IO differ from raw WebSockets? Rooms, namespaces, fallbacks. |
| 11 | Socket memory leak fix | What was causing the memory growth? Listeners not removed on disconnect? Stale maps of user→socket? |
| 12 | Connection lifecycle | Handling connect, disconnect and reconnect; heartbeats or ping timeouts; cleaning up per-socket state. |
| 13 | Scaling Socket.IO | Two Node instances: how do users on different servers message each other? Redis adapter, sticky sessions. |
| 14 | RBAC design | How did you model roles and permissions (Super Admin, HR, Analyst)? Where is the check enforced? |
| 15 | RBAC vs. ABAC | When is role-based access not enough? Example of an attribute-based rule. |
| 16 | Email invites | How do invite links work? Token generation, expiry, single use, preventing enumeration. |
| 17 | Input validation | How do you validate request bodies (Joi/Zod/express-validator)? Why never trust the client? |
| 18 | Error handling | Centralised error middleware; consistent error response shape; not leaking stack traces. |
| 19 | Remote work | How did you collaborate remotely? Code review, PR flow, unblocking yourself. |
| 20 | Measuring memory | How did you confirm memory dropped? `process.memoryUsage()`, heap snapshots, Chrome DevTools. |

## Likely live-coding twist
"Write an Express route `GET /feed?cursor=...&limit=20` that returns the next page and the next cursor." Practise it on paper once.
