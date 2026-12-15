"""The FastAPI app. Build it with create_app(); run it with `python -m app`."""

from __future__ import annotations

import html

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse

from app import __version__
from app.config import Settings
from app.google.auth import GoogleAuth, GoogleAuthError, GoogleNotConfigured
from app.problems import install_problem_handlers, problem
from app.security import LocalOnlyMiddleware, new_token

PLACEHOLDER_PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>PrepPilot</title>
<meta name="preppilot-token" content="{token}"></head>
<body><h1>PrepPilot backend</h1>
<p>The backend is running. The app screens arrive in a later milestone.</p></body></html>
"""


def create_app(
    settings: Settings | None = None,
    token: str | None = None,
    google: GoogleAuth | None = None,
) -> FastAPI:
    settings = settings or Settings.from_env()
    token = token or new_token()
    google = google or GoogleAuth(settings.google_client_file)

    # The interactive docs and the OpenAPI schema are off: nothing needs them in this local app.
    app = FastAPI(title="PrepPilot", version=__version__, docs_url=None, redoc_url=None,
                  openapi_url=None)
    app.state.settings = settings
    app.state.google = google
    app.add_middleware(LocalOnlyMiddleware, settings=settings, token=token)
    install_problem_handlers(app)

    @app.get("/", response_class=HTMLResponse, include_in_schema=False)
    def index() -> HTMLResponse:
        # The one place the token is handed out. The Host and Origin checks have already run.
        return HTMLResponse(PLACEHOLDER_PAGE.format(token=html.escape(token)))

    api = APIRouter(prefix="/api")

    @api.get("/health")
    def health() -> dict[str, str]:
        return {"status": "ok", "version": __version__}

    @api.get("/system/status")
    def system_status(request: Request) -> dict:
        return {"app_version": __version__, "google": request.app.state.google.status().as_dict()}

    @api.post("/google/connect")
    def google_connect(request: Request) -> JSONResponse:
        # A plain `def`, so it runs in a worker thread while the browser sign-in is open.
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

    app.include_router(api)
    return app
