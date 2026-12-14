# 5. XIRCLS: Django/DRF and third-party integrations (Meta Lead Ads, AiSensy, Zoho, Shopify)

**Why they'll ask:** Integration work tests webhooks, auth (OAuth), retries and idempotency, which are real backend skills. Django internals are fair game too.

**Have ready before the interview:** one integration explained end to end (Shopify order webhook → your API → processing), including how you verified the webhook was real.

| # | Topic | Expected questions |
|---|---|---|
| 1 | Django request lifecycle | What happens from URL to response? Middleware, URLconf, view, template/serializer. |
| 2 | Django ORM | `select_related` vs. `prefetch_related`. How do you spot N+1 queries in Django? |
| 3 | QuerySets are lazy | When does a QuerySet actually hit the DB? Give an example of an accidental double query. |
| 4 | DRF serializers | `Serializer` vs. `ModelSerializer`; custom validation with `validate_<field>`; nested serializers. |
| 5 | DRF views | APIView vs. GenericAPIView vs. ViewSet + Router. When do you pick each? |
| 6 | DRF auth & permissions | Token, Session, JWT auth in DRF. Writing a custom permission class. |
| 7 | Webhooks basics | What is a webhook? Webhook vs. polling. What should your endpoint return, and how fast? |
| 8 | Webhook verification | How do you verify a Shopify webhook (HMAC-SHA256 header)? Why use a constant-time compare? |
| 9 | Idempotent webhook handling | Shopify retries the same order webhook. How do you avoid creating duplicate orders? |
| 10 | Async processing | Why acknowledge quickly and process in the background (Celery, a queue)? What if processing fails? |
| 11 | OAuth 2.0 | Authorization code flow step by step (Zoho uses it). Access vs. refresh tokens. Where do you store them? |
| 12 | Meta Lead Ads | How do lead webhooks work? Page subscriptions, fetching lead data by leadgen_id. |
| 13 | AiSensy / WhatsApp | How did leads trigger WhatsApp messages via AiSensy? Template messages and opt-in rules. |
| 14 | Zoho CRM integration | How did you sync contacts? Upsert logic, deduplicating on email or phone. Event handling. |
| 15 | Third-party rate limits | Handling 429s: exponential backoff with jitter, respecting `Retry-After`. |
| 16 | Client-specific integrations | How did you keep per-client code from turning into spaghetti? Adapters, config-driven mapping. |
| 17 | Secrets management | Where do API keys live? `.env`, environment variables, never in git. Rotation. |
| 18 | Logging integrations | How do you debug "the client says the lead never arrived"? Request logs and correlation IDs. |
| 19 | Testing integrations | Mocking external APIs (`responses`, `unittest.mock`); sandbox/dev stores. |
| 20 | Django vs. FastAPI vs. Express | You've used all three. When would you pick each? Sync vs. async, batteries included. |

## Rehearse this answer
"Shopify sends an order webhook. My endpoint verifies the HMAC signature, stores the raw payload keyed on the order ID so retries are ignored, returns 200 immediately, and a background step maps the order into our system."
