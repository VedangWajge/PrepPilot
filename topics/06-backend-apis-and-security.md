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

## Answers

### 1. HTTP basics
**Q: GET vs POST vs PUT vs PATCH?**
GET reads and must not change data. POST creates a resource or triggers an action. PUT replaces a resource entirely (idempotent). PATCH changes part of a resource.

**Q: 401 vs 403?**
401 Unauthorized: you are not authenticated (missing or bad credentials). 403 Forbidden: you are authenticated but not allowed to do this. Also know 200, 201, 204, 400, 404, 409, 429, 500.

### 2. REST principles
**Q: What makes an API RESTful?**
Resources identified by URLs (`/users/42`), standard HTTP methods for actions, stateless requests (each carries what the server needs), representations such as JSON, and correct status codes. Use nouns in paths, not verbs.

**Q: Which methods are idempotent?**
GET, PUT, DELETE (and HEAD, OPTIONS) are idempotent: repeating the call leaves the same server state. POST is not; PATCH may or may not be.

### 3. API design
**Q: How would you design the endpoints for a todo app?**
`GET /todos`, `POST /todos`, `GET /todos/{id}`, `PATCH /todos/{id}`, `DELETE /todos/{id}`, with query parameters for filtering (`?done=false&page=2`), JSON bodies, `201` with the created resource, `404` when missing, and a versioned base path such as `/api/v1`.

### 4. Pagination, filtering, sorting
**Q: Why prefer cursor pagination for large feeds?**
Offset pagination gets slow on deep pages and shows duplicates or gaps when rows are inserted. A cursor (the last seen id or timestamp) uses an index, stays fast, and is stable while data changes.

### 5. Idempotency and retries
**Q: How do you stop a payment being charged twice?**
The client sends an `Idempotency-Key` header; the server stores the key with the result, and if the same key arrives again it returns the stored response instead of charging again. Back this with a unique constraint in the database.

### 6. Authentication vs authorisation
**Q: Explain with an example.**
Authentication verifies who you are (logging in with a password). Authorisation decides what you may do (an ordinary user cannot open the admin page). Authentication happens first, authorisation on every request.

### 7. Sessions vs JWT
**Q: Trade-offs?**
Sessions keep state on the server (easy to revoke, needs shared storage when scaled). A JWT is a signed token holding claims, so the server stays stateless and scales easily, but it is larger and cannot be revoked before it expires.

**Q: How do you revoke a JWT?**
Use short-lived access tokens with refresh tokens, keep a denylist of revoked token ids, or rotate signing keys. Store tokens safely (an `HttpOnly` cookie rather than localStorage reduces XSS risk).

### 8. OAuth 2.0 and OpenID Connect
**Q: Explain "Login with Google" step by step.**
The app redirects the user to Google with a client id, scopes and a `state` value. The user logs in and consents; Google redirects back with a one-time authorisation code. The app's server exchanges that code (plus its client secret) for an access token and an ID token (OpenID Connect), verifies the token, and creates its own session. OAuth is for delegated authorisation; OpenID Connect adds identity on top.

### 9. Password storage
**Q: Why not SHA-256 alone?**
Fast hashes let attackers test billions of guesses per second and precomputed rainbow tables work against unsalted hashes. Use a slow, adaptive algorithm (bcrypt, scrypt, argon2) with a unique salt per password.

**Q: What is a salt?**
A random value stored with the hash and mixed into the password before hashing, so identical passwords produce different hashes and rainbow tables are useless.

### 10. RBAC
**Q: How would you implement role checks in an API?**
Store roles (or permissions) per user, put them in the session or token claims, and enforce them in middleware or decorators (`@require_role("admin")`) before the handler runs. Always check on the server and also check object ownership (a user may edit only their own record).

### 11. Common attacks
**Q: How do you prevent each?**
SQL injection: parameterised queries or an ORM, never string concatenation. XSS: escape or sanitise output, use a Content Security Policy, and set `HttpOnly` cookies. CSRF: `SameSite` cookies and anti-CSRF tokens for cookie-based auth. Also validate input, use least privilege, and keep dependencies updated.

### 12. CORS and cookies
**Q: Why does CORS exist?**
Browsers enforce the same-origin policy so a malicious site cannot read responses from another site using your logged-in session. CORS lets a server explicitly allow chosen origins through response headers.

**Q: What does a preflight request do?**
Before certain cross-origin requests (custom headers, methods like PUT or DELETE), the browser sends an `OPTIONS` request to ask whether the real request is allowed; the server answers with `Access-Control-Allow-*` headers. CORS is enforced by the browser, not a substitute for server-side authorisation.

### 13. HTTPS and TLS
**Q: What happens when you type `https://...`?**
DNS resolves the host, the browser opens a TCP connection, then the TLS handshake: the server presents its certificate (verified against trusted authorities), the two sides agree on keys, and all later traffic is encrypted. Then the HTTP request is sent over that channel.

### 14. Rate limiting and throttling
**Q: Where would you put a rate limiter?**
At the edge (API gateway or reverse proxy) for coarse limits per IP or API key, plus in the application for per-user or per-endpoint rules, using a shared store such as Redis so limits hold across servers. Return `429 Too Many Requests` with `Retry-After`.

### 15. Validation and error handling
**Q: Where do you validate: client, API or database?**
All three, for different reasons: the client for fast feedback, the API as the real security boundary (never trust the client), and the database with constraints as the last safeguard. Return a consistent error body with a code and a helpful message, without leaking internals.

### 16. Middleware and request lifecycle
**Q: Explain Express middleware or Django middleware order.**
Middleware are functions that run in order around the handler: each can inspect or change the request, short-circuit with a response, or pass control on (`next()` in Express). Typical order: logging, security headers/CORS, body parsing, authentication, routing, then error handling last. Order matters: authentication must run before code that needs the user.

### 17. Node.js internals
**Q: Why is Node good for I/O but bad for CPU-heavy work?**
Node runs JavaScript on a single thread with an event loop; I/O (network, disk) is handed to the OS or libuv and the loop keeps serving other requests. A CPU-heavy task blocks the loop and stalls every request, so move it to worker threads, a separate service or a queue.

### 18. Django and DRF
**Q: Serializer vs model?**
A model maps to a database table. A serializer converts model instances to and from JSON and validates incoming data; it is the API contract, which can differ from the table shape.

**Q: What does `select_related` fix?**
It fixes N+1 queries for foreign-key and one-to-one relations by joining in a single query; `prefetch_related` does a second batched query for many-to-many and reverse relations.

### 19. FastAPI and async APIs
**Q: Sync vs async endpoints?**
`async def` endpoints run on the event loop and are best when you `await` async I/O; plain `def` endpoints run in a thread pool, so blocking calls do not freeze the server. Never call blocking code inside `async def`.

**Q: Why use Pydantic models?**
They validate and parse request bodies automatically from type hints, return clear 422 errors, document the API in OpenAPI, and serialise responses consistently.

### 20. Webhooks and background jobs
**Q: How do you handle a webhook that arrives twice?**
Make the handler idempotent: verify the signature, store the event id (unique constraint) and skip events already processed. Respond quickly with `200` and do the heavy work in a background queue with retries, so the sender does not time out and re-deliver.
