from pathlib import Path

import pytest

from app.config import ENV_DATA_DIR, ConfigError, Settings, default_data_dir, inside_git_repo


def test_windows_default_is_under_localappdata():
    path = default_data_dir({"LOCALAPPDATA": "C:/Users/me/AppData/Local"}, platform="win32")
    assert path == Path("C:/Users/me/AppData/Local/PrepPilot")


def test_linux_default_is_under_local_share(tmp_path):
    env = {"XDG_DATA_HOME": str(tmp_path)}
    assert default_data_dir(env, platform="linux") == tmp_path / "preppilot"
    assert default_data_dir({}, platform="linux") == Path.home() / ".local" / "share" / "preppilot"


def test_env_variable_overrides_the_default(tmp_path):
    assert default_data_dir({ENV_DATA_DIR: str(tmp_path / "x")}, platform="win32") == tmp_path / "x"


def test_inside_git_repo(tmp_path):
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    assert inside_git_repo(repo / "data" / "deeper")
    assert not inside_git_repo(tmp_path / "elsewhere")


def test_ensure_data_dir_refuses_a_directory_inside_a_repo(tmp_path):
    (tmp_path / ".git").mkdir()
    with pytest.raises(ConfigError, match="inside a git repository"):
        Settings(data_dir=tmp_path / "data").ensure_data_dir()
    assert not (tmp_path / "data").exists()


def test_ensure_data_dir_creates_the_directory(tmp_path):
    made = Settings(data_dir=tmp_path / "a" / "b").ensure_data_dir()
    assert made.is_dir()


def test_the_listening_address_is_loopback_only():
    s = Settings(data_dir=Path("x"))
    assert (s.host, s.port) == ("127.0.0.1", 8765)
    assert s.allowed_hosts == {"127.0.0.1:8765"}
    assert s.origin == "http://127.0.0.1:8765"


# -- the database address (hosted use) ---------------------------------------------------------


def test_the_database_is_a_local_sqlite_file_unless_an_address_is_set(tmp_path):
    from app.db import database_url

    local = Settings(data_dir=tmp_path)
    assert local.uses_sqlite
    assert str(database_url(local)).startswith("sqlite")
    hosted = Settings(data_dir=tmp_path, database_url="postgresql://u:p@db.example/app?sslmode=require")
    assert not hosted.uses_sqlite


@pytest.mark.parametrize("address", [
    "postgres://u:p@db.example/app?sslmode=require",
    "postgresql://u:p@db.example/app?sslmode=require",
    "postgresql+psycopg://u:p@db.example/app?sslmode=require",
])
def test_every_spelling_of_a_postgres_address_uses_the_psycopg_driver(address):
    from app.db import postgres_url

    url = postgres_url(address)
    assert url.drivername == "postgresql+psycopg"
    assert url.host == "db.example" and url.query["sslmode"] == "require"


def test_a_non_postgres_address_is_refused_without_echoing_it():
    from app.db import postgres_url

    with pytest.raises(ValueError, match="Postgres") as caught:
        postgres_url("mysql://user:secret-pass@db.example/app")
    assert "secret-pass" not in str(caught.value)


def test_the_address_is_read_from_the_environment_and_never_shown(tmp_path):
    s = Settings.from_env({"DATABASE_URL": " postgresql://u:secret-pass@h/db ",
                           "PREPPILOT_DATA_DIR": str(tmp_path)})
    assert s.database_url == "postgresql://u:secret-pass@h/db"
    assert "secret-pass" not in repr(s)
    blank = Settings.from_env({"DATABASE_URL": "  ", "PREPPILOT_DATA_DIR": str(tmp_path)})
    assert blank.uses_sqlite
