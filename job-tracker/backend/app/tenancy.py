"""Whose data a request may touch (decision C13: several people share one database).

Every row of user data has an `owner_id`. Rather than trust each query to remember a WHERE, the
signed-in person's id is held in a context variable for the length of a request (or one background
job), and two hooks on every database session enforce it:

- reads, updates and deletes of any `Owned` table get `owner_id = <that person>` added for them,
  including column selects, counts and `session.get`;
- a row that is added or changed with another person's `owner_id` is refused before it is written.

With no one set (the local app, which has a single user, and set-up scripts) nothing is added, so
the single-user behaviour is unchanged. Hosted, the middleware sets the person on every request.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar

from sqlalchemy import event
from sqlalchemy.orm import ORMExecuteState, Session, with_loader_criteria

from app.models import Owned

_current: ContextVar[str | None] = ContextVar("preppilot_current_user", default=None)


class TenantViolation(Exception):
    """Code tried to write a row that belongs to someone other than the signed-in person."""


def current_user_id() -> str | None:
    return _current.get()


@contextmanager
def acting_as(user_id: str | None) -> Iterator[None]:
    """Everything inside the block sees, and writes, only this person's rows."""
    token = _current.set(user_id)
    try:
        yield
    finally:
        _current.reset(token)


@event.listens_for(Session, "do_orm_execute")
def _scope_to_current_user(state: ORMExecuteState) -> None:
    user_id = _current.get()
    if user_id is None or state.is_column_load or state.is_relationship_load:
        return
    if state.is_select or state.is_update or state.is_delete:
        state.statement = state.statement.options(
            with_loader_criteria(Owned, lambda cls: cls.owner_id == user_id,
                                 include_aliases=True)
        )


@event.listens_for(Session, "before_flush")
def _refuse_other_peoples_rows(session: Session, _context, _instances) -> None:
    user_id = _current.get()
    if user_id is None:
        return
    for row in (*session.new, *session.dirty):
        if isinstance(row, Owned) and row.owner_id != user_id:
            raise TenantViolation("That row belongs to someone else.")
