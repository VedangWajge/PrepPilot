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
    role: str  # "owner" (the password), "viewer" (a guest) or "user" (a signed-in account)
    email: str | None = None  # the viewer's Google address (checked against the list on every use)
    user_id: str | None = None  # the account a "user" session belongs to


def new_session(secret: str, now: float | None = None, viewer_email: str | None = None,
                user_id: str | None = None) -> str:
    """A cookie value: expiry, a random id, who it is for, and a signature over all three.
    `who` is "owner", "v" and the viewer's address (so removing them from the list ends it), or
    "u" and an account id."""
    expires = int((time.time() if now is None else now) + SESSION_SECONDS)
    if user_id is not None:
        who = "u" + _b64(user_id.encode())
    else:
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
        if who.startswith("u") and len(who) > 1:
            return Session(nonce, "user", user_id=_unb64(who[1:]).decode())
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
:root { color-scheme: light dark; --bg: #f2f4f9; --fg: #13172b; --muted: #555c73; --card: #fff;
  --line: #d9dfeb; --control: #858b9c; --accent: #3a35d8; --accent-hover: #2c28b8; --on: #fff;
  --soft: #e8e9fd; --bad: #9b1c1c; --bad-bg: #fde8e8;
  --shadow: 0 16px 40px -12px rgb(16 24 40 / 30%); }
@media (prefers-color-scheme: dark) { :root { --bg: #0c0f1d; --fg: #e8eaf5; --muted: #9aa1bb;
  --card: #141829; --line: #242a42; --control: #6b7285; --accent: #9ea8ff; --accent-hover: #b6bdff;
  --on: #0e1226; --soft: #1f2447; --bad: #ffb3b3; --bad-bg: #3a1a1c; --shadow: none; } }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
  color: var(--fg); font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
  background: radial-gradient(60rem 30rem at 50% -10%, var(--soft), transparent 70%), var(--bg); }
main { width: min(400px, 100%); padding: 32px 28px 28px; background: var(--card);
  border: 1px solid var(--line); border-radius: 16px; box-shadow: var(--shadow); }
.brand { display: flex; align-items: center; gap: 10px; margin-bottom: 20px; font-weight: 650; }
.mark { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px;
  background: var(--accent); color: var(--on); font-weight: 700; }
h1 { margin: 0 0 4px; font-size: 1.5rem; letter-spacing: -0.02em; line-height: 1.25; }
.sub { margin: 0 0 22px; color: var(--muted); }
p { margin: 0 0 16px; }
label { display: block; margin-bottom: 6px; font-weight: 600; font-size: 14px; }
input { width: 100%; min-height: 46px; padding: 10px 12px; font: inherit; color: inherit;
  background: transparent; border: 1px solid var(--control); border-radius: 10px; }
input:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 3px var(--soft); }
button, .alt { display: flex; align-items: center; justify-content: center; gap: 10px; width: 100%;
  min-height: 46px; font: inherit; font-weight: 600; border-radius: 10px; cursor: pointer;
  text-decoration: none; transition: background-color .12s, border-color .12s, transform .12s; }
button { margin-top: 18px; color: var(--on); background: var(--accent);
  border: 1px solid var(--accent); }
button:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.alt { color: var(--fg); background: transparent; border: 1px solid var(--control); }
.alt:hover { background: var(--soft); border-color: var(--accent); }
button:active, .alt:active { transform: scale(.98); }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 2px; }
.or { display: flex; align-items: center; gap: 12px; margin: 22px 0 14px; color: var(--muted);
  font-size: 13px; }
.or::before, .or::after { content: ""; flex: 1; height: 1px; background: var(--line); }
.note { margin: 10px 0 0; text-align: center; color: var(--muted); font-size: 13px; }
.error { margin: 0 0 18px; padding: 10px 12px; color: var(--bad); background: var(--bad-bg);
  border: 1px solid var(--bad); border-radius: 10px; }
.link { display: inline-block; margin-top: 4px; font-weight: 600; color: var(--accent); }
"""

GOOGLE_G = (
    '<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">'
    '<path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 '
    '6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.5 17.7 9.5 24 9.5z"/>'
    '<path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8'
    'c4.4-4.1 7.1-10.1 7.1-17.5z"/>'
    '<path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.9-4.7l-7.9-6.1A24 24 '
    '0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/>'
    '<path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.4 2.3-'
    '6.3 0-11.6-4-13.5-9.8l-7.9 6.1C6.4 42.6 14.6 48 24 48z"/></svg>'
)


def notice_page(title: str, message: str, link_text: str, ok: bool) -> str:
    """A small page that says how a hand-off went and links back to the app. The link is a click
    from this site, so the browser sends the session cookie that a redirect from Google would not
    (it is SameSite=Strict). The caller passes fixed, already-escaped text."""
    kind = ' class="sub"' if ok else ' class="error" role="alert"'
    refresh = '<meta http-equiv="refresh" content="3;url=/">' if ok else ""
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>{title} · PrepPilot</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">{refresh}<link rel="stylesheet" href="/login.css"></head>
<body><main><div class="brand"><span class="mark" aria-hidden="true">P</span>PrepPilot</div>
<h1>{title}</h1><p{kind}>{message}</p>
<a class="link" href="/">{link_text}</a></main></body></html>
"""


def login_page(error: str | None = None, google: bool = False, invite_only: bool = True) -> str:
    notice = f'<p class="error" role="alert">{error}</p>' if error else ""
    if google:
        top = (
            f'<a class="alt" href="/login/google">{GOOGLE_G}<span>Sign in with Google</span></a>'
            '<p class="note">'
            + ("Invite-only. Use the Google account you were invited with."
               if invite_only else "Use your Google account.")
            + '</p><div class="or">or sign in as the owner</div>'
        )
    else:
        top = ""
    return f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Sign in · PrepPilot</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><link rel="stylesheet" href="/login.css"></head>
<body><main><div class="brand"><span class="mark" aria-hidden="true">P</span>PrepPilot</div>
<h1>Welcome back</h1><p class="sub">Sign in to your job search tracker.</p>{notice}{top}
<form method="post" action="/login">
<label for="password">Password</label>
<input id="password" name="password" type="password"
autocomplete="current-password" autofocus required>
<button type="submit">Sign in</button></form></main></body></html>
"""
