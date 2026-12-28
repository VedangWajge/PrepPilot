"""Copies the whole database into a new one, once: the local SQLite file into hosted Postgres.

    python -m app.copy_data                  # local file -> DATABASE_URL (in the environment)
    python -m app.copy_data --from other.db  # another SQLite file

The target must be empty (a fresh database). Tables are copied whole, in an order that satisfies
the foreign keys, and the row counts are compared at the end. Nothing is changed in the source, and
no address or password is ever printed.
"""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from sqlalchemy import Engine, func, select
from sqlalchemy.engine import URL

from app.config import ENV_DATABASE_URL, Settings
from app.db import make_engine, postgres_url
from app.envfile import load_env_file
from app.migrate import upgrade
from app.models import Base

CHUNK = 500


class CopyError(Exception):
    """The copy was refused or did not match. The message never contains an address."""


def _counts(engine: Engine) -> dict[str, int]:
    with engine.connect() as conn:
        return {t.name: conn.scalar(select(func.count()).select_from(t)) or 0
                for t in Base.metadata.sorted_tables}


def copy_database(source: URL | str, target: URL | str) -> dict[str, int]:
    """Copies every table from `source` to an empty `target`. Returns the rows copied per table."""
    upgrade(target)  # creates the tables (and records the schema version) on the target
    src, dst = make_engine(source), make_engine(target)
    try:
        if any(_counts(dst).values()):
            raise CopyError("The target database already has data. Use an empty one.")
        with src.connect() as read, dst.begin() as write:
            for table in Base.metadata.sorted_tables:
                rows = [dict(r._mapping) for r in read.execute(select(table))]
                for start in range(0, len(rows), CHUNK):
                    write.execute(table.insert(), rows[start:start + CHUNK])
        before, after = _counts(src), _counts(dst)
        if before != after:
            wrong = sorted(n for n in before if before[n] != after[n])
            raise CopyError("The row counts differ after the copy in: " + ", ".join(wrong))
        return after
    finally:
        src.dispose()
        dst.dispose()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--from", dest="source", type=Path,
                        help="the SQLite file to copy (default: the local PrepPilot database)")
    args = parser.parse_args(argv)
    load_env_file()  # the optional, git-ignored backend/.env
    address = os.environ.get(ENV_DATABASE_URL, "").strip()
    if not address:
        print(f"Set {ENV_DATABASE_URL} to the empty Postgres database to copy into.",
              file=sys.stderr)
        return 2
    source_path = args.source or Settings.from_env().database_path
    if not source_path.is_file():
        print(f"No database file at {source_path}.", file=sys.stderr)
        return 2
    try:
        done = copy_database(URL.create("sqlite", database=str(source_path)), postgres_url(address))
    except CopyError as exc:
        print(f"Not copied: {exc}", file=sys.stderr)
        return 1
    for name, count in done.items():
        print(f"{name}: {count}")
    print("Copied. The row counts match.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
