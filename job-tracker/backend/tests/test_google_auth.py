import json

import pytest

from app.google.auth import SCOPES, SERVICE, TOKEN_KEY, GoogleAuthError, GoogleNotConfigured
from tests.conftest import CLIENT_JSON, FakeCreds


def test_no_client_file_means_not_configured(make_google):
    auth, _ = make_google()
    assert not auth.status().client_configured
    with pytest.raises(GoogleNotConfigured, match="No Google OAuth client file"):
        auth.connect()


def test_a_client_file_without_an_installed_section_is_rejected(settings, make_google):
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    settings.google_client_file.write_text(json.dumps({"web": CLIENT_JSON["installed"]}))
    auth, _ = make_google()
    with pytest.raises(GoogleNotConfigured, match="desktop-app"):
        auth.connect()


def test_connect_stores_only_the_refresh_token_and_what_is_needed(
    client_file, make_google, keyring_store
):
    auth, _ = make_google()
    status = auth.connect()
    assert status.connected and status.client_configured
    saved = json.loads(keyring_store.items[(SERVICE, TOKEN_KEY)])
    assert set(saved) == {"refresh_token", "client_id", "client_secret", "scopes", "account"}
    assert saved["refresh_token"] == "rt-123"
    assert len(json.dumps(saved)) < 1000  # Windows Credential Manager holds about 1280 characters


def test_connect_asks_only_for_the_minimal_scopes_and_a_loopback_port(client_file, make_google):
    auth, _ = make_google()
    auth.connect()
    kwargs = auth.flow.run_kwargs
    assert kwargs["host"] == "127.0.0.1" and kwargs["port"] == 0
    assert kwargs["access_type"] == "offline"
    assert not any("gmail" in s or "script" in s or "mail.google" in s for s in SCOPES)


def test_the_account_comes_from_the_id_token(client_file, make_google):
    import base64

    def b64(d):
        return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()

    id_token = f"{b64({'alg': 'none'})}.{b64({'email': 'owner@example.com'})}.sig"
    auth, _ = make_google(FakeCreds(id_token=id_token))
    assert auth.connect().account == "owner@example.com"


def test_connect_refuses_when_no_refresh_token_comes_back(client_file, make_google, keyring_store):
    auth, _ = make_google(FakeCreds(refresh_token=None))
    with pytest.raises(GoogleAuthError, match="refresh token"):
        auth.connect()
    assert keyring_store.items == {}


def test_connect_refuses_when_a_scope_was_not_granted(client_file, make_google, keyring_store):
    auth, _ = make_google(FakeCreds(scopes=SCOPES[:-1]))
    with pytest.raises(GoogleAuthError, match="spreadsheets.readonly"):
        auth.connect()
    assert keyring_store.items == {}


def test_credentials_are_built_from_the_saved_refresh_token(client_file, make_google):
    auth, _ = make_google()
    assert auth.credentials() is None
    auth.connect()
    creds = auth.credentials()
    assert creds.refresh_token == "rt-123" and creds.token is None
    assert creds.client_id == "fake-client-id"
    assert list(creds.scopes) == SCOPES


def test_disconnect_revokes_and_forgets(client_file, make_google, keyring_store):
    auth, revoked = make_google()
    auth.connect()
    assert auth.disconnect() is True
    assert revoked == ["rt-123"]
    assert keyring_store.items == {}
    assert not auth.status().connected


def test_disconnect_forgets_locally_even_if_revoking_fails(client_file, make_google, keyring_store):
    auth, _ = make_google(revoke_ok=False)
    auth.connect()
    assert auth.disconnect() is False
    assert keyring_store.items == {}


def test_disconnect_when_not_connected_does_nothing(make_google):
    auth, revoked = make_google()
    assert auth.disconnect() is False
    assert revoked == []


def test_garbage_in_the_keyring_counts_as_not_connected(make_google, keyring_store):
    keyring_store.set_password(SERVICE, TOKEN_KEY, "not json")
    auth, _ = make_google()
    assert not auth.status().connected
