"""Serving the built frontend: the token is filled in, and only dist/assets is reachable."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from tests.conftest import TOKEN

INDEX = (
    '<!doctype html><html><head><meta name="preppilot-token" content="__PREPPILOT_TOKEN__">'
    '<script type="module" src="/assets/app.js"></script></head><body></body></html>'
)


@pytest.fixture
def dist(tmp_path: Path) -> Path:
    folder = tmp_path / "dist"
    (folder / "assets").mkdir(parents=True)
    (folder / "index.html").write_text(INDEX, encoding="utf-8")
    (folder / "assets" / "app.js").write_text("console.log('hi')", encoding="utf-8")
    (folder / "secret.txt").write_text("not for the browser", encoding="utf-8")
    return folder


@pytest.fixture
def built(settings, make_google, session_factory, make_sync, dist) -> TestClient:
    google, _ = make_google()
    app = create_app(replace(settings, frontend_dist=dist), token=TOKEN, google=google,
                     session_factory=session_factory, sync=make_sync())
    return TestClient(app, base_url=settings.origin)


def test_without_a_build_the_page_says_how_to_build_it(client):
    page = client.get("/").text
    assert "npm run build" in page
    assert f'content="{TOKEN}"' in page


def test_the_built_page_gets_this_runs_token(built):
    page = built.get("/").text
    assert f'content="{TOKEN}"' in page
    assert "__PREPPILOT_TOKEN__" not in page
    assert "/assets/app.js" in page


def test_the_token_is_html_escaped_in_the_page(settings, make_google, session_factory, make_sync,
                                              dist):
    google, _ = make_google()
    app = create_app(replace(settings, frontend_dist=dist), token='a"><script>x</script>',
                     google=google, session_factory=session_factory, sync=make_sync())
    page = TestClient(app, base_url=settings.origin).get("/").text
    assert "<script>x</script>" not in page


def test_assets_are_served_and_the_page_is_never_cached(built):
    r = built.get("/assets/app.js")
    assert r.status_code == 200 and r.text == "console.log('hi')"
    assert built.get("/").headers["cache-control"] == "no-store"
    assert "default-src 'self'" in built.get("/").headers["content-security-policy"]


@pytest.mark.parametrize("path", [
    "/assets/../secret.txt",
    "/assets/%2e%2e/secret.txt",
    "/assets/..%2fsecret.txt",
    "/assets/%2e%2e%2f%2e%2e%2fconftest.py",
    "/assets/missing.js",
    "/assets/",
])
def test_nothing_outside_the_assets_folder_is_reachable(built, path):
    r = built.get(path)
    assert r.status_code == 404
    assert "not for the browser" not in r.text


def test_assets_still_obey_the_host_check(built):
    r = built.get("/assets/app.js", headers={"host": "evil.example"})
    assert r.status_code == 403


def test_built_files_are_cached_by_the_browser_for_a_year_but_the_page_is_not(built):
    asset = built.get("/assets/app.js")
    assert asset.headers["cache-control"] == "private, max-age=31536000, immutable"
    assert built.get("/").headers["cache-control"] == "no-store"
    missing = built.get("/assets/missing.js")
    assert missing.status_code == 404 and missing.headers["cache-control"] == "no-store"


def test_big_built_files_are_compressed_and_the_html_page_never_is(settings, make_google,
                                                                    session_factory, make_sync,
                                                                    dist):
    (dist / "assets" / "big.js").write_text("console.log('hi');" * 500, encoding="utf-8")
    (dist / "index.html").write_text(INDEX + "<!--" + "x" * 5000 + "-->", encoding="utf-8")
    google, _ = make_google()
    app = create_app(replace(settings, frontend_dist=dist), token=TOKEN, google=google,
                     session_factory=session_factory, sync=make_sync())
    browser = TestClient(app, base_url=settings.origin)
    big = browser.get("/assets/big.js", headers={"Accept-Encoding": "gzip"})
    assert big.headers["content-encoding"] == "gzip" and big.text.startswith("console.log")
    page = browser.get("/", headers={"Accept-Encoding": "gzip"})
    assert "content-encoding" not in page.headers  # the page holds the session token
    assert browser.get("/assets/big.js", headers={"Accept-Encoding": "identity"}
                       ).headers.get("content-encoding") is None
