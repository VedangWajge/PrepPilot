"""Tests for the pure parts of the feasibility client. No network, no Google.

Run with the backend's packages installed:  pytest job-tracker/feasibility
"""

from __future__ import annotations

import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))
import run_feasibility as rf  # noqa: E402


def test_a_finished_call_returns_the_scripts_answer():
    out = rf.parse_run_reply(200, {"done": True, "response": {"result": {"ok": True}}})
    assert out.ok and out.result == {"ok": True}


def test_a_script_error_is_reported_without_the_whole_body():
    body = {"done": True, "error": {"message": "x", "details": [{"errorMessage": "boom"}]}}
    out = rf.parse_run_reply(200, body)
    assert not out.ok and out.error == "script error: boom"


def test_an_http_error_names_the_status():
    out = rf.parse_run_reply(403, {"error": {"message": "The caller does not have permission"}})
    assert not out.ok and out.error == "HTTP 403: The caller does not have permission"


def test_an_unfinished_call_is_not_success():
    assert not rf.parse_run_reply(200, {"done": False}).ok


def test_script_said_checks_a_key_of_the_result():
    ok = rf.CallResult(ok=True, result={"error": "busy"})
    assert rf.script_said(ok, "error", "busy")
    assert not rf.script_said(ok, "error", "conflict")
    assert not rf.script_said(rf.CallResult(ok=False, error="x"), "error", "busy")


def test_scopes_file_ignores_blank_lines_and_comments(tmp_path):
    f = tmp_path / "scopes.txt"
    f.write_text("# from the manifest\nhttps://a\n\n  https://b  \n", encoding="utf-8")
    assert rf.read_scopes(f) == ["https://a", "https://b"]


def test_the_report_lists_each_check_and_the_scopes():
    report = rf.Report(scopes=["https://a"])
    report.add("one", True, "fine")
    report.add("two", False, "bad")
    text = rf.render(report, "dev mode")
    assert "| one | PASS | fine |" in text and "| two | FAIL | bad |" in text
    assert "- `https://a`" in text


class FakeScript:
    """Stands in for scripts.run: a one-cell sheet with the same rules as FeasibilityTest.js."""

    def __init__(self, cell="orig", lock_busy=False):
        self.cell, self.lock_busy, self.calls = cell, lock_busy, []

    def __call__(self, token, script_id, function, parameters, dev_mode):
        self.calls.append(function)
        ok = rf.CallResult
        if function == "feasibilityPing":
            return ok(ok=True, result={"ok": True})
        if function == "feasibilityProps":
            return ok(ok=True, result={"ok": True})
        if function == "feasibilityRead":
            return ok(ok=True, result={"ok": True, "value": self.cell})
        if function == "feasibilityHoldLock":
            return ok(ok=True, result={"ok": True})
        if function == "feasibilityWrite":
            _, expected, value = parameters
            if self.lock_busy:
                return ok(ok=True, result={"ok": False, "error": "busy"})
            if self.cell != expected:
                return ok(ok=True, result={"ok": False, "error": "conflict"})
            self.cell = value
            return ok(ok=True, result={"ok": True})
        raise AssertionError(function)


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(rf.time, "sleep", lambda s: None)


def test_a_healthy_script_passes_every_check_and_the_cell_is_put_back(monkeypatch):
    fake = FakeScript(cell="orig", lock_busy=False)
    monkeypatch.setattr(rf, "call", fake)
    # With a free lock the "busy" check cannot pass, so it is the one expected failure.
    report = rf.run_checks("t", "s", "app-1", True, copy_probe=False)
    failed = [s.name for s in report.steps if not s.passed]
    assert failed == [rf.LOCK_STEP]
    assert fake.cell == "orig"  # the write the lock check made was undone


def test_a_busy_lock_is_recognised_and_nothing_is_left_changed(monkeypatch):
    holding = threading.Event()

    class Busy(FakeScript):
        def __call__(self, token, script_id, function, parameters, dev_mode):
            if function == "feasibilityHoldLock":
                holding.set()
            # A write made while the hold call is running finds the lock taken.
            self.lock_busy = holding.is_set() and function == "feasibilityWrite"
            return super().__call__(token, script_id, function, parameters, dev_mode)

    fake = Busy(cell="orig")
    monkeypatch.setattr(rf, "call", fake)
    # The real client sleeps 5 s so the hold call can start; here it waits for it to start.
    monkeypatch.setattr(rf.time, "sleep", lambda s: holding.wait(5))
    report = rf.run_checks("t", "s", "app-1", True, copy_probe=False)
    assert all(s.passed for s in report.steps), [s for s in report.steps if not s.passed]
    assert fake.cell == "orig"


def test_a_failed_first_call_stops_the_run(monkeypatch):
    monkeypatch.setattr(rf, "call", lambda *a: rf.CallResult(ok=False, error="HTTP 403: nope"))
    report = rf.run_checks("t", "s", "app-1", True, copy_probe=False)
    assert [s.passed for s in report.steps] == [False, False]
    assert "HTTP 403" in report.steps[0].detail
