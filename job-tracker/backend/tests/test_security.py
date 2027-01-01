import logging

from fastapi.testclient import TestClient

from app.logging_config import RedactingFilter, redact
from app.main import create_app
from app.security import TOKEN_HEADER, new_token
from tests.conftest import TOKEN


def bare(settings, make_google, session_factory) -> TestClient:
    """A client that sends no token header by default."""
    google, _ = make_google()
    app = create_app(settings, token=TOKEN, google=google, session_factory=session_factory)
    return TestClient(app, base_url=settings.origin)


def test_api_with_the_right_token_works(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_api_without_a_token_is_401_problem_json(settings, make_google, session_factory):
    r = bare(settings, make_google, session_factory).get("/api/health")
    assert r.status_code == 401
    assert r.headers["content-type"].startswith("application/problem+json")
    assert r.json()["status"] == 401


def test_api_with_a_wrong_token_is_401(settings, make_google, session_factory):
    c = bare(settings, make_google, session_factory)
    r = c.get("/api/health", headers={TOKEN_HEADER: TOKEN + "x"})
    assert r.status_code == 401


def test_a_foreign_host_header_is_refused(client):
    # DNS rebinding: the browser sends the attacker's hostname.
    hosts = ("evil.example", "evil.example:8765", "localhost:8765", "127.0.0.1:9999", "127.0.0.1")
    for host in hosts:
        r = client.get("/api/health", headers={"Host": host})
        assert r.status_code == 403, host


def test_a_foreign_origin_is_refused_even_with_the_token(client):
    r = client.post("/api/google/disconnect", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403
    assert client.post("/api/google/disconnect", headers={"Origin": "null"}).status_code == 403


def test_the_apps_own_origin_is_allowed(client):
    r = client.post("/api/google/disconnect", headers={"Origin": "http://127.0.0.1:8765"})
    assert r.status_code == 200


def test_the_index_page_hands_out_the_token_only_to_the_right_host(client):
    ok = client.get("/", headers={TOKEN_HEADER: ""})
    assert ok.status_code == 200
    assert f'<meta name="preppilot-token" content="{TOKEN}">' in ok.text
    assert client.get("/", headers={"Host": "evil.example"}).status_code == 403


def test_every_response_has_the_security_headers(client):
    for r in (client.get("/api/health"), client.get("/"), client.get("/api/nope")):
        assert r.headers["content-security-policy"].startswith("default-src 'self'; ")
        assert r.headers["x-content-type-options"] == "nosniff"
        assert r.headers["cache-control"] == "no-store"
    refused = client.get("/api/health", headers={"Host": "evil.example"})
    assert refused.headers["content-security-policy"].startswith("default-src 'self'; ")


def test_there_is_no_cors_so_no_cross_origin_reads(client):
    r = client.get("/api/health", headers={"Origin": "http://127.0.0.1:8765"})
    assert "access-control-allow-origin" not in r.headers


def test_docs_and_schema_are_off(client):
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == 404


def test_not_found_is_problem_json(client):
    r = client.get("/api/nope")
    assert r.status_code == 404
    assert r.headers["content-type"].startswith("application/problem+json")


def test_validation_errors_are_problem_json_and_do_not_echo_the_input(
    settings, make_google, session_factory
):
    from pydantic import BaseModel

    class Body(BaseModel):
        n: int

    google, _ = make_google()
    app = create_app(settings, token=TOKEN, google=google, session_factory=session_factory)

    @app.post("/api/_t")
    def _t(body: Body) -> dict:
        return {}

    c = TestClient(app, base_url=settings.origin, headers={TOKEN_HEADER: TOKEN})
    r = c.post("/api/_t", json={"n": "secret-looking-value"})
    assert r.status_code == 422
    assert r.headers["content-type"].startswith("application/problem+json")
    assert "secret-looking-value" not in r.text
    assert r.json()["errors"][0]["loc"] == ["body", "n"]


def test_tokens_are_random_and_long():
    assert new_token() != new_token()
    assert len(new_token()) >= 40


def test_redact_removes_tokens_and_secrets():
    assert "abc123" not in redact("GET /x?token=abc123&y=1")
    assert "abc123" not in redact("Authorization: Bearer abc123")
    assert "SESSION" not in redact("header SESSION value", ("SESSION",))
    assert redact("rows=12 synced=3") == "rows=12 synced=3"


def test_the_logging_filter_redacts_formatted_messages(caplog):
    log = logging.getLogger("redact-test")
    log.addFilter(RedactingFilter("SESSIONTOKEN"))
    with caplog.at_level(logging.INFO, logger="redact-test"):
        log.info("opened with %s and token=%s", "SESSIONTOKEN", "xyz")
    assert "SESSIONTOKEN" not in caplog.text and "xyz" not in caplog.text


def test_configure_logging_hides_every_secret_it_is_given(caplog):
    import logging

    from app.logging_config import configure_logging

    configure_logging("tok-aaaa", None, "key-bbbb", "")  # empty and missing values are skipped
    logging.getLogger("app.test").warning("a tok-aaaa b key-bbbb c")
    assert "tok-aaaa" not in caplog.text and "key-bbbb" not in caplog.text
    assert "[redacted]" in caplog.text
