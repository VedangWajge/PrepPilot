"""Protection for a local API (spec 12.2 T1): Host check, Origin check, session token, headers.

The backend listens on 127.0.0.1 only. A random token, created at start-up, is required in the
X-PrepPilot-Token header on every /api request. The page the backend serves at "/" carries the
token in a <meta> tag; a page from another origin can't read it, and the Host check stops DNS
rebinding. This guards against malicious websites, not against other programs running as you.

When the app is hosted, the same checks run against the public address and a signed-in session is
required as well (app/auth.py): the API token then comes from the session, so it is never handed to
someone who has not signed in.
"""

from __future__ import annotations

import hmac
import secrets

from sqlalchemy.orm import Session as DbSession
from sqlalchemy.orm import sessionmaker
from starlette.concurrency import run_in_threadpool
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from app import auth, sharing, tenancy, viewer
from app.config import Settings
from app.db import get_or_create_owner
from app.models import User
from app.problems import problem
from app.ratelimit import RateLimiter, is_heavy

TOKEN_HEADER = "X-PrepPilot-Token"

MAX_BODY_BYTES = 2_000_000  # the biggest request any page here sends is a few kilobytes

SECURITY_HEADERS = {
    # default-src covers scripts, styles, images and so on. The rest close what it does not: no
    # plugins, no <base> tricks, and nobody may frame the page. (form-action is left out on
    # purpose: it also blocks the redirect to Google's sign-in page in some browsers.)
    "Content-Security-Policy": "default-src 'self'; object-src 'none'; base-uri 'none'; "
                               "frame-ancestors 'none'",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "X-Content-Type-Options": "nosniff",
    # Not "no-referrer": with it some browsers send `Origin: null` on a form post (Sign out, Sign
    # in), which the Origin check rightly refuses. "same-origin" still sends nothing to other sites.
    "Referrer-Policy": "same-origin",
    "Cache-Control": "no-store",
}


HOSTED_HEADERS = {
    "Strict-Transport-Security": "max-age=31536000",
    "X-Frame-Options": "DENY",
}
# Reachable without signing in: the sign-in page itself, and the host's health check.
# The Google callback is open because the browser arrives from Google and, with a SameSite=Strict
# session cookie, sends none; it is guarded by its own state cookie instead (see main.py).
OPEN_PATHS = frozenset({"/", "/login", "/login.css", "/login/google", "/logout",
                        "/api/health", "/google/callback"})


def new_token() -> str:
    return secrets.token_urlsafe(32)


def client_address(request: Request) -> str:
    """Who is signing in, for the lockout. Behind the host's proxy the real address is the LAST
    entry of X-Forwarded-For (the one the proxy added); anything earlier was sent by the client and
    can be made up, so it is never used."""
    forwarded = request.headers.get("x-forwarded-for", "")
    last = forwarded.split(",")[-1].strip()
    if last:
        return last
    return request.client.host if request.client else "unknown"


def session_of(settings: Settings, request: Request) -> auth.Session | None:
    """The signed-in session, or None (also when the app is not hosted)."""
    if not settings.hosted or not settings.session_secret:
        return None
    return auth.parse_session(settings.session_secret, request.cookies.get(auth.COOKIE))


def acting_user_id(sessions: sessionmaker[DbSession], found: auth.Session) -> str | None:
    """Whose data this session reads and writes, or None when the account is gone. The password
    and view-only sessions use the first user (the owner); an account session uses its own."""
    with sessions.begin() as db:
        if found.role == "user":
            user = db.get(User, found.user_id or "")
            return user.id if user is not None and user.disabled_at is None else None
        return get_or_create_owner(db).id


class LocalOnlyMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, settings: Settings, token: str) -> None:
        super().__init__(app)
        self._settings = settings
        self._token = token
        self._heavy = RateLimiter()

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        denied = await run_in_threadpool(self._check, request)
        with tenancy.acting_as(getattr(request.state, "user_id", None)):
            response = denied if denied is not None else await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            response.headers[name] = value
        if request.url.path.startswith("/assets/") and response.status_code == 200:
            # Built files carry a content hash in their name, so a changed file has a new name and
            # the browser can keep these for a year. "private": only the browser stores them.
            response.headers["Cache-Control"] = "private, max-age=31536000, immutable"
        if self._settings.hosted:
            for name, value in HOSTED_HEADERS.items():
                response.headers[name] = value
        return response

    def _check(self, request: Request) -> Response | None:
        path = request.url.path
        # The host's own health check may carry an internal Host header; it says nothing private.
        health = self._settings.hosted and path == "/api/health"
        if not health and request.headers.get("host") not in self._settings.allowed_hosts:
            return problem(403, "Host not allowed.")
        declared = request.headers.get("content-length", "")
        if declared.isdigit() and int(declared) > MAX_BODY_BYTES:
            return problem(413, "That request is too large.")
        origin = request.headers.get("origin")
        if origin is not None and origin != self._settings.origin:
            return problem(403, "Origin not allowed.")
        is_api = path == "/api" or path.startswith("/api/")
        if self._settings.hosted:
            if path in OPEN_PATHS:
                return None
            session = session_of(self._settings, request)
            if session is None:
                return problem(401, "Sign in required.")
            request.state.role = session.role
            request.state.user_id = acting_user_id(request.app.state.sessions, session)
            if request.state.user_id is None:
                return problem(401, "Sign in required.")
            view_as = request.headers.get(sharing.VIEW_AS_HEADER) if is_api else None
            if view_as and session.role != "viewer":
                # Looking at a tracker someone shared: their data, read-only, checked every time.
                sharer = sharing.sharer_for(request.app.state.sessions, request.state.user_id,
                                            view_as)
                if sharer is None:
                    return problem(403, "That tracker is not shared with you.")
                request.state.role = "viewer"
                request.state.user_id = sharer.id
                request.state.viewing = sharer.display_name
            if request.state.role == "viewer" and is_api \
                    and not viewer.allowed(request.method, path):
                return problem(403, "This is a view-only account.")
            expected = auth.session_token(self._settings.session_secret or "", session.nonce)
        else:
            expected = self._token
        if is_api:
            sent = request.headers.get(TOKEN_HEADER, "")
            if not hmac.compare_digest(sent.encode(), expected.encode()):
                return problem(401, "Missing or wrong session token.")
            if self._settings.hosted and is_heavy(request.method, path):
                who = getattr(request.state, "user_id", None) or client_address(request)
                wait = self._heavy.wait_for(who)
                if wait:
                    reply = problem(429, f"You are going too fast. Try again in {wait} seconds.")
                    reply.headers["Retry-After"] = str(wait)
                    return reply
        return None
