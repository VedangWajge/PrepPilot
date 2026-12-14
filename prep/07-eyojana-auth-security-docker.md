# 7. Project: Eyojana, plus authentication, API security and Docker

**Why they'll ask:** Auth, RBAC and Docker appear in Eyojana, RV Foods and Mesdo, so interviewers often roll them into one "security and deployment" round.

**Have ready before the interview:** the login flow drawn out (bcrypt + JWT + RBAC middleware), the Dockerfile you wrote, and the admin approve/reject state machine.

| # | Topic | Expected questions |
|---|---|---|
| 1 | Eyojana overview | What problem does it solve? Who are the users (citizen, admin)? What did you build vs. teammates? |
| 2 | Password hashing | Why bcrypt and not SHA-256? What are salt and cost factor? Hashing vs. encryption. |
| 3 | Login flow | Step by step: request → lookup → bcrypt.compare → sign JWT → response. Where can it fail? |
| 4 | JWT security | What happens with `alg: none`? Signing secret strength; what NOT to put in a JWT payload. |
| 5 | Authentication vs. authorization | Define both, with an example from Eyojana. |
| 6 | RBAC middleware | Write `requireRole('admin')` middleware in Express. Where does the role come from? Can a user forge it? |
| 7 | File uploads with Multer | Disk vs. memory storage; limiting file size and type; why trusting the file extension is dangerous. |
| 8 | Upload security | Storing uploads outside the web root; virus scanning; serving private documents with signed URLs. |
| 9 | Approve/reject workflow | Model the application states (submitted → under review → approved/rejected). Who can change what? Audit trail. |
| 10 | OWASP Top 10 | Name a few. How does your app defend against injection, broken access control and XSS? |
| 11 | NoSQL injection | How can `{ "$gt": "" }` bypass a Mongo login? How do you prevent it? |
| 12 | XSS & CSRF | Difference between them. Does JWT in localStorage protect you from CSRF? What does it expose you to? |
| 13 | HTTPS / TLS | What does TLS give you? What happens in a TLS handshake (high level)? |
| 14 | Docker basics | Image vs. container; what each line of your Dockerfile does; layers and caching. |
| 15 | Dockerfile optimisation | Multi-stage builds; `.dockerignore`; copying `package.json` first to use the layer cache. |
| 16 | docker-compose | Running API + MongoDB together; networks; volumes for persistence. |
| 17 | Containers vs. VMs | How do containers isolate processes (namespaces, cgroups)? Why are they lighter than VMs? |
| 18 | Environment config | 12-factor config; different settings for dev/prod; secrets not baked into images. |
| 19 | Government-scale traffic | Scheme deadline day brings a 100x spike. How would the system cope? Queues, autoscaling, CDN. |
| 20 | Accessibility & localisation | A government portal serves many languages and users with disabilities. What would you add? |
