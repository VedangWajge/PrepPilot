"""Copying a database into an empty one (the move from the local file to hosted Postgres)."""

from datetime import UTC, date, datetime

import pytest
from sqlalchemy import select
from sqlalchemy.engine import URL

from app.copy_data import CopyError, copy_database, main
from app.db import make_engine, make_session_factory
from app.migrate import upgrade
from app.models import Activity, Application, Communication, Contact, Followup, User


def seeded(session_factory):
    with session_factory() as s, s.begin():
        owner = User()
        s.add(owner)
        s.flush()
        s.add_all([
            Application(id="a1", owner_id=owner.id, company="Acme", status="Applied",
                        next_followup_on=date(2026, 12, 20)),
            Contact(id="c1", owner_id=owner.id, name="Priya Sharma"),
        ])
        s.flush()
        s.add_all([
            Communication(id="m1", owner_id=owner.id, application_id="a1", contact_id="c1",
                          channel="email", occurred_at=datetime(2026, 12, 1, 9, 30, tzinfo=UTC),
                          original_text="Hello, with ü and 日本語"),
            Followup(id="f1", owner_id=owner.id, application_id="a1", due_on=date(2026, 12, 24)),
            Activity(owner_id=owner.id, application_id="a1", type="note", actor="me",
                     occurred_at=datetime(2026, 12, 2, tzinfo=UTC), payload={"k": [1, 2]}),
        ])


@pytest.fixture
def target(tmp_path):
    return URL.create("sqlite", database=str(tmp_path / "target.db"))


def test_everything_is_copied_exactly(url, session_factory, target):
    seeded(session_factory)
    counts = copy_database(url, target)
    assert counts["application"] == 1 and counts["communication"] == 1 and counts["followup"] == 1
    engine = make_engine(target)
    with make_session_factory(engine)() as s:
        sent = s.get(Communication, "m1")
        assert sent.original_text == "Hello, with ü and 日本語"
        assert sent.occurred_at == datetime(2026, 12, 1, 9, 30, tzinfo=UTC)
        assert s.get(Application, "a1").next_followup_on == date(2026, 12, 20)
        assert s.scalars(select(Activity)).one().payload == {"k": [1, 2]}
    engine.dispose()


def test_a_target_that_already_has_data_is_refused_and_left_alone(url, session_factory, target):
    seeded(session_factory)
    upgrade(target)
    other = make_engine(target)
    with make_session_factory(other)() as s, s.begin():
        s.add(User())
    other.dispose()
    with pytest.raises(CopyError, match="already has data"):
        copy_database(url, target)
    engine = make_engine(target)
    with make_session_factory(engine)() as s:
        assert s.scalars(select(Application)).all() == []  # nothing was added
    engine.dispose()


def test_the_command_needs_an_address_and_a_source_file(monkeypatch, tmp_path, capsys):
    monkeypatch.setattr("app.copy_data.load_env_file", lambda: [])  # ignore a real backend/.env
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert main(["--from", str(tmp_path / "x.db")]) == 2
    assert "DATABASE_URL" in capsys.readouterr().err
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:secret-pass@db.example/app")
    assert main(["--from", str(tmp_path / "missing.db")]) == 2
    err = capsys.readouterr().err
    assert "No database file" in err and "secret-pass" not in err
