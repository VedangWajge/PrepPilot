"""AI summaries of a logged communication (FR-26..28).

A summary starts as the reply to an approved summary request, kept as a draft. Saving it makes a
pending summary next to the entry. It is used as context only after the owner approves it, and the
entry's original text is never changed. Nothing here calls a provider.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.ai import service
from app.ai.check import check_draft
from app.db import get_or_create_owner
from app.models import (
    Activity,
    Actor,
    Communication,
    CommunicationSummary,
    Draft,
    SummaryState,
    utcnow,
)
from app.problems import WriteError, problem


class SaveSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    draft_id: Annotated[str, Field(min_length=1, max_length=100)]
    text: Annotated[str | None, Field(max_length=service.TEXT_LIMIT)] = None


class Decide(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Annotated[str | None, Field(max_length=service.TEXT_LIMIT)] = None


def _view(s: CommunicationSummary) -> dict[str, Any]:
    return {"id": s.id, "communication_id": s.communication_id, "text": s.text,
            "provider": s.provider, "state": s.state,
            "approved_at": s.approved_at.isoformat() if s.approved_at else None}


def _clean(text: str) -> str:
    if not text.strip():
        raise WriteError(422, "A summary can't be empty.", field="text")
    return text


def _unfilled(session: Session, communication_id: str, text: str) -> None:
    found = check_draft(text, service.plain_context(
        session, {"communication_id": communication_id, "included_ids": []}))
    if found.placeholders:
        raise WriteError(422, "Fill in or remove the [[fill: …]] placeholders first.",
                         field="text", placeholders=found.placeholders)


def _note(session: Session, entry: Communication, kind: str, summary_id: str) -> None:
    session.add(Activity(
        owner_id=get_or_create_owner(session).id, application_id=entry.application_id,
        contact_id=entry.contact_id, type=kind, actor=Actor.ME, occurred_at=utcnow(),
        payload={"summary_id": summary_id, "communication_id": entry.id}))


def save(session: Session, communication_id: str, body: SaveSummary) -> dict[str, Any]:
    entry = session.get(Communication, communication_id)
    if entry is None:
        raise WriteError(404, "No such communication.")
    draft = session.get(Draft, body.draft_id)
    if draft is None or draft.kind != "summary" or draft.communication_id != communication_id:
        raise WriteError(404, "No summary request for this entry.")
    if draft.state in ("used", "discarded"):
        raise WriteError(409, "This reply was already saved or discarded.", state=draft.state)
    if draft.text == "":
        raise WriteError(409, "This request is still waiting for the reply from Claude.")
    text = _clean(body.text if body.text is not None else draft.text)
    _unfilled(session, communication_id, text)
    summary = CommunicationSummary(
        owner_id=draft.owner_id, communication_id=communication_id, text=text,
        provider=draft.provider, state=SummaryState.PENDING.value)
    session.add(summary)
    draft.state = "used"
    draft.updated_at = utcnow()
    session.flush()
    _note(session, entry, "summary_saved", summary.id)
    return _view(summary)


def _get(session: Session, summary_id: str) -> tuple[CommunicationSummary, Communication]:
    summary = session.get(CommunicationSummary, summary_id)
    entry = session.get(Communication, summary.communication_id) if summary else None
    if summary is None or entry is None:
        raise WriteError(404, "No such summary.")
    return summary, entry


def approve(session: Session, summary_id: str, body: Decide) -> dict[str, Any]:
    summary, entry = _get(session, summary_id)
    if summary.state != SummaryState.PENDING.value:
        raise WriteError(409, "Only a pending summary can be approved.", state=summary.state)
    if body.text is not None:
        summary.text = _clean(body.text)
    _unfilled(session, entry.id, summary.text)
    summary.state = SummaryState.APPROVED.value
    summary.approved_at = utcnow()
    summary.updated_at = utcnow()
    session.flush()
    _note(session, entry, "summary_approved", summary.id)
    return _view(summary)


def reject(session: Session, summary_id: str) -> dict[str, Any]:
    summary, entry = _get(session, summary_id)
    if summary.state == SummaryState.REJECTED.value:
        raise WriteError(409, "This summary was already rejected.", state=summary.state)
    summary.state = SummaryState.REJECTED.value
    summary.approved_at = None
    summary.updated_at = utcnow()
    session.flush()
    _note(session, entry, "summary_rejected", summary.id)
    return _view(summary)


def _transact(request: Request, work: Callable[[Session], dict[str, Any]], ok: int = 200):
    try:
        with request.app.state.sessions() as session, session.begin():
            return JSONResponse(work(session), status_code=ok)
    except WriteError as exc:
        return problem(exc.status, exc.detail, **exc.extra)


def build_router() -> APIRouter:
    router = APIRouter()

    @router.post("/communications/{communication_id}/summary", response_model=None)
    def post_summary(communication_id: str, body: SaveSummary, request: Request):
        return _transact(request, lambda s: save(s, communication_id, body), ok=201)

    @router.post("/summaries/{summary_id}:approve", response_model=None)
    def post_approve(summary_id: str, request: Request, body: Decide | None = None):
        return _transact(request, lambda s: approve(s, summary_id, body or Decide()))

    @router.post("/summaries/{summary_id}:reject", response_model=None)
    def post_reject(summary_id: str, request: Request):
        return _transact(request, lambda s: reject(s, summary_id))

    return router
