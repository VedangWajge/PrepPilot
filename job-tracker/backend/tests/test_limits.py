"""The per-person limit on heavy actions, the request size limit and the extra headers."""
# ruff: noqa: F401, F811

from app.ratelimit import HEAVY_LIMIT, RateLimiter, is_heavy
from app.security import MAX_BODY_BYTES
from tests.test_accounts import (
    ADMIN,
    FRIEND,
    admin_browser,
    hosted,
    invite,
    make_site,
    signed_in,
    site,
    stored_hash,
    tokenised,
)


def test_the_limiter_counts_per_key_and_frees_up_as_time_passes():
    now = [0.0]
    limiter = RateLimiter(limit=3, window=60, clock=lambda: now[0])
    assert [limiter.wait_for("a") for _ in range(3)] == [0, 0, 0]
    assert limiter.wait_for("a") == 60
    assert limiter.wait_for("b") == 0  # someone else is not held up
    now[0] = 30
    assert 0 < limiter.wait_for("a") <= 30
    now[0] = 61
    assert limiter.wait_for("a") == 0


def test_only_the_costly_calls_count():
    assert is_heavy("POST", "/api/sync/sheet") and is_heavy("POST", "/api/ai/drafts")
    assert is_heavy("POST", "/api/google/connect") and is_heavy("GET", "/api/me/export")
    assert not is_heavy("GET", "/api/applications") and not is_heavy("GET", "/api/sync/runs")
    assert not is_heavy("PATCH", "/api/applications/a1")


def test_one_person_hammering_sync_is_slowed_and_another_is_not(site):
    invite(site, FRIEND)
    friend = signed_in(site, FRIEND)
    admin = admin_browser(site)
    codes = [friend.post("/api/sync/sheet", headers=tokenised(friend)).status_code
             for _ in range(HEAVY_LIMIT + 3)]
    assert codes[:HEAVY_LIMIT].count(429) == 0 and codes[HEAVY_LIMIT:] == [429, 429, 429]
    slowed = friend.post("/api/sync/sheet", headers=tokenised(friend))
    assert int(slowed.headers["retry-after"]) >= 1
    assert admin.post("/api/sync/sheet", headers=tokenised(admin)).status_code != 429
    assert friend.get("/api/applications", headers=tokenised(friend)).status_code == 200


def test_a_huge_request_is_refused_before_it_is_read(site):
    invite(site, FRIEND)
    friend = signed_in(site, FRIEND)
    reply = friend.post("/api/applications", content=b"x" * (MAX_BODY_BYTES + 1),
                        headers={**tokenised(friend), "Content-Type": "application/json"})
    assert reply.status_code == 413


def test_the_page_headers_close_framing_plugins_and_base_tricks(site):
    headers = site.get("/login").headers
    policy = headers["content-security-policy"]
    for part in ("default-src 'self'", "object-src 'none'", "base-uri 'none'",
                 "frame-ancestors 'none'"):
        assert part in policy
    assert "form-action" not in policy  # it would block the redirect to Google
    assert "camera=()" in headers["permissions-policy"]
