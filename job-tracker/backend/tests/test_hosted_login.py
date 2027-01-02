"""The hosted site: sign-in, sessions, the brake on guessing, and everything locked behind it.

All values here are made up. The test password and secret exist only in this file."""

import dataclasses
import re

import pytest
from fastapi.testclient import TestClient

from app import auth
from app.config import ConfigError, Settings
from app.main import create_app
from app.security import TOKEN_HEADER

PASSWORD = "correct horse battery staple"
SECRET = "s" * 48
SITE = "https://preppilot-test.example"


@pytest.fixture(scope="module")
def stored_hash() -> str:
    return auth.hash_password(PASSWORD)


@pytest.fixture
def hosted(settings: Settings, stored_hash) -> Settings:
    return dataclasses.replace(settings, public_url=SITE, password_hash=stored_hash,
                               session_secret=SECRET, encryption_key="k" * 48,
                               host="0.0.0.0", port=10000)


@pytest.fixture
def site(hosted, make_google, session_factory, make_sync) -> TestClient:
    app = create_app(hosted, token="local-token", google=make_google()[0],
                     session_factory=session_factory, sync=make_sync())
    return TestClient(app, base_url=SITE, follow_redirects=False)


def sign_in(site: TestClient, password: str = PASSWORD):
    return site.post("/login", content=f"password={password}", headers={
        "Content-Type": "application/x-www-form-urlencoded", "Origin": SITE})


def page_token(site: TestClient) -> str:
    found = re.search(r'name="preppilot-token" content="([^"]+)"', site.get("/").text)
    assert found, "the signed-in page should carry a token"
    return found.group(1)


# -- the set-up ----------------------------------------------------------------------------------


def test_a_hosted_set_up_without_a_good_password_or_secret_is_refused(hosted):
    hosted.check_hosted()  # a complete set-up is fine
    for change in ({"password_hash": None}, {"password_hash": "plain-text"},
                   {"session_secret": "short"}, {"session_secret": None},
                   {"public_url": "http://preppilot.example"},
                   {"public_url": "https://preppilot.example/some/path"}):
        with pytest.raises(ConfigError) as caught:
            dataclasses.replace(hosted, **change).check_hosted()
        assert PASSWORD not in str(caught.value) and SECRET not in str(caught.value)


def test_the_set_up_is_read_from_the_environment_and_never_shown(tmp_path, stored_hash):
    s = Settings.from_env({
        "PREPPILOT_PUBLIC_URL": SITE + "/",
        "PREPPILOT_PASSWORD_HASH": stored_hash,
        "PREPPILOT_SESSION_SECRET": SECRET,
        "PORT": "12345",
        "PREPPILOT_DATA_DIR": str(tmp_path),
    })
    assert s.hosted and s.origin == SITE and (s.host, s.port) == ("0.0.0.0", 12345)
    assert s.allowed_hosts == {"preppilot-test.example"}
    assert SECRET not in repr(s) and stored_hash not in repr(s)
    local = Settings.from_env({"PREPPILOT_DATA_DIR": str(tmp_path)})
    assert not local.hosted and (local.host, local.port) == ("127.0.0.1", 8765)


def test_passwords_verify_and_a_broken_hash_never_does(stored_hash):
    assert auth.verify_password(PASSWORD, stored_hash)
    assert not auth.verify_password(PASSWORD + "x", stored_hash)
    assert not auth.verify_password("", stored_hash)
    for broken in (None, "", "scrypt$1$2", "md5$a$b$c$d$e", "scrypt$x$8$1$AAAA$AAAA"):
        assert not auth.verify_password(PASSWORD, broken)
    assert auth.hash_password(PASSWORD) != stored_hash  # a fresh salt each time


# -- locked until signed in ----------------------------------------------------------------------


def test_the_home_page_is_the_sign_in_page_and_carries_no_token(site):
    r = site.get("/")
    assert r.status_code == 200 and 'action="/login"' in r.text
    assert "preppilot-token" not in r.text and "local-token" not in r.text
    assert site.get("/login.css").status_code == 200


def test_the_api_and_the_app_files_need_a_session(site):
    for path in ("/api/dashboard", "/api/applications", "/api/system/status", "/assets/x.js"):
        r = site.get(path, headers={TOKEN_HEADER: "local-token"})
        assert r.status_code == 401, path
        assert r.json()["detail"] == "Sign in required."


def test_only_the_health_check_is_open_and_it_ignores_the_host_header(site):
    r = site.get("/api/health", headers={"Host": "internal.render.example"})
    assert r.status_code == 200 and r.json()["status"] == "ok"
    foreign = site.get("/api/dashboard", headers={"Host": "internal.render.example"})
    assert foreign.status_code == 403


def test_a_foreign_host_or_origin_is_refused_even_on_the_sign_in_page(site):
    assert site.get("/", headers={"Host": "evil.example"}).status_code == 403
    r = site.post("/login", content="password=x", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403


# -- signing in ----------------------------------------------------------------------------------


def test_a_wrong_password_is_refused_and_sets_no_cookie(site, monkeypatch):
    async def no_wait(_seconds):
        return None

    monkeypatch.setattr("app.main.asyncio.sleep", no_wait)
    r = sign_in(site, "not the password")
    assert r.status_code == 401 and "not right" in r.text
    assert "set-cookie" not in r.headers and not site.cookies


def test_the_right_password_gives_a_hardened_session_cookie(site):
    r = sign_in(site)
    assert r.status_code == 303 and r.headers["location"] == "/"
    cookie = r.headers["set-cookie"].lower()
    assert f"{auth.COOKIE}=" in cookie
    flags = ("httponly", "secure", "samesite=strict", "path=/", f"max-age={auth.SESSION_SECONDS}")
    for flag in flags:
        assert flag in cookie, flag
    assert PASSWORD not in cookie


def test_once_signed_in_the_app_and_api_work_with_the_session_token(site):
    sign_in(site)
    token = page_token(site)
    assert token != "local-token"
    ok = site.get("/api/system/status", headers={TOKEN_HEADER: token})
    assert ok.status_code == 200 and ok.json()["hosted"] is True
    assert site.get("/api/system/status").status_code == 401  # the cookie alone is not enough
    wrong = site.get("/api/system/status", headers={TOKEN_HEADER: "local-token"})
    assert wrong.status_code == 401


def test_every_sign_in_has_its_own_token_and_a_forged_or_expired_cookie_is_refused(site):
    sign_in(site)
    first = page_token(site)
    site.cookies.clear()
    sign_in(site)
    assert page_token(site) != first
    forged = auth.new_session("another-secret-" + "x" * 40)
    expired = auth.new_session(SECRET, now=0)
    for bad in (forged, expired, "garbage", ""):
        site.cookies.clear()
        site.cookies.set(auth.COOKIE, bad, domain="preppilot-test.example")
        assert site.get("/api/system/status", headers={TOKEN_HEADER: first}).status_code == 401


def test_signing_out_clears_the_cookie(site):
    sign_in(site)
    r = site.post("/logout", headers={"Origin": SITE})
    assert r.status_code == 303
    cleared = r.headers["set-cookie"].lower()
    assert "max-age=0" in cleared or "expires=" in cleared
    site.cookies.clear()
    assert "action=\"/login\"" in site.get("/").text


def test_every_hosted_response_has_hsts_and_no_framing(site):
    for r in (site.get("/"), site.get("/api/health"), site.get("/api/dashboard")):
        assert r.headers["strict-transport-security"].startswith("max-age=")
        assert r.headers["x-frame-options"] == "DENY"
        assert r.headers["content-security-policy"].startswith("default-src 'self'; ")


# -- guessing ------------------------------------------------------------------------------------


def test_five_wrong_passwords_lock_that_address_even_for_the_right_one(site, monkeypatch):
    async def no_wait(_seconds):
        return None

    monkeypatch.setattr("app.main.asyncio.sleep", no_wait)
    for _ in range(5):
        assert sign_in(site, "wrong wrong wrong").status_code == 401
    locked = sign_in(site)  # the right one is refused too, while locked
    assert locked.status_code == 429 and int(locked.headers["retry-after"]) > 0
    assert not site.cookies


def test_a_made_up_forwarded_address_cannot_dodge_the_lockout(site, monkeypatch):
    async def no_wait(_seconds):
        return None

    monkeypatch.setattr("app.main.asyncio.sleep", no_wait)
    headers = {"Content-Type": "application/x-www-form-urlencoded", "Origin": SITE}
    for n in range(5):  # the client varies the early entries; the proxy's own entry never changes
        r = site.post("/login", content="password=wrong wrong wrong",
                      headers={**headers, "X-Forwarded-For": f"10.0.0.{n}, 203.0.113.9"})
        assert r.status_code == 401
    r = site.post("/login", content=f"password={PASSWORD}",
                  headers={**headers, "X-Forwarded-For": "10.9.9.9, 203.0.113.9"})
    assert r.status_code == 429
    other = site.post("/login", content=f"password={PASSWORD}",
                      headers={**headers, "X-Forwarded-For": "203.0.113.77"})
    assert other.status_code == 303  # a different proxy-reported address is not locked


def test_an_oversized_sign_in_request_is_refused(site):
    r = site.post("/login", content="password=" + "x" * 5000, headers={
        "Content-Type": "application/x-www-form-urlencoded", "Origin": SITE})
    assert r.status_code == 413


def test_the_limiter_unlocks_after_the_lockout_and_a_success_resets_it():
    now = [0.0]
    limiter = auth.LoginLimiter(clock=lambda: now[0])
    for _ in range(5):
        limiter.failed("1.2.3.4")
    assert limiter.blocked_for("1.2.3.4") > 0 and limiter.blocked_for("5.6.7.8") == 0
    now[0] = 901
    assert limiter.blocked_for("1.2.3.4") == 0
    limiter.failed("1.2.3.4")
    limiter.succeeded("1.2.3.4")
    for _ in range(4):
        limiter.failed("1.2.3.4")
    assert limiter.blocked_for("1.2.3.4") == 0  # the success cleared the earlier failure


def test_each_wrong_password_costs_a_longer_wait_when_many_are_failing():
    limiter = auth.LoginLimiter()
    first = limiter.failed("a")
    for n in range(40):
        limiter.failed(f"addr-{n}")
    assert limiter.failed("b") > first and limiter.failed("c") <= 10


# -- the local app is unchanged ------------------------------------------------------------------


def test_a_local_app_has_no_login_routes(client):
    assert client.get("/login.css").status_code == 404
    assert client.post("/login", content="password=x").status_code in (404, 405)
    assert client.get("/api/system/status").json()["hosted"] is False


def test_forms_can_post_because_pages_do_not_ask_for_a_null_origin(site):
    # Under "no-referrer" some browsers send `Origin: null` on a form post, so Sign out failed.
    assert site.get("/").headers["referrer-policy"] == "same-origin"
    assert site.post("/logout", headers={"Origin": SITE}).status_code == 303
    # A null origin (a sandboxed frame, a data page) is still refused.
    assert site.post("/logout", headers={"Origin": "null"}).status_code == 403
