"""Sign-in for the hosted site: one password, a signed session cookie, and a brake on guessing.

Only used when the app is hosted (PREPPILOT_PUBLIC_URL is set); the local app has no login.
- The password is stored only as a scrypt hash (set it up with `python -m app.hosted_setup`).
- A session is a signed, expiring cookie: HttpOnly, Secure, SameSite=Strict. Changing the session
  secret signs everyone out. Nothing about a session is stored on the server, so it survives the
  free tier's sleep and restarts.
- The API token the page sends with each request is derived from the session, so it only exists
  for someone who is signed in.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass

COOKIE = "pp_session"
SESSION_SECONDS = 7 * 24 * 3600
MIN_PASSWORD_LENGTH = 12
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 1


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _scrypt(password: str, salt: bytes, n: int, r: int, p: int) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=n, r=r, p=p, dklen=32,
                          maxmem=128 * n * r * 2)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = _scrypt(password, salt, SCRYPT_N, SCRYPT_R, SCRYPT_P)
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${_b64(salt)}${_b64(digest)}"


def hash_is_valid(stored: str | None) -> bool:
    try:
        scheme, n, r, p, salt, digest = (stored or "").split("$")
        return scheme == "scrypt" and int(n) > 1 and int(r) > 0 and int(p) > 0 \
            and len(_unb64(salt)) >= 8 and len(_unb64(digest)) == 32
    except ValueError:
        return False


def verify_password(password: str, stored: str | None) -> bool:
    """True when the password matches the stored hash. Any malformed hash is simply False."""
    if not hash_is_valid(stored):
        return False
    _, n, r, p, salt, digest = (stored or "").split("$")
    try:
        trial = _scrypt(password, _unb64(salt), int(n), int(r), int(p))
    except (ValueError, MemoryError):
        return False
    return hmac.compare_digest(trial, _unb64(digest))


# -- sessions ------------------------------------------------------------------------------------


def _sign(secret: str, message: str) -> str:
    return hmac.new(secret.encode(), message.encode(), hashlib.sha256).hexdigest()


OWNER = "owner"


@dataclass(frozen=True)
class Session:
    nonce: str
    role: str  # "owner" or "viewer"
    email: str | None = None  # the viewer's Google address (checked against the list on every use)


def new_session(secret: str, now: float | None = None, viewer_email: str | None = None) -> str:
    """A cookie value: expiry, a random id, who it is for, and a signature over all three.
    `who` is "owner", or "v" and the viewer's address (so removing them from the list ends it)."""
    expires = int((time.time() if now is None else now) + SESSION_SECONDS)
    who = OWNER if viewer_email is None else "v" + _b64(viewer_email.lower().encode())
    body = f"{expires}.{secrets.token_urlsafe(16)}.{who}"
    return f"{body}.{_sign(secret, body)}"


def parse_session(secret: str, value: str | None, now: float | None = None) -> Session | None:
    """Who the cookie belongs to when it is genuine and unexpired, otherwise None."""
    try:
        expires, nonce, who, signature = (value or "").split(".")
        if not hmac.compare_digest(signature, _sign(secret, f"{expires}.{nonce}.{who}")):
            return None
        if int(expires) < (time.time() if now is None else now):
            return None
        if who == OWNER:
            return Session(nonce, "owner")
        if who.startswith("v") and len(who) > 1:
            return Session(nonce, "viewer", _unb64(who[1:]).decode())
    except ValueError:
        return None
    return None


def read_session(secret: str, value: str | None, now: float | None = None) -> str | None:
    """The session id when the cookie is genuine and unexpired, otherwise None."""
    found = parse_session(secret, value, now)
    return found.nonce if found else None


def session_token(secret: str, nonce: str) -> str:
    """The X-PrepPilot-Token for one session. A different value for every sign-in."""
    return _sign(secret, "token:" + nonce)


# -- the Google sign-in hand-off -----------------------------------------------------------------

OAUTH_COOKIE = "pp_oauth"
OAUTH_SECONDS = 600


def seal(secret: str, data: dict[str, str], now: float | None = None) -> str:
    """Signed, short-lived text for a cookie. It is signed, not encrypted: it is only ever set
    HttpOnly in the browser it belongs to."""
    expires = int((time.time() if now is None else now) + OAUTH_SECONDS)
    body = _b64(json.dumps({"e": expires, "d": data}, separators=(",", ":")).encode())
    return f"{body}.{_sign(secret, 'oauth:' + body)}"


def unseal(secret: str, value: str | None, now: float | None = None) -> dict[str, str] | None:
    try:
        body, signature = (value or "").split(".")
        if not hmac.compare_digest(signature, _sign(secret, "oauth:" + body)):
            return None
        parsed = json.loads(_unb64(body))
        if int(parsed["e"]) < (time.time() if now is None else now):
            return None
        data = parsed["d"]
    except (ValueError, KeyError, TypeError):
        return None
    return data if isinstance(data, dict) else None


# -- guessing ------------------------------------------------------------------------------------


class LoginLimiter:
    """Five wrong passwords from one address lock that address out for 15 minutes. Every wrong
    password also costs a delay that grows when many addresses are failing at once."""

    def __init__(self, clock: Callable[[], float] = time.monotonic, max_failures: int = 5,
                 window: float = 900, lockout: float = 900) -> None:
        self._clock = clock
        self._max, self._window, self._lockout = max_failures, window, lockout
        self._by_address: dict[str, deque[float]] = {}
        self._locked_until: dict[str, float] = {}
        self._recent: deque[float] = deque()

    def _trim(self, queue: deque[float], now: float, span: float) -> None:
        while queue and queue[0] < now - span:
            queue.popleft()

    def blocked_for(self, address: str) -> int:
        """Whole seconds left on this address's lockout, 0 when it may try."""
        until = self._locked_until.get(address, 0)
        return max(0, int(until - self._clock() + 0.999)) if until else 0

    def failed(self, address: str) -> float:
        """Records a wrong password. Returns the seconds the answer should be delayed."""
        now = self._clock()
        mine = self._by_address.setdefault(address, deque())
        mine.append(now)
        self._trim(mine, now, self._window)
        self._recent.append(now)
        self._trim(self._recent, now, 600)
        if len(mine) >= self._max:
            self._locked_until[address] = now + self._lockout
            mine.clear()
        return min(10.0, 1.0 + len(self._recent) / 10)

    def succeeded(self, address: str) -> None:
        self._by_address.pop(address, None)
        self._locked_until.pop(address, None)


# -- the sign-in page ----------------------------------------------------------------------------

LOGIN_CSS = """
:root { color-scheme: light dark; --bg: #f2f4f9; --fg: #13172b; --card: #fff; --line: #858b9c;
  --accent: #3a35d8; --on: #fff; --bad: #9b1c1c; }
@media (prefers-color-scheme: dark) { :root { --bg: #0c0f1d; --fg: #e8eaf5; --card: #141829;
  --line: #6b7285; --accent: #9ea8ff; --on: #0e1226; --bad: #ffb3b3; } }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--bg);
  color: var(--fg); font: 14px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { width: min(360px, calc(100vw - 32px)); padding: 24px; background: var(--card);
  border: 1px solid var(--line); border-radius: 8px; }
h1 { margin: 0 0 4px; font-size: 20px; }
p { margin: 0 0 16px; }
label { display: block; margin-bottom: 4px; }
input { width: 100%; min-height: 40px; padding: 8px 10px; font: inherit; color: inherit;
  background: transparent; border: 1px solid var(--line); border-radius: 6px; }
button { width: 100%; min-height: 40px; margin-top: 16px; font: inherit; font-weight: 600;
  color: var(--on); background: var(--accent); border: 0; border-radius: 6px; cursor: pointer; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.alt { display: block; margin-top: 16px; text-align: center; color: var(--accent); }
.error { margin: 0 0 16px; padding: 8px 10px; color: var(--bad); border: 1px solid var(--bad);
  border-radius: 6px; }
"""


def notice_page(title: str, message: str, link_text: str, ok: bool) -> str:
    """A small page that says how a hand-off went and links back to the app. The link is a click
    from this site, so the browser sends the session cookie that a redirect from Google would not
    (it is SameSite=Strict). The caller passes fixed, already-escaped text."""
    kind = "" if ok else ' class="error" role="alert"'
    refresh = '<meta http-equiv="refresh" content="3;url=/">' if ok else ""
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>{title} · PrepPilot</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">{refresh}<link rel="stylesheet" href="/login.css"></head>
<body><main><h1>{title}</h1><p{kind}>{message}</p>
<p><a href="/">{link_text}</a></p></main></body></html>
"""


def login_page(error: str | None = None, viewer: bool = False) -> str:
    notice = f'<p class="error" role="alert">{error}</p>' if error else ""
    extra = ""
    if viewer:
        extra = '<a class="alt" href="/login/viewer">Sign in with Google (view only)</a>'
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Sign in · PrepPilot</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><link rel="stylesheet" href="/login.css"></head>
<body><main><h1>PrepPilot</h1><p>Sign in to continue.</p>{notice}
<form method="post" action="/login">
<label for="password">Password</label>
<input id="password" name="password" type="password"
autocomplete="current-password" autofocus required>
<button type="submit">Sign in</button></form>{extra}</main></body></html>
"""
