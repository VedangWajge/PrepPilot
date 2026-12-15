import time

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.security import TOKEN_HEADER
from tests.conftest import TOKEN
from tests.sheet_helpers import row, sheet

SHEET = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde"


def test_settings_start_empty(client):
    assert client.get("/api/settings").json() == {"sheet_id": None}


def test_the_sheet_can_be_set_from_its_link_or_its_id(client):
    link = f"https://docs.google.com/spreadsheets/d/{SHEET}/edit?gid=0#gid=0"
    assert client.put("/api/settings", json={"sheet_id": link}).json() == {"sheet_id": SHEET}
    assert client.put("/api/settings", json={"sheet_id": SHEET}).json() == {"sheet_id": SHEET}
    assert client.get("/api/settings").json() == {"sheet_id": SHEET}


@pytest.mark.parametrize("bad", ["", "short", "https://evil.example/spreadsheets/d/" + SHEET,
                                 SHEET + "/../../x", "a b c " * 10])
def test_anything_that_is_not_a_sheet_id_is_refused(client, bad):
    r = client.put("/api/settings", json={"sheet_id": bad})
    assert r.status_code == 422
    assert r.headers["content-type"].startswith("application/problem+json")
    assert client.get("/api/settings").json() == {"sheet_id": None}


def test_unknown_settings_are_refused(client):
    assert client.put("/api/settings", json={"surprise": 1}).status_code == 422


def test_syncing_before_setup_says_what_is_missing(client):
    r = client.post("/api/sync/sheet")
    assert r.status_code == 409 and "No Sheet" in r.json()["detail"]
    status = client.get("/api/system/status").json()["sync"]
    assert status == {"ready": False, "not_ready_reason": "No Sheet has been set.",
                      "last_run": None}


def test_a_sync_through_the_api(client, reader):
    client.put("/api/settings", json={"sheet_id": SHEET})
    reader.values = sheet(row(1), row(2, "Globex"))
    r = client.post("/api/sync/sheet")
    assert r.status_code == 200
    assert (r.json()["created"], r.json()["rows_seen"]) == (2, 2)
    again = client.post("/api/sync/sheet").json()
    assert (again["created"], again["updated"]) == (0, 0)
    runs = client.get("/api/sync/runs").json()
    assert len(runs) == 2 and runs[0]["id"] == again["id"]
    status = client.get("/api/system/status").json()["sync"]
    assert status["ready"] is True and status["last_run"]["id"] == again["id"]


def test_a_failed_sync_is_a_502_problem_and_is_recorded(client, reader):
    client.put("/api/settings", json={"sheet_id": SHEET})
    reader.error = RuntimeError("Sheets API is down")
    r = client.post("/api/sync/sheet")
    assert r.status_code == 502
    assert r.headers["content-type"].startswith("application/problem+json")
    assert "Sheets API is down" in r.json()["detail"]
    assert "Sheets API is down" in client.get("/api/sync/runs").json()[0]["error"]


def test_not_connected_to_google_is_a_409(settings, make_google, session_factory, make_sync):
    google, _ = make_google()
    app = create_app(settings, token=TOKEN, google=google, session_factory=session_factory,
                     sync=make_sync(connected=False))
    c = TestClient(app, base_url=settings.origin, headers={TOKEN_HEADER: TOKEN})
    r = c.post("/api/sync/sheet")
    assert r.status_code == 409 and "Google" in r.json()["detail"]


def test_the_runs_limit_is_bounded(client):
    assert client.get("/api/sync/runs?limit=0").status_code == 200
    assert client.get("/api/sync/runs?limit=100000").status_code == 200


def test_the_sync_routes_need_the_token(client):
    for method, path in (("post", "/api/sync/sheet"), ("get", "/api/sync/runs"),
                         ("get", "/api/settings")):
        r = getattr(client, method)(path, headers={TOKEN_HEADER: "wrong"})
        assert r.status_code == 401, path


def test_the_app_syncs_in_the_background_while_it_is_open(
    settings, make_google, session_factory, make_sync, reader
):
    from dataclasses import replace

    google, _ = make_google()
    with session_factory() as s, s.begin():
        from app.settings_store import SHEET_ID, set_setting

        set_setting(s, SHEET_ID, SHEET)
    reader.values = sheet(row(1))
    app = create_app(replace(settings, sync_interval_seconds=0.05), token=TOKEN, google=google,
                     session_factory=session_factory, sync=make_sync())
    with TestClient(app, base_url=settings.origin):  # entering runs start-up
        deadline = time.time() + 5
        while len(reader.calls) < 2 and time.time() < deadline:
            time.sleep(0.02)
    assert len(reader.calls) >= 2


def test_a_failing_background_sync_does_not_stop_the_loop(
    settings, make_google, session_factory, make_sync, reader
):
    from dataclasses import replace

    from app.settings_store import SHEET_ID, set_setting

    google, _ = make_google()
    with session_factory() as s, s.begin():
        set_setting(s, SHEET_ID, SHEET)
    reader.error = RuntimeError("temporary")
    app = create_app(replace(settings, sync_interval_seconds=0.05), token=TOKEN, google=google,
                     session_factory=session_factory, sync=make_sync())
    with TestClient(app, base_url=settings.origin):
        deadline = time.time() + 5
        while len(reader.calls) < 3 and time.time() < deadline:
            time.sleep(0.02)
    assert len(reader.calls) >= 3
