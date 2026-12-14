# 6. Backend, APIs and security

**Why they'll ask:** Core of a Jr SDE backend role: how a request travels, how APIs are designed, how they are secured.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | HTTP basics | Methods, status codes, headers, statelessness | GET vs POST vs PUT vs PATCH? 401 vs 403? |
| 2 | REST principles | Resources, nouns in URLs, idempotency | What makes an API RESTful? Which methods are idempotent? |
| 3 | API design | Versioning, naming, error format | How would you design the endpoints for a todo app? |
| 4 | Pagination, filtering, sorting | Offset vs cursor | Why prefer cursor pagination for large feeds? |
| 5 | Idempotency and retries | Idempotency keys, safe retries | How do you stop a payment being charged twice? |
| 6 | Authentication vs authorisation | Who you are vs what you can do | Explain with an example. |
| 7 | Sessions vs JWT | Server state vs signed tokens | Trade-offs? How do you revoke a JWT? |
| 8 | OAuth 2.0 and OpenID Connect | Authorization code flow, scopes | Explain "Login with Google" step by step. |
| 9 | Password storage | Salting, bcrypt/argon2 | Why not SHA-256 alone? What is a salt? |
| 10 | RBAC | Roles and permissions, middleware | How would you implement role checks in an API? |
| 11 | Common attacks | SQL injection, XSS, CSRF | How do you prevent each? |
| 12 | CORS and cookies | Same-origin policy, `HttpOnly`, `SameSite` | Why does CORS exist? What does a preflight request do? |
| 13 | HTTPS and TLS | Handshake, certificates | What happens when you type `https://...`? |
| 14 | Rate limiting and throttling | Token bucket, fixed window | Where would you put a rate limiter? |
| 15 | Validation and error handling | Schemas, consistent error bodies | Where do you validate: client, API or database? |
| 16 | Middleware and request lifecycle | Chain of handlers | Explain Express middleware or Django middleware order. |
| 17 | Node.js internals | Event loop, non-blocking I/O, libuv | Why is Node good for I/O but bad for CPU-heavy work? |
| 18 | Django and DRF | MVT, ORM, serializers, viewsets | Serializer vs model? What does `select_related` fix? |
| 19 | FastAPI and async APIs | Pydantic, dependency injection | Sync vs async endpoints? Why use Pydantic models? |
| 20 | Webhooks and background jobs | Signature verification, queues, retries | How do you handle a webhook that arrives twice? |
