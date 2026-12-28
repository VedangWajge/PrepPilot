"""An optional `.env` file for local settings, such as the hosted database address.

The file is `job-tracker/backend/.env`. It is listed in .gitignore, so git never sees it, and
only settings that belong to PrepPilot are read from it (PREPPILOT_* and DATABASE_URL). A real
environment variable always wins over the file. Values are never printed or logged.
"""

from __future__ import annotations

import os
from collections.abc import MutableMapping
from pathlib import Path

ENV_FILE = Path(__file__).resolve().parents[1] / ".env"
ALLOWED_PREFIX = "PREPPILOT_"
ALLOWED_NAMES = frozenset({"DATABASE_URL"})


def parse(text: str) -> dict[str, str]:
    """KEY=value lines. Blank lines and # comments are skipped; matching quotes are removed."""
    found: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        name, _, value = line.partition("=")
        name = name.strip().removeprefix("export ").strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if name:
            found[name] = value
    return found


def load_env_file(path: Path = ENV_FILE, env: MutableMapping[str, str] | None = None) -> list[str]:
    """Adds the file's PrepPilot settings to the environment. Returns the names it set."""
    env = os.environ if env is None else env
    try:
        text = path.read_text(encoding="utf-8-sig")
    except OSError:
        return []
    loaded = []
    for name, value in parse(text).items():
        if not (name.startswith(ALLOWED_PREFIX) or name in ALLOWED_NAMES):
            continue
        if env.get(name, "") == "" and value:
            env[name] = value
            loaded.append(name)
    return loaded
