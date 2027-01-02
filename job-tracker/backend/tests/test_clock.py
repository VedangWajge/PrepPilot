from datetime import UTC, datetime, timedelta

from app import models


class _Frozen(datetime):
    at = datetime(2026, 1, 1, tzinfo=UTC)

    @classmethod
    def now(cls, tz=None):
        return cls.at


def test_timestamps_keep_their_order_while_the_clock_stands_still(monkeypatch):
    monkeypatch.setattr(models, "datetime", _Frozen)
    monkeypatch.setattr(models, "_last_now", datetime.min.replace(tzinfo=UTC))
    seen = [models.utcnow() for _ in range(100)]
    assert seen == sorted(set(seen))


def test_a_corrected_clock_is_followed_back(monkeypatch):
    monkeypatch.setattr(models, "datetime", _Frozen)
    monkeypatch.setattr(models, "_last_now", _Frozen.at + timedelta(hours=1))
    assert models.utcnow() == _Frozen.at
