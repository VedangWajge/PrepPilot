def test_system_status_before_connecting(client):
    body = client.get("/api/system/status").json()
    assert body["google"] == {"connected": False, "account": None, "client_configured": False}


def test_connect_without_a_client_file_is_a_409_problem_that_says_what_to_do(client):
    r = client.post("/api/google/connect")
    assert r.status_code == 409
    assert r.headers["content-type"].startswith("application/problem+json")
    assert "client" in r.json()["detail"]


def test_connect_then_status_then_disconnect(client, client_file):
    assert client.post("/api/google/connect").json()["connected"] is True
    assert client.get("/api/system/status").json()["google"]["connected"] is True
    r = client.post("/api/google/disconnect").json()
    assert r["revoked"] is True and r["connected"] is False


def test_the_api_never_returns_secrets(client, client_file):
    client.post("/api/google/connect")
    for text in (client.get("/api/system/status").text, client.post("/api/google/connect").text):
        assert "rt-123" not in text and "fake-secret" not in text
