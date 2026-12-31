"""The FastAPI app. Build it with create_app(); run it with `python -m app`."""

from __future__ import annotations

import asyncio
import hmac
import html
import logging
from collections.abc import Callable
from contextlib import asynccontextmanager
from functools import partial
from urllib.parse import parse_qs

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse, Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app import __version__, accounts, auth, tenancy, viewer
from app.accounts import build_router as build_people_router
from app.ai.api import build_router as build_ai_router
from app.ai.provider import ClaudeHandoff, Provider
from app.ai.summaries import build_router as build_summaries_router
from app.ai_providers.api import build_router as build_ai_settings_router
from app.ai_providers.gemini import Http
from app.ai_providers.keystore import NAME as GEMINI_KEY_NAME
from app.ai_providers.keystore import GeminiKey
from app.ai_providers.registry import Registry
from app.application_writes import build_write_router
from app.applications import build_router as build_applications_router
from app.backup import BackupError, BackupService, ManagedBackups
from app.communications import build_router as build_communications_router
from app.config import Settings
from app.contacts import build_router as build_contacts_router
from app.dashboard import build_router as build_dashboard_router
from app.db import database_url, get_or_create_owner, make_engine, make_session_factory
from app.followups import build_router as build_followups_router
from app.google.auth import (
    SERVICE,
    TOKEN_KEY,
    GoogleAuth,
    GoogleAuthError,
    GoogleNotConfigured,
)
from app.google.sheets_reader import GoogleSheetsReader, InvalidSheetId, extract_sheet_id
from app.models import User
from app.onboarding import build_router as build_onboarding_router
from app.problems import install_problem_handlers, problem
from app.profile import build_router as build_profile_router
from app.secret_store import DbSecrets, ScopedSecrets, adopt_unscoped_secrets
from app.security import LocalOnlyMiddleware, client_address, new_token, session_of
from app.settings_store import ONBOARDING_DISMISSED, SHEET_ID, get_setting, set_setting
from app.sharing import build_router as build_sharing_router
from app.sync import SyncBusy, SyncFailed, SyncNotReady, SyncService

log = logging.getLogger(__name__)

PLACEHOLDER_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>PrepPilot</title>
<meta name="preppilot-token" content="{token}"></head>
<body><h1>PrepPilot backend</h1>
<p>The backend is running, but the app isn't built yet. From job-tracker/frontend, run
<code>npm ci</code> and <code>npm run build</code>, then reload this page.</p></body></html>
"""

# The built page (frontend/dist/index.html) carries this placeholder in its token <meta> tag.
TOKEN_PLACEHOLDER = "__PREPPILOT_TOKEN__"


class SettingsUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sheet_id: str | None = None  # the Sheet's ID or its link
    onboarding_dismissed: bool | None = None  # hide the "Get started" card


def create_app(
    settings: Settings | None = None,
    token: str | None = None,
    google: GoogleAuth | None = None,
    session_factory: sessionmaker[Session] | None = None,
    sync: SyncService | None = None,
    backups: BackupService | ManagedBackups | None = None,
    ai_providers: dict[str, Provider] | None = None,
    gemini_key: GeminiKey | None = None,
    gemini_http: Http | None = None,
) -> FastAPI:
    settings = settings or Settings.from_env()
    settings.check_hosted()
    token = token or new_token()
    session_factory = session_factory or make_session_factory(
        make_engine(database_url(settings))
    )
    # Hosted, there is no OS keyring: secrets are encrypted into the database instead.
    if settings.hosted:  # the owner's account exists, is the admin, and knows its Google address
        with session_factory.begin() as boot:
            owner = get_or_create_owner(boot)
            owner.is_admin = True
            accounts.bind_admin_email(boot, settings.admin_email)
    secret_store = None
    if settings.hosted:
        db_secrets = DbSecrets(session_factory, settings.encryption_key or "")
        # Secrets saved before there were accounts belonged to the first user; each person now
        # has their own copy of every secret (decision C13).
        adopt_unscoped_secrets(session_factory, db_secrets,
                               [(SERVICE, TOKEN_KEY), (SERVICE, GEMINI_KEY_NAME)])
        secret_store = ScopedSecrets(db_secrets)
    if google is None:
        web_client = ((settings.google_client_id, settings.google_client_secret)
                      if settings.hosted and settings.google_client_id
                      and settings.google_client_secret else None)
        google = GoogleAuth(settings.google_client_file, store=secret_store, web_client=web_client)
    sync = sync or SyncService(
        session_factory,
        GoogleSheetsReader(google.credentials),
        is_connected=lambda: google.status().connected,
    )
    if backups is None:
        backups = (
            BackupService(settings.database_path, settings.backups_dir,
                          keep_days=settings.backup_keep_days)
            if settings.uses_sqlite else ManagedBackups()
        )

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        tasks = []
        if settings.sync_interval_seconds > 0:
            tasks.append(asyncio.create_task(
                _sync_loop(sync, settings.sync_interval_seconds,
                           (lambda: _user_ids(session_factory)) if settings.hosted else None)))
        if settings.backup_check_seconds > 0 and settings.uses_sqlite:
            tasks.append(asyncio.create_task(_backup_loop(backups, settings.backup_check_seconds)))
        yield
        for task in tasks:
            task.cancel()

    # The interactive docs and the OpenAPI schema are off: nothing needs them in this local app.
    app = FastAPI(title="PrepPilot", version=__version__, docs_url=None, redoc_url=None,
                  openapi_url=None, lifespan=lifespan)
    app.state.settings = settings
    app.state.google = google
    app.state.sessions = session_factory
    app.state.sync = sync
    # The Claude hand-off makes no call. Gemini joins only through the registry, once its key, model
    # name and terms record are all set (decision C1). Paid providers are never added on their own.
    app.state.ai_registry = Registry(ai_providers or {"claude_handoff": ClaudeHandoff()},
                                     gemini_key or GeminiKey(secret_store), gemini_http)
    app.state.backups = backups
    app.add_middleware(LocalOnlyMiddleware, settings=settings, token=token)
    install_problem_handlers(app)

    limiter = auth.LoginLimiter()
    google_signin = bool(settings.hosted and google.web)
    sign_in_page = partial(auth.login_page, google=google_signin, invite_only=settings.invite_only)

    @app.get("/", response_class=HTMLResponse, include_in_schema=False)
    def index(request: Request) -> HTMLResponse:
        # The one place the token is handed out. The Host and Origin checks have already run.
        page_token = token
        if settings.hosted:
            session = session_of(settings, request)
            if session is None:
                return HTMLResponse(sign_in_page())
            page_token = auth.session_token(settings.session_secret or "", session.nonce)
        built = settings.frontend_dist / "index.html"
        if built.is_file():
            page = built.read_text(encoding="utf-8").replace(
                TOKEN_PLACEHOLDER, html.escape(page_token))
            return HTMLResponse(page)
        return HTMLResponse(PLACEHOLDER_PAGE.format(token=html.escape(page_token)))

    if settings.hosted:
        @app.get("/login.css", include_in_schema=False)
        def login_css() -> Response:
            return Response(auth.LOGIN_CSS, media_type="text/css")

        @app.post("/login", include_in_schema=False)
        async def login(request: Request) -> Response:
            address = client_address(request)
            wait = limiter.blocked_for(address)
            if wait:
                return HTMLResponse(
                    sign_in_page(
                        f"Too many wrong passwords. Try again in {wait // 60 + 1} minutes."),
                    status_code=429, headers={"Retry-After": str(wait)})
            if int(request.headers.get("content-length") or 0) > 4096:
                return problem(413, "That request is too large.")
            form = parse_qs((await request.body())[:4096].decode("utf-8", "replace"))
            password = (form.get("password") or [""])[0]
            # scrypt takes ~100 ms: run it off the event loop so a flood cannot stall the site.
            right = await asyncio.to_thread(auth.verify_password, password, settings.password_hash)
            if not right:
                await asyncio.sleep(limiter.failed(address))
                return HTMLResponse(sign_in_page("That password is not right."), status_code=401)
            limiter.succeeded(address)
            reply = RedirectResponse("/", status_code=303)
            reply.set_cookie(auth.COOKIE, auth.new_session(settings.session_secret or ""),
                             max_age=auth.SESSION_SECONDS, httponly=True, secure=True,
                             samesite="strict", path="/")
            return reply

        @app.get("/login/google", include_in_schema=False)
        def login_google() -> Response:
            """Starts signing in with Google. Google only says who the person is; whether that
            address may come in is decided in `signin_callback` (see app/accounts.py)."""
            if not google_signin:
                return HTMLResponse(sign_in_page("Signing in with Google is not set up."),
                                    status_code=404)
            url, state, verifier = google.begin_identity(f"{settings.origin}/google/callback")
            reply = RedirectResponse(url, status_code=303)
            reply.set_cookie(auth.OAUTH_COOKIE,
                             auth.seal(settings.session_secret or "",
                                       {"state": state, "verifier": verifier,
                                        "purpose": "signin"}),
                             max_age=auth.OAUTH_SECONDS, httponly=True, secure=True,
                             samesite="lax", path="/google")
            return reply

        @app.get("/login/viewer", include_in_schema=False)
        def login_viewer() -> Response:
            return RedirectResponse("/login/google", status_code=303)  # the older address

        def signin_callback(request: Request, held: dict[str, str]) -> Response:
            query = request.query_params
            session_cookie: str | None = None
            text = "Google sign-in was cancelled."
            ok_text = "Welcome to PrepPilot."
            if not (query.get("error") or not query.get("code")):
                try:
                    email = request.app.state.google.finish_identity(
                        f"{settings.origin}/google/callback", query["code"],
                        held.get("verifier", ""))
                except GoogleAuthError as exc:
                    text = html.escape(str(exc))
                else:
                    with session_factory.begin() as db:
                        result = accounts.sign_in(db, settings, email)
                        user_id = result.user.id if result.user else None
                    secret = settings.session_secret or ""
                    if user_id is not None:
                        session_cookie = auth.new_session(secret, user_id=user_id)
                    elif result.viewer:
                        session_cookie = auth.new_session(secret, viewer_email=email)
                        ok_text = ("You can look at the dashboard and applications, but not "
                                   "change anything.")
                    else:
                        text = html.escape(result.reason or "That account cannot sign in.")
            if session_cookie:
                reply = HTMLResponse(auth.notice_page("Signed in", ok_text, "Continue", ok=True))
                reply.set_cookie(auth.COOKIE, session_cookie, max_age=auth.SESSION_SECONDS,
                                 httponly=True, secure=True, samesite="strict", path="/")
            else:
                reply = HTMLResponse(auth.notice_page("Not signed in", text, "Back", ok=False),
                                     status_code=403)
            reply.delete_cookie(auth.OAUTH_COOKIE, path="/google", secure=True, httponly=True,
                                samesite="lax")
            return reply

        @app.get("/google/callback", include_in_schema=False)
        def google_callback(request: Request) -> Response:
            """Where Google sends the browser back. The state and the PKCE verifier come from a
            cookie that only the browser that started the sign-in holds, so a link an attacker
            made up (their own Google account's code) is refused."""
            secret = settings.session_secret or ""
            held = auth.unseal(secret, request.cookies.get(auth.OAUTH_COOKIE))
            query = request.query_params
            problem_text: str | None = None
            if held is None or not hmac.compare_digest(
                    held.get("state", ""), query.get("state", "")):
                problem_text = "That sign-in did not start here, or it took too long. Try again."
            elif held.get("purpose") in ("signin", "viewer"):
                return signin_callback(request, held)
            elif query.get("error") or not query.get("code"):
                problem_text = "Google sign-in was cancelled. Nothing was saved."
            else:
                try:
                    # The browser arrives from Google without its session cookie, so the person
                    # who started the connection comes from the signed cookie instead.
                    with tenancy.acting_as(held.get("user") or None):
                        status = request.app.state.google.finish_web(
                            f"{settings.origin}/google/callback", query["code"],
                            held.get("verifier", ""))
                except GoogleAuthError as exc:
                    problem_text = str(exc)
                else:
                    if held.get("user"):  # remember which address the owner's Google account is
                        with session_factory.begin() as db:
                            accounts.remember_google_account(db, held["user"], status.account)
            if problem_text is None:
                who = html.escape(status.account or "your Google account")
                page = auth.notice_page("Connected", f"Google is connected as {who}.",
                                        "Back to PrepPilot", ok=True)
            else:
                page = auth.notice_page("Not connected", html.escape(problem_text),
                                        "Back to PrepPilot", ok=False)
            reply = HTMLResponse(page, status_code=200 if problem_text is None else 400)
            reply.delete_cookie(auth.OAUTH_COOKIE, path="/google", secure=True, httponly=True,
                                samesite="lax")
            return reply

        @app.post("/logout", include_in_schema=False)
        def logout() -> Response:
            reply = RedirectResponse("/", status_code=303)
            reply.delete_cookie(auth.COOKIE, path="/", secure=True, httponly=True,
                                samesite="strict")
            return reply

    @app.get("/assets/{name:path}", include_in_schema=False)
    def asset(name: str):
        # Only files inside frontend/dist/assets. resolve() + is_relative_to() stops ../ tricks.
        root = (settings.frontend_dist / "assets").resolve()
        target = (root / name).resolve()
        if not target.is_relative_to(root) or not target.is_file():
            return problem(404, "Not found.")
        return FileResponse(target)

    api = APIRouter(prefix="/api")

    @api.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    @api.get("/system/status")
    def system_status(request: Request) -> dict:
        service: SyncService = request.app.state.sync
        runs = service.runs(limit=1)
        status = {
            "app_version": __version__,
            "hosted": settings.hosted,
            "google": request.app.state.google.status().as_dict(),
            "sync": {"ready": service.readiness() is None, "not_ready_reason": service.readiness(),
                     "last_run": runs[0] if runs else None},
            "backup": request.app.state.backups.status(),
            "role": "owner",
            "invite_only": settings.invite_only,
            "user": _who_am_i(request),
            "onboarding": _onboarding(request),
        }
        if viewer.is_viewer(request):
            return viewer.system_status(status, getattr(request.state, "viewing", None))
        return status

    def _onboarding(request: Request) -> dict:
        """What the "Get started" card needs: where to copy the template, and what is set."""
        with request.app.state.sessions() as session:
            return {
                "copy_url": settings.sheet_copy_url,
                "sheet_set": bool(get_setting(session, SHEET_ID)),
                "dismissed": bool(get_setting(session, ONBOARDING_DISMISSED, False)),
            }

    def _who_am_i(request: Request) -> dict | None:
        user_id = getattr(request.state, "user_id", None)
        if not (settings.hosted and user_id):
            return None
        with request.app.state.sessions() as session:
            user = session.get(User, user_id)
        if user is None:
            return None
        return {"name": user.display_name, "email": user.email, "is_admin": user.is_admin}

    @api.post("/google/connect")
    def google_connect(request: Request) -> JSONResponse:
        # A plain `def`, so it runs in a worker thread while the browser sign-in is open.
        google: GoogleAuth = request.app.state.google
        if google.web:  # hosted: send the browser to Google; it comes back to /google/callback
            try:
                url, state, verifier = google.begin_web(f"{settings.origin}/google/callback")
            except GoogleNotConfigured as exc:
                return problem(409, str(exc))
            reply = JSONResponse({"authorization_url": url})
            reply.set_cookie(auth.OAUTH_COOKIE,
                             auth.seal(settings.session_secret or "",
                                       {"state": state, "verifier": verifier,
                                        "user": tenancy.current_user_id() or ""}),
                             max_age=auth.OAUTH_SECONDS, httponly=True, secure=True,
                             samesite="lax", path="/google")
            return reply
        try:
            status = request.app.state.google.connect()
        except GoogleNotConfigured as exc:
            return problem(409, str(exc))
        except GoogleAuthError as exc:
            return problem(400, str(exc))
        return JSONResponse(status.as_dict())

    @api.post("/google/disconnect")
    def google_disconnect(request: Request) -> dict:
        revoked = request.app.state.google.disconnect()
        return {"revoked": revoked, **request.app.state.google.status().as_dict()}

    @api.get("/settings")
    def get_settings(request: Request) -> dict:
        with request.app.state.sessions() as session:
            return {"sheet_id": get_setting(session, SHEET_ID)}

    @api.put("/settings", response_model=None)
    def put_settings(body: SettingsUpdate, request: Request) -> dict | JSONResponse:
        with request.app.state.sessions() as session, session.begin():
            if body.sheet_id is not None:
                try:
                    set_setting(session, SHEET_ID, extract_sheet_id(body.sheet_id))
                except InvalidSheetId as exc:
                    return problem(422, str(exc))
            if body.onboarding_dismissed is not None:
                set_setting(session, ONBOARDING_DISMISSED, body.onboarding_dismissed)
            return {"sheet_id": get_setting(session, SHEET_ID)}

    @api.post("/sync/sheet", response_model=None)
    def sync_sheet(request: Request) -> dict | JSONResponse:
        # A plain `def`: the sync does network and database work in a worker thread.
        try:
            return request.app.state.sync.run()
        except SyncNotReady as exc:
            return problem(409, str(exc))
        except SyncBusy as exc:
            return problem(409, str(exc))
        except SyncFailed as exc:
            return problem(502, f"The sync failed: {exc}")

    @api.get("/sync/runs")
    def sync_runs(request: Request, limit: int = 20) -> list[dict]:
        return request.app.state.sync.runs(limit=max(1, min(limit, 100)))

    api.include_router(build_people_router())
    api.include_router(build_sharing_router())
    api.include_router(build_profile_router())
    api.include_router(build_onboarding_router())
    api.include_router(build_applications_router())
    api.include_router(build_dashboard_router())
    api.include_router(build_contacts_router())
    api.include_router(build_communications_router())
    api.include_router(build_followups_router())
    api.include_router(build_ai_router())
    api.include_router(build_ai_settings_router())
    api.include_router(build_summaries_router())
    api.include_router(build_write_router())

    @api.get("/backups")
    def list_backups(request: Request) -> dict:
        service: BackupService | ManagedBackups = request.app.state.backups
        return {**service.status(), "backups": [b.as_dict() for b in service.list()]}

    @api.post("/backup", response_model=None)
    def backup_now(request: Request) -> dict | JSONResponse:
        # A plain `def`: copying the database runs in a worker thread.
        try:
            return request.app.state.backups.backup_now().as_dict()
        except BackupError as exc:
            return problem(500, f"Backup failed: {exc}")

    app.include_router(api)
    return app


async def _backup_loop(service: BackupService | ManagedBackups, interval: float) -> None:
    """Makes today's backup at start-up if it is missing, then checks again every `interval`
    seconds, so a backup is made each day the app is open. Never lets an error end the loop."""
    while True:
        try:
            await asyncio.to_thread(service.ensure_today)
        except BackupError as exc:
            log.warning("backup failed: %s", exc)
        except Exception as exc:  # keep the loop alive
            log.warning("backup error: %s", type(exc).__name__)
        await asyncio.sleep(interval)


def _user_ids(sessions: sessionmaker[Session]) -> list[str]:
    with sessions() as session:
        return list(session.scalars(select(User.id).where(User.disabled_at.is_(None))
                                    .order_by(User.created_at)))


async def _sync_loop(service: SyncService, interval: float,
                     user_ids: Callable[[], list[str]] | None = None) -> None:
    """Syncs at start-up and then every `interval` seconds. Hosted, that is every person's own
    Sheet in turn. Never lets an error end the loop."""
    while True:
        try:
            if user_ids is None:
                await asyncio.to_thread(service.run_if_ready)
            else:
                await asyncio.to_thread(lambda: service.run_for_everyone(user_ids()))
        except SyncFailed:
            pass  # already recorded in the run history
        except Exception as exc:  # keep the loop alive
            log.warning("background sync error: %s", type(exc).__name__)
        await asyncio.sleep(interval)
