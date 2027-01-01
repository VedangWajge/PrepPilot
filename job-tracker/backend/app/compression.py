"""Gzip for the built JavaScript and CSS and for the API's JSON, which are the big responses.

The HTML pages are left alone on purpose. The app's page carries the session token, and
compressing a page that holds a secret next to text an attacker can influence is the setup for the
BREACH attack. The built files and JSON hold no such secret next to reflected input.
"""

from starlette.middleware.gzip import GZipMiddleware
from starlette.types import Receive, Scope, Send


class SelectiveGZip(GZipMiddleware):
    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        path = scope.get("path", "")
        if scope["type"] == "http" and (path.startswith("/assets/") or path.startswith("/api/")):
            await super().__call__(scope, receive, send)
        else:
            await self.app(scope, receive, send)
