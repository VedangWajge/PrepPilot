"""The app never sends a message (FR-23..25, spec 12). It writes text; the owner sends it.

These tests fail if sending code or a sending permission is ever added. A feature that sends
would be added on purpose, behind its own gate, and this is where that would show up.
"""

import pathlib
import re

from app.google import auth

APP = pathlib.Path(__file__).resolve().parents[1] / "app"

# Ways code sends mail or messages, or opens a page for the user.
SENDING = re.compile(
    r"smtplib|imaplib|poplib|sendmail|webbrowser|"
    r"messages/send|messages\(\)\.send|drafts/send|users\(\)\.(messages|drafts)|"
    r"graph\.facebook\.com|api\.whatsapp|business\.whatsapp|twilio|"
    r"api\.linkedin\.com|linkedin\.com/voyager|"
    r"gmail\.googleapis\.com|mail\.google\.com|wa\.me|"
    r"win32com|Outlook\.Application|osascript|\bmailto:",
    re.I)


def test_the_backend_has_no_code_that_sends_a_message():
    hits = []
    for path in APP.rglob("*.py"):
        for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if line.lstrip().startswith(("#", '"""')):
                continue
            if SENDING.search(line):
                hits.append(f"{path.relative_to(APP)}:{number}: {line.strip()}")
    assert hits == []


def test_no_google_permission_reads_or_sends_mail():
    scopes = " ".join(getattr(auth, name) if isinstance(getattr(auth, name), str)
                      else " ".join(getattr(auth, name))
                      for name in dir(auth) if "SCOPE" in name.upper()
                      and isinstance(getattr(auth, name), (str, list, tuple, set, frozenset)))
    assert scopes, "the scopes were not found"
    assert not re.search(r"gmail|mail\.google|/auth/script|drive", scopes, re.I)


def test_no_route_sends_anything(client):
    paths = client.app.openapi()["paths"]
    sending = [p for p in paths if re.search(r"send|deliver|publish|post-message", p, re.I)]
    assert sending == []
