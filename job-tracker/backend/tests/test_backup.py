import os
import sqlite3
from datetime import date, timedelta
from pathlib import Path

import pytest

from app.backup import BackupError, BackupService, backup_name
from app.config import Settings

DAY = date(2026, 12, 16)


def make_db(path: Path, rows: int = 3) -> Path:
    """A small database in WAL mode, with the last write still in the WAL file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(path)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("CREATE TABLE application (id TEXT PRIMARY KEY, company TEXT)")
    con.executemany("INSERT INTO application VALUES (?, ?)",
                    [(f"id{i}", f"Company {i}") for i in range(rows)])
    con.commit()
    con.close()
    return path


def companies(path: Path) -> list[str]:
    con = sqlite3.connect(path)
    try:
        return [r[0] for r in con.execute("SELECT company FROM application ORDER BY id")]
    finally:
        con.close()


@pytest.fixture
def db(tmp_path) -> Path:
    return make_db(tmp_path / "data" / "preppilot.db")


@pytest.fixture
def service(tmp_path, db):
    clock = {"day": DAY}
    svc = BackupService(db, tmp_path / "data" / "backups", keep_days=30, today=lambda: clock["day"])
    svc.clock = clock  # type: ignore[attr-defined]
    return svc


def test_a_backup_is_a_readable_copy_with_all_the_data(service, db):
    info = service.backup_now()
    copy = service.folder / backup_name(DAY)
    assert info.name == "preppilot-2026-12-16.db" and copy.is_file()
    assert companies(copy) == companies(db) == ["Company 0", "Company 1", "Company 2"]


def test_writes_still_in_the_wal_file_are_included(service, db):
    con = sqlite3.connect(db)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA wal_autocheckpoint=0")  # keep the next write in the WAL file
    con.execute("INSERT INTO application VALUES ('id9', 'Only in the WAL')")
    con.commit()
    try:
        assert Path(str(db) + "-wal").exists()
        service.backup_now()
    finally:
        con.close()
    assert "Only in the WAL" in companies(service.folder / backup_name(DAY))


def test_ensure_today_makes_one_backup_per_day(service):
    assert service.ensure_today() is not None
    assert service.ensure_today() is None  # already there
    service.clock["day"] = DAY + timedelta(days=1)
    assert service.ensure_today().day == DAY + timedelta(days=1)
    assert [b.day for b in service.list()] == [DAY + timedelta(days=1), DAY]


def test_backing_up_twice_the_same_day_replaces_that_days_copy(service, db):
    service.backup_now()
    con = sqlite3.connect(db)
    con.execute("INSERT INTO application VALUES ('id5', 'Added later')")
    con.commit()
    con.close()
    service.backup_now()
    assert len(service.list()) == 1
    assert "Added later" in companies(service.folder / backup_name(DAY))


def test_old_backups_are_pruned_but_the_newest_is_always_kept(service):
    for days_ago in (40, 31, 30, 5):
        service.clock["day"] = DAY - timedelta(days=days_ago)
        service.backup_now()
    service.clock["day"] = DAY
    service.backup_now()
    kept = [b.day for b in service.list()]
    # 31 and 40 days old go; 30 days old is still inside keep_days.
    assert kept == [DAY, DAY - timedelta(days=5), DAY - timedelta(days=30)]


def test_the_newest_backup_survives_even_when_it_is_old(tmp_path, db):
    svc = BackupService(db, tmp_path / "b", keep_days=1, today=lambda: DAY - timedelta(days=90))
    svc.backup_now()
    svc.today = lambda: DAY  # the app was not opened for 90 days
    svc._prune()
    assert len(svc.list()) == 1


def test_other_files_in_the_folder_are_never_touched(service):
    service.folder.mkdir(parents=True)
    names = ("notes.txt", "preppilot-old.db", "preppilot-2020-13-99.db")
    keep = [service.folder / n for n in names]
    for f in keep:
        f.write_text("mine", encoding="utf-8")
    service.clock["day"] = DAY + timedelta(days=400)
    service.backup_now()
    assert all(f.exists() for f in keep)
    assert len(service.list()) == 1  # the bad date name is ignored, not listed


def test_no_database_means_a_clear_error_and_nothing_written(tmp_path):
    svc = BackupService(tmp_path / "missing.db", tmp_path / "b", today=lambda: DAY)
    with pytest.raises(BackupError, match="no database"):
        svc.backup_now()
    assert svc.last_error and svc.list() == []


def test_a_backup_folder_inside_a_git_repository_is_refused(tmp_path, db):
    repo = tmp_path / "repo"
    (repo / ".git").mkdir(parents=True)
    svc = BackupService(db, repo / "backups", today=lambda: DAY)
    with pytest.raises(BackupError, match="inside a git repository"):
        svc.backup_now()
    assert not (repo / "backups").exists()


def test_a_failed_copy_leaves_no_file_behind(service, monkeypatch):
    def broken(source, target):
        target.write_bytes(b"half a database")  # a partial file, as a real failure could leave
        raise sqlite3.OperationalError("disk I/O error")

    monkeypatch.setattr(BackupService, "_copy", staticmethod(broken))
    with pytest.raises(BackupError):
        service.backup_now()
    assert list(service.folder.iterdir()) == []  # no .tmp and no half-made backup
    assert "OperationalError" in service.last_error


def test_a_copy_that_fails_the_integrity_check_is_not_kept(service, monkeypatch):
    monkeypatch.setattr(BackupService, "_integrity", staticmethod(lambda path: "row 3 missing"))
    with pytest.raises(BackupError, match="integrity"):
        service.backup_now()
    assert list(service.folder.iterdir()) == []


def test_a_success_clears_the_last_error(service, tmp_path):
    service.database_path, real = tmp_path / "nope.db", service.database_path
    with pytest.raises(BackupError):
        service.backup_now()
    service.database_path = real
    service.backup_now()
    assert service.status()["last_error"] is None


def test_keep_days_must_be_positive(db, tmp_path):
    with pytest.raises(ValueError):
        BackupService(db, tmp_path, keep_days=0)


def test_the_backup_folder_defaults_to_the_data_dir_and_can_be_moved(tmp_path):
    assert Settings(data_dir=tmp_path).backups_dir == tmp_path / "backups"
    env = {"PREPPILOT_DATA_DIR": str(tmp_path / "d"),
           "PREPPILOT_BACKUP_DIR": str(tmp_path / "drive")}
    assert Settings.from_env(env).backups_dir == tmp_path / "drive"


# -- through the API -------------------------------------------------------------------------


@pytest.mark.skipif(bool(os.environ.get("TEST_DATABASE_URL")), reason="needs a SQLite file")
def test_backup_now_and_the_list_through_the_api(client, engine, settings):
    engine.dispose()  # the database file exists (migrated by the fixture)
    made = client.post("/api/backup")
    assert made.status_code == 200 and made.json()["name"].startswith("preppilot-")
    listed = client.get("/api/backups").json()
    assert listed["count"] == 1 and listed["backups"][0]["name"] == made.json()["name"]
    assert listed["folder"] == str(settings.backups_dir)
    assert client.get("/api/system/status").json()["backup"]["last_backup"]["name"] == \
        made.json()["name"]


def test_a_failed_backup_is_a_problem_response(client, settings, monkeypatch):
    monkeypatch.setattr(BackupService, "_backup",
                        lambda self: (_ for _ in ()).throw(BackupError("disk full")))
    r = client.post("/api/backup")
    assert r.status_code == 500
    assert r.headers["content-type"].startswith("application/problem+json")
    assert client.get("/api/system/status").json()["backup"]["last_error"] == "disk full"


def test_the_backup_endpoints_need_the_session_token(client):
    bad = {"X-PrepPilot-Token": "wrong"}
    assert client.post("/api/backup", headers=bad).status_code == 401
    assert client.get("/api/backups", headers=bad).status_code == 401


def test_a_hosted_database_leaves_backups_to_its_provider(settings, make_google, session_factory,
                                                          make_sync):
    import dataclasses

    from fastapi.testclient import TestClient

    from app.main import create_app
    from app.security import TOKEN_HEADER

    hosted = dataclasses.replace(settings, database_url="postgresql://u:p@db.example/app")
    app = create_app(hosted, token="t", google=make_google()[0], session_factory=session_factory,
                     sync=make_sync())
    client = TestClient(app, base_url=hosted.origin, headers={TOKEN_HEADER: "t"})
    listed = client.get("/api/backups").json()
    assert listed["managed_by_provider"] is True and listed["count"] == 0
    refused = client.post("/api/backup")
    assert refused.status_code == 500 and "provider" in refused.json()["detail"]
    assert not (settings.data_dir / "backups").exists()  # nothing was written
