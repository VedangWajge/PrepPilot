"""Protection for a local API (spec 12.2 T1): Host check, Origin check, session token, headers.

The backend listens on 127.0.0.1 only. A random token, created at start-up, is required in the
X-PrepPilot-Token header on every /api request. The page the backend serves at "/" carries the
token in a <meta> tag; a page from another origin can't read it, and the Host check stops DNS
rebinding. This guards against malicious websites, not against other programs running as you.
"""

from __future__ import annotations

import hmac
import secrets

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from app.config import Settings
from app.problems import problem

TOKEN_HEADER = "X-PrepPilot-Token"

SECURITY_HEADERS = {
    "Content-Security-Policy": "default-src 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
}


def new_token() -> str:
    return secrets.token_urlsafe(32)


class LocalOnlyMiddleware(BaseHTTPMiddleware):
    def __init__(self, app, settings: Settings, token: str) -> None:
        super().__init__(app)
        self._settings = settings
        self._token = token

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        denied = self._check(request)
        response = denied if denied is not None else await call_next(request)
        for name, value in SECURITY_HEADERS.items():
            response.headers[name] = value
        return response

    def _check(self, request: Request) -> Response | None:
        if request.headers.get("host") not in self._settings.allowed_hosts:
            return problem(403, "Host not allowed.")
        origin = request.headers.get("origin")
        if origin is not None and origin != self._settings.origin:
            return problem(403, "Origin not allowed.")
        if request.url.path == "/api" or request.url.path.startswith("/api/"):
            sent = request.headers.get(TOKEN_HEADER, "")
            if not hmac.compare_digest(sent.encode(), self._token.encode()):
                return problem(401, "Missing or wrong session token.")
        return None
