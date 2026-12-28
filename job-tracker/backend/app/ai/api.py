"""The AI routes (spec 9): preview a request, approve it, and keep what comes back.

Nothing here sends anything by itself. A preview only reads. A draft is made only from an approved
preview, and the Claude hand-off returns a prompt to paste by hand and later takes the reply.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.ai import service
from app.ai.provider import HandoffRequired, Ok, Provider, QuotaExhausted
from app.models import Draft
from app.problems import WriteError, problem


class HandoffReply(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Annotated[str, Field(max_length=service.TEXT_LIMIT)]


class EditDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Annotated[str | None, Field(max_length=service.TEXT_LIMIT)] = None
    state: Literal["used", "discarded"] | None = None


def _transact(request: Request, work: Callable[[Session], dict[str, Any]], ok: int = 200):
    try:
        with request.app.state.sessions() as session, session.begin():
            return JSONResponse(work(session), status_code=ok)
    except WriteError as exc:
        return problem(exc.status, exc.detail, **exc.extra)


def _providers(request: Request) -> dict[str, Provider]:
    """The providers that are on now: the hand-off, and Gemini once enabled and not paused."""
    with request.app.state.sessions() as session:
        return request.app.state.ai_registry.providers(session)


def _draft(session: Session, draft_id: str) -> Draft:
    found = session.get(Draft, draft_id)
    if found is None:
        raise WriteError(404, "No such draft.")
    return found


def build_router() -> APIRouter:
    router = APIRouter(prefix="/ai")

    @router.get("/providers")
    def get_providers(request: Request) -> dict:
        providers = _providers(request)
        with request.app.state.sessions() as session:
            paused = request.app.state.ai_registry.paused(session)
        return {"default": next(iter(providers)),
                "providers": [{"name": p.name, "label": p.label, "external": p.external,
                               "requires_handoff": p.requires_handoff}
                              for p in providers.values()],
                "paused": [paused] if paused else []}

    @router.post("/context-preview", response_model=None)
    def context_preview(body: service.Selection, request: Request):
        # A preview only reads: it never calls a provider and stores nothing.
        return _transact(request, lambda s: service.preview(s, _providers(request), body))

    @router.post("/drafts", response_model=None)
    def create_draft(body: service.DraftRequest, request: Request):
        try:
            with request.app.state.sessions() as session:
                built, manifest = service.create_draft_plan(session, _providers(request), body)
            result = service.generate(built)  # outside any transaction: it may be slow
            if isinstance(result, QuotaExhausted):
                # No retry: Gemini rests until Google's reset (or a day); the hand-off takes over.
                with request.app.state.sessions() as session, session.begin():
                    request.app.state.ai_registry.pause_gemini(session, result.retry_after)
            if isinstance(result, HandoffRequired):
                text, waiting = "", True
            elif isinstance(result, Ok):
                text, waiting = built.masker.unmask(result.text), False
            else:
                raise service.failure(result)
            with request.app.state.sessions() as session, session.begin():
                draft = service.store_draft(session, built, manifest, text, waiting)
                out: dict[str, Any] = {"draft": service.view(draft)}
            if isinstance(result, HandoffRequired):
                out.update(handoff_required=True, prompt=result.prompt, open_url=result.open_url)
            return JSONResponse(out, status_code=201)
        except WriteError as exc:
            return problem(exc.status, exc.detail, **exc.extra)

    @router.get("/drafts/{draft_id}", response_model=None)
    def get_draft(draft_id: str, request: Request):
        try:
            with request.app.state.sessions() as session:
                return service.view(_draft(session, draft_id))
        except WriteError as exc:
            return problem(exc.status, exc.detail, **exc.extra)

    @router.patch("/drafts/{draft_id}", response_model=None)
    def patch_draft(draft_id: str, body: EditDraft, request: Request):
        def work(session: Session) -> dict[str, Any]:
            if body.text is None and body.state is None:
                raise WriteError(422, "Give the new text or a state.")
            return service.view(service.edit_draft(session, _draft(session, draft_id),
                                                   body.text, body.state))
        return _transact(request, work)

    @router.post("/drafts/{draft_id}/handoff-response", response_model=None)
    def handoff_response(draft_id: str, body: HandoffReply, request: Request):
        def work(session: Session) -> dict[str, Any]:
            draft = _draft(session, draft_id)
            if draft.provider != "claude_handoff" or draft.text != "":
                raise WriteError(409, "This draft is not waiting for a reply from Claude.")
            if not body.text.strip():
                raise WriteError(422, "Paste Claude's reply.", field="text")
            return service.view(service.accept_reply(session, draft, body.text))
        return _transact(request, work)

    return router
