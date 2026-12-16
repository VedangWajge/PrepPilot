"""THROWAWAY client for the scripts.run feasibility test (spec 8.7, #36). Not part of the app.

It signs in with exactly the scopes you list in a file, calls FeasibilityTest.js in a COPY of the
Sheet through the Apps Script API, and prints a results block to paste into #36. It never prints
a token or a cell's contents, other than the one test cell it writes and puts back.

    python job-tracker/feasibility/run_feasibility.py --script-id <ID> --app-id <row's App ID> \
        --scopes-file scopes.txt [--deployed] [--keep-token] [--copy-probe]
    python job-tracker/feasibility/run_feasibility.py --check-token   # R3: does the token last?
    python job-tracker/feasibility/run_feasibility.py --forget        # revoke and delete the token

Run it with the repo's virtual environment so the backend's packages are available. The refresh
token is stored only with --keep-token, under its own keyring name, and --forget removes it.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import keyring
import requests
from google.auth.transport.requests import Request
from google.oauth2.credentials import Credentials

RUN_URL = "https://script.googleapis.com/v1/scripts/{script_id}:run"
TOKEN_URI = "https://oauth2.googleapis.com/token"
REVOKE_URI = "https://oauth2.googleapis.com/revoke"
TOKENINFO_URI = "https://oauth2.googleapis.com/tokeninfo"
KEYRING_SERVICE = "PrepPilot-feasibility"
KEYRING_USER = "refresh-token"
HOLD_SECONDS = 40  # longer than the 30 s the real functions wait, so the second caller sees "busy"
TEST_VALUE = "feasibility-test"
LOCK_STEP = "Shared lock: a second caller is told 'busy' (and writes nothing)"


@dataclass
class CallResult:
    """What one scripts.run call returned."""

    ok: bool  # the call itself worked (the script may still have answered ok:false)
    result: Any = None
    error: str | None = None
    seconds: float = 0.0


@dataclass
class Step:
    name: str
    passed: bool
    detail: str


@dataclass
class Report:
    steps: list[Step] = field(default_factory=list)
    scopes: list[str] = field(default_factory=list)

    def add(self, name: str, passed: bool, detail: str) -> None:
        self.steps.append(Step(name, passed, detail))


def parse_run_reply(status: int, body: dict[str, Any]) -> CallResult:
    """Turns a scripts.run HTTP reply into a CallResult. Pure, so it is tested without a network."""
    if status != 200:
        message = (body.get("error") or {}).get("message") or f"HTTP {status}"
        return CallResult(ok=False, error=f"HTTP {status}: {message}")
    if "error" in body:
        err = body["error"]
        details = err.get("details") or [{}]
        detail = details[0].get("errorMessage") or err.get("message") or "script error"
        return CallResult(ok=False, error=f"script error: {detail}")
    if not body.get("done", False):
        return CallResult(ok=False, error="the call did not finish")
    return CallResult(ok=True, result=(body.get("response") or {}).get("result"))


def call(
    token: str, script_id: str, function: str, parameters: list[Any], dev_mode: bool
) -> CallResult:
    started = time.monotonic()
    try:
        reply = requests.post(
            RUN_URL.format(script_id=script_id),
            headers={"Authorization": f"Bearer {token}"},
            json={"function": function, "parameters": parameters, "devMode": dev_mode},
            timeout=180,
        )
        body = reply.json() if reply.content else {}
        outcome = parse_run_reply(reply.status_code, body)
    except (requests.RequestException, ValueError) as exc:
        outcome = CallResult(ok=False, error=f"{type(exc).__name__}")
    outcome.seconds = time.monotonic() - started
    return outcome


def script_said(outcome: CallResult, key: str, expected: Any) -> bool:
    answer = outcome.result
    return bool(outcome.ok and isinstance(answer, dict) and answer.get(key) == expected)


def render(report: Report, mode: str) -> str:
    lines = [f"## scripts.run feasibility results ({mode})", "",
             "| Check | Result | Detail |", "|---|---|---|"]
    for s in report.steps:
        lines.append(f"| {s.name} | {'PASS' if s.passed else 'FAIL'} | {s.detail} |")
    lines += ["", "### Scopes the token was granted (what a scripts.run caller must hold)"]
    lines += [f"- `{scope}`" for scope in report.scopes] or ["- (not read)"]
    return "\n".join(lines)


# -- sign-in -----------------------------------------------------------------------------------


def read_scopes(path: Path) -> list[str]:
    scopes = [ln.strip() for ln in path.read_text(encoding="utf-8").splitlines()]
    return [s for s in scopes if s and not s.startswith("#")]


def default_client_file() -> Path:
    base = os.environ.get("LOCALAPPDATA") or str(Path.home() / ".local" / "share")
    return Path(base) / "PrepPilot" / "google_client.json"


def sign_in(client_file: Path, scopes: list[str]) -> Credentials:
    from google_auth_oauthlib.flow import InstalledAppFlow

    config = json.loads(client_file.read_text(encoding="utf-8"))
    flow = InstalledAppFlow.from_client_config(config, scopes)
    flow.run_local_server(port=0, open_browser=True)
    return flow.credentials


def client_parts(client_file: Path) -> tuple[str, str]:
    block = json.loads(client_file.read_text(encoding="utf-8"))
    block = block.get("installed") or block.get("web") or {}
    return block["client_id"], block["client_secret"]


def credentials_from_refresh(client_file: Path, refresh_token: str) -> Credentials:
    client_id, client_secret = client_parts(client_file)
    creds = Credentials(None, refresh_token=refresh_token, token_uri=TOKEN_URI,
                        client_id=client_id, client_secret=client_secret)
    creds.refresh(Request())
    return creds


def granted_scopes(token: str) -> list[str]:
    reply = requests.get(TOKENINFO_URI, params={"access_token": token}, timeout=15)
    return sorted(str(reply.json().get("scope", "")).split()) if reply.status_code == 200 else []


# -- the test ----------------------------------------------------------------------------------


def run_checks(token: str, script_id: str, app_id: str, dev_mode: bool, copy_probe: bool) -> Report:
    report = Report()

    def go(function: str, *params: Any) -> CallResult:
        return call(token, script_id, function, list(params), dev_mode)

    ping = go("feasibilityPing")
    report.add("Authenticated call (apiPing-style)", script_said(ping, "ok", True),
               f"{ping.seconds:.1f}s" if ping.ok else str(ping.error))
    if not ping.ok:
        report.add("Stopped", False, "The first call failed, so no other check was run.")
        return report

    props = go("feasibilityProps")
    report.add("Script Properties write (needed by onEdit)", script_said(props, "ok", True),
               str(props.error or "written and removed"))

    start = go("feasibilityRead", app_id)
    if not script_said(start, "ok", True):
        report.add("Read the test cell", False, str(start.error or start.result))
        return report
    original = start.result["value"]
    report.add("Read the test cell", True, "found the row by its App ID")

    stale = go("feasibilityWrite", app_id, "not-the-live-value", TEST_VALUE)
    report.add("Conflict: a wrong expected value writes nothing",
               script_said(stale, "error", "conflict"),
               str(stale.error or (stale.result or {}).get("error")))
    unchanged = go("feasibilityRead", app_id)
    same = unchanged.ok and unchanged.result.get("value") == original
    report.add("...and the cell is unchanged", same, "")

    wrote = go("feasibilityWrite", app_id, original, TEST_VALUE)
    report.add("Optimistic write with the right expected value", script_said(wrote, "ok", True),
               f"{wrote.seconds:.1f}s" if wrote.ok else str(wrote.error))
    restored = go("feasibilityWrite", app_id, TEST_VALUE, original)
    report.add("Cell put back to its original value", script_said(restored, "ok", True), "")

    report.steps.append(lock_check(token, script_id, app_id, dev_mode, original))

    if copy_probe:
        copied = go("feasibilityCopyProbe")
        note = "made 'feasibility probe copy': delete it by hand"
        report.add("Spreadsheet.copy through the API", script_said(copied, "ok", True),
                   note if copied.ok else str(copied.error))
    return report


def lock_check(token: str, script_id: str, app_id: str, dev_mode: bool, original: Any) -> Step:
    """One call holds the script lock; a second write must answer 'busy' after about 30 s."""
    held: dict[str, CallResult] = {}

    def hold() -> None:
        held["r"] = call(token, script_id, "feasibilityHoldLock", [HOLD_SECONDS], dev_mode)

    thread = threading.Thread(target=hold)
    thread.start()
    time.sleep(5)  # let the first call take the lock
    waited = call(token, script_id, "feasibilityWrite", [app_id, original, TEST_VALUE], dev_mode)
    thread.join()
    busy = script_said(waited, "error", "busy")
    if script_said(waited, "ok", True):  # the lock was free, so the write really happened: undo it
        call(token, script_id, "feasibilityWrite", [app_id, TEST_VALUE, original], dev_mode)
    detail = f"waited {waited.seconds:.0f}s before the answer" if waited.ok else str(waited.error)
    return Step(LOCK_STEP, busy, detail)


# -- main --------------------------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument("--script-id")
    p.add_argument("--app-id", help="the App ID (column R) of one row in the COPY")
    p.add_argument("--scopes-file", type=Path, help="one OAuth scope per line")
    p.add_argument("--client-file", type=Path, default=default_client_file())
    p.add_argument("--deployed", action="store_true",
                   help="call the API-executable deployment instead of the latest saved code")
    p.add_argument("--keep-token", action="store_true",
                   help="store the refresh token for --check-token")
    p.add_argument("--copy-probe", action="store_true",
                   help="also test Spreadsheet.copy (makes one file)")
    p.add_argument("--check-token", action="store_true", help="try the stored refresh token (R3)")
    p.add_argument("--forget", action="store_true", help="revoke and delete the stored token")
    a = p.parse_args(argv)

    if a.forget:
        stored = keyring.get_password(KEYRING_SERVICE, KEYRING_USER)
        if stored:
            requests.post(REVOKE_URI, data={"token": stored}, timeout=10)
            keyring.delete_password(KEYRING_SERVICE, KEYRING_USER)
        print("The feasibility token is revoked and removed." if stored else "No stored token.")
        return 0

    if a.check_token:
        stored = keyring.get_password(KEYRING_SERVICE, KEYRING_USER)
        if not stored:
            print("No stored token. Run the test with --keep-token first.")
            return 2
        try:
            credentials_from_refresh(a.client_file, stored)
        except Exception as exc:  # google-auth raises RefreshError for an expired token
            print(f"R3: the refresh token no longer works ({type(exc).__name__}).")
            return 1
        print("R3: the refresh token still works.")
        return 0

    if not (a.script_id and a.app_id and a.scopes_file):
        p.error("--script-id, --app-id and --scopes-file are required")
    scopes = read_scopes(a.scopes_file)
    if not scopes:
        p.error("the scopes file is empty")

    creds = sign_in(a.client_file, scopes)
    if a.keep_token and creds.refresh_token:
        keyring.set_password(KEYRING_SERVICE, KEYRING_USER, creds.refresh_token)
    report = run_checks(creds.token, a.script_id, a.app_id, not a.deployed, a.copy_probe)
    report.scopes = granted_scopes(creds.token)
    mode = "deployed API executable" if a.deployed else "dev mode: latest saved code"
    print(render(report, mode))
    return 0 if all(s.passed for s in report.steps) else 1


if __name__ == "__main__":
    sys.exit(main())
