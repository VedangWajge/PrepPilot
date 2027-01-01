"""A small per-person limit on the actions that cost the most (sync, AI, export, Google connect).

It lives in memory, so it resets when the site restarts and is per server process. That is enough
to stop one invited person from hammering the shared free database and Google quota by accident
or on purpose. It is not a defence against a flood of strangers: the invite-only switch is.
"""

from __future__ import annotations

import threading
import time
from collections import deque
from collections.abc import Callable

HEAVY_LIMIT = 30  # requests
HEAVY_WINDOW = 60.0  # seconds


def is_heavy(method: str, path: str) -> bool:
    """The API calls that reach Google, Gemini or the whole database, and the file download."""
    if path == "/api/me/export":
        return True
    if method != "POST":
        return False
    return path.startswith(("/api/sync/", "/api/ai/", "/api/google/connect", "/api/backup"))


class RateLimiter:
    def __init__(self, limit: int = HEAVY_LIMIT, window: float = HEAVY_WINDOW,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self._limit, self._window, self._clock = limit, window, clock
        self._seen: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def wait_for(self, key: str) -> int:
        """0 and the request is counted, or the whole seconds until it may try again."""
        now = self._clock()
        with self._lock:
            hits = self._seen.setdefault(key, deque())
            while hits and now - hits[0] >= self._window:
                hits.popleft()
            if len(hits) >= self._limit:
                return max(1, int(hits[0] + self._window - now + 0.999))
            hits.append(now)
            if len(self._seen) > 5000:  # forget people who have gone quiet
                quiet = [n for n, h in self._seen.items() if not h or now - h[-1] >= self._window]
                for name in quiet:
                    del self._seen[name]
            return 0
