"""The Gemini provider: its adapter, its gate, and what the app does when it can't answer.

No test here makes a live call: the adapter gets a fake HTTP session, and nothing reads the
real keyring.
"""

import logging
import pathlib
import re
from datetime import UTC, datetime, timedelta

import pytest
import requests
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.ai.provider import Blocked, Ok, Prompt, QuotaExhausted, RateLimited, Unavailable
from app.ai_providers.gemini import GeminiProvider
from app.ai_providers.keystore import GeminiKey
from app.main import create_app
from app.models import Activity, Draft, Setting
from app.security import TOKEN_HEADER
from tests.test_ai_api import TOKEN, ask, owner, world  # noqa: F401  (fixtures)

KEY = "AIzaSy-test-key-0123456789abcdefghij"
MODEL = "test-model-1"


class Reply:
    def __init__(self, status=200, body=None, bad_json=False):
        self.status_code, self._body, self._bad = status, body, bad_json

    def json(self):
        if self._bad:
            raise ValueError("not json")
        return self._body


def good(text="Hello <CONTACT_1>"):
    return Reply(200, {"candidates": [{"finishReason": "STOP",
                                       "content": {"parts": [{"text": text}]}}]})


def too_many(retry="3s", daily=False):
    details = [{"@type": "type.googleapis.com/google.rpc.RetryInfo", "retryDelay": retry}]
    if daily:
        details.append({"@type": "type.googleapis.com/google.rpc.QuotaFailure", "violations": [
            {"quotaId": "GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]})
    return Reply(429, {"error": {"code": 429, "status": "RESOURCE_EXHAUSTED", "details": details}})


class FakeHttp:
    """Plays back replies, one per call, and records what was sent."""

    def __init__(self, *replies):
        self.replies, self.calls = list(replies), []

    def post(self, url, *, headers, json, timeout, allow_redirects):
        self.calls.append({"url": url, "headers": headers, "json": json, "timeout": timeout,
                           "allow_redirects": allow_redirects})
        if not self.replies:
            raise AssertionError("an unexpected extra call to Google")
        item = self.replies.pop(0)
        if isinstance(item, Exception):
            raise item
        return item


class Store:
    def __init__(self):
        self.items = {}

    def get_password(self, s, u):
        return self.items.get((s, u))

    def set_password(self, s, u, p):
        self.items[(s, u)] = p

    def delete_password(self, s, u):
        del self.items[(s, u)]


def provider(http, key=KEY, sleeps=None):
    return GeminiProvider(lambda: key, MODEL, http=http,
                          sleep=(sleeps.append if sleeps is not None else (lambda s: None)))


PROMPT = Prompt(system="SYSTEM TEXT", user="USER TEXT")


# -- the adapter ----------------------------------------------------------------------------------


def test_a_request_goes_to_one_fixed_google_host_with_the_key_in_a_header_only():
    http = FakeHttp(good())
    assert provider(http).generate(PROMPT) == Ok("Hello <CONTACT_1>")
    call = http.calls[0]
    assert call["url"] == ("https://generativelanguage.googleapis.com/v1beta/models/"
                           f"{MODEL}:generateContent")
    assert call["headers"] == {"x-goog-api-key": KEY} and KEY not in call["url"]
    assert call["allow_redirects"] is False and call["timeout"] <= 60
    assert call["json"]["system_instruction"]["parts"][0]["text"] == "SYSTEM TEXT"
    assert call["json"]["contents"][0]["parts"][0]["text"] == "USER TEXT"


def test_a_model_name_cannot_change_the_address():
    for bad in ("../x", "a/b", "a?b=c", "a b", "", "x" * 81, "-x"):
        with pytest.raises(ValueError):
            GeminiProvider(lambda: KEY, bad)


def test_no_key_means_no_call():
    http = FakeHttp()
    assert isinstance(provider(http, key=None).generate(PROMPT), Unavailable)
    assert http.calls == []


def test_a_daily_quota_is_exhausted_and_is_never_retried():
    http, slept = FakeHttp(too_many(daily=True)), []
    assert provider(http, sleeps=slept).generate(PROMPT) == QuotaExhausted(None)
    assert len(http.calls) == 1 and slept == []


def test_a_rate_limit_of_ten_seconds_or_less_is_retried_once():
    http, slept = FakeHttp(too_many("7s"), good("Second try")), []
    assert provider(http, sleeps=slept).generate(PROMPT) == Ok("Second try")
    assert len(http.calls) == 2 and slept == [7.0]


def test_only_one_retry_ever():
    http, slept = FakeHttp(too_many("2s"), too_many("2s")), []
    assert provider(http, sleeps=slept).generate(PROMPT) == RateLimited(2.0)
    assert len(http.calls) == 2 and slept == [2.0]  # a third call would fail the fake


def test_a_rate_limit_over_ten_seconds_or_without_a_time_is_handed_off_not_retried():
    for reply, wait in ((too_many("11s"), 11.0), (Reply(429, {"error": {}}), None)):
        http, slept = FakeHttp(reply), []
        assert provider(http, sleeps=slept).generate(PROMPT) == RateLimited(wait)
        assert len(http.calls) == 1 and slept == []


@pytest.mark.parametrize("reply, kind", [
    (Reply(400, {"error": {"message": "API key not valid. Pass a valid API key."}}),
     Unavailable),
    (Reply(400, {"error": {"message": "bad request"}}), Unavailable),
    (Reply(401, {}), Unavailable), (Reply(403, {}), Unavailable), (Reply(404, {}), Unavailable),
    (Reply(500, {}), Unavailable), (Reply(503, bad_json=True), Unavailable),
    (Reply(200, bad_json=True), Unavailable), (Reply(200, {"candidates": []}), Unavailable),
    (Reply(200, {"promptFeedback": {"blockReason": "SAFETY"}}), Blocked),
    (Reply(200, {"candidates": [{"finishReason": "SAFETY"}]}), Blocked),
    (Reply(200, {"candidates": [{"finishReason": "MAX_TOKENS",
                                 "content": {"parts": [{"text": "cut of"}]}}]}), Unavailable),
])
def test_every_other_answer_becomes_a_reason_and_never_echoes_the_key(reply, kind):
    result = provider(FakeHttp(reply)).generate(PROMPT)
    assert isinstance(result, kind)
    assert KEY not in repr(result)


def test_a_network_failure_is_unavailable_without_the_error_text():
    result = provider(FakeHttp(requests.ConnectionError(f"boom {KEY}"))).generate(PROMPT)
    assert isinstance(result, Unavailable) and KEY not in repr(result)


def test_thinking_parts_are_left_out_of_the_answer():
    body = {"candidates": [{"finishReason": "STOP", "content": {"parts": [
        {"text": "private reasoning", "thought": True}, {"text": "The answer."}]}}]}
    assert provider(FakeHttp(Reply(200, body))).generate(PROMPT) == Ok("The answer.")


# -- the key ------------------------------------------------------------------------------------


def test_a_key_is_checked_for_shape_and_never_put_in_the_message():
    key = GeminiKey(Store())
    for bad in ("", "short", "has space in the middle of the key value", "é" * 30, "x" * 201):
        with pytest.raises(ValueError) as caught:
            key.set(bad)
        assert bad.strip() == "" or bad not in str(caught.value)
    key.set(f"  {KEY}\n")
    assert key.get() == KEY and key.is_set()
    key.clear()
    key.clear()  # clearing twice is fine
    assert not key.is_set()


# -- the settings and the gate ------------------------------------------------------------------


@pytest.fixture
def gem(settings, make_google, session_factory, make_sync, world):  # noqa: F811
    google, _ = make_google()
    store, http = Store(), FakeHttp()

    def build(*replies, key_in_store=False):
        http.replies = list(replies)
        if key_in_store:
            store.items[("PrepPilot", "gemini-api-key")] = KEY
        app = create_app(settings, token=TOKEN, google=google, session_factory=session_factory,
                         sync=make_sync(), gemini_key=GeminiKey(store), gemini_http=http)
        client = TestClient(app, base_url=settings.origin, headers={TOKEN_HEADER: TOKEN})
        return client, http, store
    return build


def enable(client, model=MODEL, outcome="ok"):
    client.post("/api/settings/gemini-key", json={"key": KEY})
    client.put("/api/settings/gemini", json={"model": model, "terms": {
        "checked_on": datetime.now(UTC).date().isoformat(), "outcome": outcome}})


def names(client):
    return [p["name"] for p in client.get("/api/ai/providers").json()["providers"]]


def test_gemini_is_off_until_a_key_a_model_and_an_ok_terms_record_are_all_set(gem):
    client, http, _ = gem()
    assert names(client) == ["claude_handoff"]
    status = client.get("/api/settings/gemini").json()
    assert status["enabled"] is False and len(status["missing"]) == 3
    client.post("/api/settings/gemini-key", json={"key": KEY})
    assert names(client) == ["claude_handoff"]
    client.put("/api/settings/gemini", json={"model": MODEL})
    assert names(client) == ["claude_handoff"]
    today = datetime.now(UTC).date().isoformat()
    client.put("/api/settings/gemini", json={"terms": {"checked_on": today, "outcome": "not_ok"}})
    assert names(client) == ["claude_handoff"]
    client.put("/api/settings/gemini", json={"terms": {"checked_on": today, "outcome": "ok"}})
    assert names(client) == ["gemini", "claude_handoff"]
    assert http.calls == []  # turning it on calls nothing


def test_the_key_is_never_returned_or_stored_outside_the_keyring(gem, session_factory, caplog):
    caplog.set_level(logging.DEBUG)
    client, _, store = gem()
    responses = [client.post("/api/settings/gemini-key", json={"key": KEY}),
                 client.get("/api/settings/gemini"), client.delete("/api/settings/gemini-key")]
    client.post("/api/settings/gemini-key", json={"key": KEY})
    responses += [client.get("/api/settings/gemini"), client.get("/api/ai/providers"),
                  client.get("/api/settings")]
    assert all(KEY not in r.text for r in responses)
    assert client.get("/api/settings/gemini").json()["key_set"] is True
    assert store.items[("PrepPilot", "gemini-api-key")] == KEY
    assert KEY not in caplog.text
    with session_factory() as s:
        assert KEY not in str([r.value for r in s.scalars(select(Setting)).all()])


def test_a_key_can_be_replaced_and_cleared(gem):
    client, _, store = gem()
    assert client.post("/api/settings/gemini-key", json={"key": "nope"}).status_code == 422
    assert client.delete("/api/settings/gemini-key").json()["key_set"] is False
    client.post("/api/settings/gemini-key", json={"key": KEY})
    assert client.delete("/api/settings/gemini-key").json()["key_set"] is False
    assert store.items == {}


def test_the_terms_record_needs_a_real_recent_day_and_the_model_a_safe_name(gem):
    client, _, _ = gem()
    today = datetime.now(UTC).date()
    for day in (today + timedelta(days=3), today - timedelta(days=400)):
        r = client.put("/api/settings/gemini", json={"terms": {
            "checked_on": day.isoformat(), "outcome": "ok"}})
        assert r.status_code == 422
    maybe = client.put("/api/settings/gemini", json={"terms": {
        "checked_on": "2026-12-01", "outcome": "maybe"}})
    assert maybe.status_code == 422
    assert client.put("/api/settings/gemini", json={"model": "../../x"}).status_code == 422
    assert client.put("/api/settings/gemini", json={"surprise": 1}).status_code == 422
    assert client.put("/api/settings/gemini", json={"model": MODEL}).json()["model"] == MODEL
    assert client.put("/api/settings/gemini", json={"clear_model": True}).json()["model"] is None


def test_every_new_settings_route_needs_the_session_token(gem):
    client, _, _ = gem()
    wrong = {TOKEN_HEADER: "wrong"}
    for method, path in (("GET", "/api/settings/gemini"), ("POST", "/api/settings/gemini-key"),
                         ("DELETE", "/api/settings/gemini-key"), ("PUT", "/api/settings/gemini"),
                         ("PUT", "/api/settings/ai-provider")):
        assert client.request(method, path, json={}, headers=wrong).status_code == 401, path


def test_the_preferred_provider_sets_the_order_and_the_default(gem):
    client, _, _ = gem()
    enable(client)
    assert client.get("/api/ai/providers").json()["default"] == "gemini"
    client.put("/api/settings/ai-provider", json={"first": "claude_handoff"})
    body = client.get("/api/ai/providers").json()
    assert [p["name"] for p in body["providers"]] == ["claude_handoff", "gemini"]
    assert body["default"] == "claude_handoff"


# -- a request that uses Gemini ----------------------------------------------------------------


def request_draft(client, **over):
    shown = ask(client, provider="gemini", **over).json()
    return ask(client, "/api/ai/drafts", provider="gemini", approved=True,
               prompt_sha256=shown["prompt_sha256"], **over), shown


def test_the_preview_names_gemini_and_calls_nothing(gem):
    client, http, _ = gem()
    enable(client)
    shown = ask(client, provider="gemini").json()
    assert shown["provider"]["label"] == "Gemini (Google)" and shown["provider"]["external"] is True
    assert shown["provider"]["requires_handoff"] is False
    assert http.calls == []


def test_an_approved_request_sends_only_the_masked_prompt_and_unmasks_the_answer(
        gem, session_factory):
    client, http, _ = gem(good("Hi <CONTACT_1>, checking in on my application."))
    enable(client)
    made, shown = request_draft(client)
    assert made.status_code == 201
    body = made.json()
    assert body["draft"]["text"] == "Hi Asha Rao, checking in on my application."
    assert "handoff_required" not in body and body["draft"]["waiting_for_reply"] is False
    assert len(http.calls) == 1
    sent = http.calls[0]["json"]
    out = (sent["system_instruction"]["parts"][0]["text"] + "\n\n"
           + sent["contents"][0]["parts"][0]["text"])
    assert out == shown["prompt"]  # exactly what the preview showed
    assert "Asha Rao" not in out and "asha@acme.example" not in out and "+1555" not in out
    with session_factory() as s:
        draft = s.scalars(select(Draft)).one()
        assert draft.provider == "gemini" and "mask_map" not in draft.context_manifest
        assert KEY not in str(draft.context_manifest)
        act = [a for a in s.scalars(select(Activity)).all() if a.type == "ai_request_approved"]
    assert act[0].payload["provider"] == "gemini"


def test_gemini_is_never_called_without_an_approval_or_with_a_changed_preview(gem):
    client, http, _ = gem(good())
    enable(client)
    ask(client, provider="gemini")
    assert ask(client, "/api/ai/drafts", provider="gemini").status_code == 422
    stale = ask(client, "/api/ai/drafts", provider="gemini", approved=True, prompt_sha256="0" * 64)
    assert stale.status_code == 409
    assert http.calls == []


def test_a_quota_limit_leaves_no_draft_pauses_gemini_and_offers_the_handoff(gem, session_factory):
    client, http, _ = gem(too_many(daily=True))
    enable(client)
    made, _ = request_draft(client)
    assert made.status_code == 503 and made.json()["fallback"] == "claude_handoff"
    with session_factory() as s:
        assert s.scalars(select(Draft)).all() == []
    providers = client.get("/api/ai/providers").json()
    assert [p["name"] for p in providers["providers"]] == ["claude_handoff"]
    paused = providers["paused"][0]
    until = datetime.fromisoformat(paused["until"])
    assert timedelta(hours=23) < until - datetime.now(UTC) <= timedelta(hours=24, minutes=1)
    # Asking for Gemini again is refused, not sent.
    again = ask(client, provider="gemini")
    assert again.status_code == 422 and len(http.calls) == 1


def test_after_a_fallback_the_handoff_needs_its_own_approval(gem):
    client, http, _ = gem(too_many(daily=True))
    enable(client)
    request_draft(client)
    shown = ask(client, provider="claude_handoff").json()
    refused = ask(client, "/api/ai/drafts", provider="claude_handoff",
                  prompt_sha256=shown["prompt_sha256"])
    assert refused.status_code == 422
    ok = ask(client, "/api/ai/drafts", provider="claude_handoff", approved=True,
             prompt_sha256=shown["prompt_sha256"])
    assert ok.status_code == 201 and ok.json()["handoff_required"] is True
    assert len(http.calls) == 1


def test_a_rate_limit_that_clears_on_the_one_retry_gives_a_draft(gem, monkeypatch):
    monkeypatch.setattr("time.sleep", lambda s: None)
    client, http, _ = gem(too_many("1s"), good("After a wait."))
    enable(client)
    made, _ = request_draft(client)
    assert made.status_code == 201 and made.json()["draft"]["text"] == "After a wait."
    assert len(http.calls) == 2


def test_a_long_rate_limit_hands_off_without_pausing_gemini(gem, session_factory):
    client, http, _ = gem(too_many("40s"))
    enable(client)
    made, _ = request_draft(client)
    assert made.status_code == 503 and made.json()["retry_after"] == 40.0
    assert len(http.calls) == 1
    assert names(client) == ["gemini", "claude_handoff"]  # a short limit does not switch it off


def test_a_blocked_or_unavailable_answer_gives_the_right_status_and_no_draft(gem, session_factory):
    client, _, _ = gem(Reply(200, {"promptFeedback": {"blockReason": "SAFETY"}}),
                       Reply(503, {}))
    enable(client)
    assert request_draft(client)[0].status_code == 422
    unavailable, _ = request_draft(client)
    assert unavailable.status_code == 502 and unavailable.json()["fallback"] == "claude_handoff"
    with session_factory() as s:
        assert s.scalars(select(Draft)).all() == []


# -- where the network code lives --------------------------------------------------------------


def test_only_the_gemini_adapter_imports_an_http_library_among_the_ai_files():
    app = pathlib.Path(__file__).resolve().parents[1] / "app"
    pattern = re.compile(
        r"^\s*(?:import|from)\s+(requests|httpx|urllib|http\.client|socket|aiohttp)\b", re.M)
    found = sorted(str(p.relative_to(app)).replace("\\", "/")
                   for folder in ("ai", "ai_providers") for p in (app / folder).glob("*.py")
                   if pattern.search(p.read_text(encoding="utf-8")))
    assert found == ["ai_providers/gemini.py"]
    host_uses = [p.name for p in (app / "ai_providers").glob("*.py")
                 if "googleapis.com" in p.read_text(encoding="utf-8")]
    assert host_uses == ["gemini.py"]
