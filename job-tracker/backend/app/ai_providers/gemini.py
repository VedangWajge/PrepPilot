"""The Gemini adapter: one approved prompt in, one answer or a reason out (spec 10.1, decision C1).

Plain HTTPS to one fixed Google host with the `requests` library, no SDK. The key is read at call
time and sent in a header, never in the address, and never logged or echoed in an error. There is no
retry loop: one retry after a rate limit when Google asks for 10 seconds or less, and nothing
after a quota limit. Tests use a fake HTTP session: no live call is ever made in CI.
"""

from __future__ import annotations

import re
import time
from collections.abc import Callable
from typing import Any, Protocol

import requests

from app.ai.provider import (
    Blocked,
    GenerationResult,
    Ok,
    Prompt,
    QuotaExhausted,
    RateLimited,
    Unavailable,
)

HOST = "generativelanguage.googleapis.com"
MODEL_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$")
MAX_RETRY_WAIT = 10.0  # seconds: a longer wait goes to the hand-off instead
MAX_OUTPUT_TOKENS = 2048
TIMEOUT = 60
BLOCKED_FINISH = {"SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY"}


class Http(Protocol):
    def post(self, url: str, *, headers: dict[str, str], json: dict[str, Any], timeout: float,
             allow_redirects: bool) -> Any: ...


def valid_model(name: str) -> bool:
    return bool(MODEL_PATTERN.match(name))


def _seconds(value: Any) -> float | None:
    """A Google duration such as "12s" or "12.5s"."""
    if isinstance(value, str) and re.fullmatch(r"\d+(?:\.\d+)?s", value):
        return float(value[:-1])
    return None


def _quota_details(body: Any) -> tuple[bool, float | None]:
    """(is it a daily quota, how long Google says to wait) from a 429 body."""
    daily, wait = False, None
    details = body.get("error", {}).get("details", []) if isinstance(body, dict) else []
    for item in details if isinstance(details, list) else []:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("@type", ""))
        if kind.endswith("RetryInfo"):
            wait = _seconds(item.get("retryDelay"))
        if kind.endswith("QuotaFailure"):
            for v in item.get("violations", []) or []:
                text = (f"{v.get('quotaId', '')} {v.get('quotaMetric', '')}"
                        if isinstance(v, dict) else "")
                if re.search(r"PerDay|per_day|daily", text, re.I):
                    daily = True
    return daily, wait


class GeminiProvider:
    name = "gemini"
    label = "Gemini (Google)"
    external = True
    requires_handoff = False

    def __init__(self, key: Callable[[], str | None], model: str, http: Http | None = None,
                 sleep: Callable[[float], None] = time.sleep) -> None:
        if not valid_model(model):
            raise ValueError("That is not a valid model name.")
        self._key = key
        self._model = model
        self._http: Http = http or requests  # type: ignore[assignment]
        self._sleep = sleep

    def generate(self, prompt: Prompt) -> GenerationResult:
        result = self._once(prompt)
        if (isinstance(result, RateLimited) and result.retry_after is not None
                and result.retry_after <= MAX_RETRY_WAIT):
            self._sleep(result.retry_after)
            return self._once(prompt)  # the one retry; whatever it says is final
        return result

    def _once(self, prompt: Prompt) -> GenerationResult:
        key = self._key()
        if not key:
            return Unavailable("No Gemini key is stored.")
        url = f"https://{HOST}/v1beta/models/{self._model}:generateContent"
        body = {
            "system_instruction": {"parts": [{"text": prompt.system}]},
            "contents": [{"role": "user", "parts": [{"text": prompt.user}]}],
            "generationConfig": {"maxOutputTokens": MAX_OUTPUT_TOKENS},
        }
        try:
            response = self._http.post(url, headers={"x-goog-api-key": key}, json=body,
                                       timeout=TIMEOUT, allow_redirects=False)
        except requests.RequestException:
            return Unavailable("Couldn't reach Google. Check the connection.")
        return self._read(response)

    def _read(self, response: Any) -> GenerationResult:
        status = response.status_code
        try:
            data = response.json()
        except ValueError:
            data = None
        if status == 429:
            daily, wait = _quota_details(data)
            return QuotaExhausted(None) if daily else RateLimited(wait)
        if status in (401, 403):
            return Unavailable("Google refused the key. Replace it in Settings.")
        if status == 404:
            return Unavailable("Google doesn't know that model name. Check it in Settings.")
        if status == 400:
            text = str(data.get("error", {}).get("message", "")) if isinstance(data, dict) else ""
            if "API key" in text:
                return Unavailable("Google refused the key. Replace it in Settings.")
            return Unavailable("Google rejected the request. Check the model name in Settings.")
        if status >= 500 or status != 200 or not isinstance(data, dict):
            return Unavailable("Google's service had a problem. Try again later.")
        return self._answer(data)

    @staticmethod
    def _answer(data: dict[str, Any]) -> GenerationResult:
        reason = (data.get("promptFeedback") or {}).get("blockReason")
        if reason:
            return Blocked(f"Google blocked the request ({reason}).")
        candidates = data.get("candidates") or []
        first = candidates[0] if candidates and isinstance(candidates[0], dict) else {}
        finish = str(first.get("finishReason", ""))
        if finish in BLOCKED_FINISH:
            return Blocked(f"Google stopped the answer ({finish}).")
        parts = (first.get("content") or {}).get("parts") or []
        text = "".join(p.get("text", "") for p in parts
                       if isinstance(p, dict) and not p.get("thought")).strip()
        if not text:
            return Unavailable("Google gave an empty answer.")
        if finish == "MAX_TOKENS":
            return Unavailable("The answer was cut off. Try again or use Claude.")
        return Ok(text)
