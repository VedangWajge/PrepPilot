# ruff: noqa: F401, F811  (fixtures are imported from test_accounts and test_sharing)
"""Getting a new person started: the template Sheet link, and what is already set up.

All values are made up. Google is never called."""

import dataclasses

import pytest

from app.config import ConfigError
from tests.test_accounts import (
    FRIEND,
    _reset_flow,
    admin_browser,
    hosted,
    invite,
    make_site,
    owner_data,
    signed_in,
    site,
    stored_hash,
    tokenised,
)

TEMPLATE_ID = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"
TEMPLATE = f"https://docs.google.com/spreadsheets/d/{TEMPLATE_ID}/edit?usp=sharing"
MY_SHEET = "1ZyXwVuTsRqPoNmLkJiHgFeDcBa9876543210"


def test_the_template_link_must_be_a_google_sheet(hosted):
    with_link = dataclasses.replace(hosted, sheet_template_url=TEMPLATE)
    with_link.check_hosted()
    assert with_link.sheet_copy_url == f"https://docs.google.com/spreadsheets/d/{TEMPLATE_ID}/copy"
    for bad in ("http://docs.google.com/spreadsheets/d/" + TEMPLATE_ID,
                "https://evil.example/spreadsheets/d/" + TEMPLATE_ID,
                "https://docs.google.com/document/d/" + TEMPLATE_ID, "not a link"):
        with pytest.raises(ConfigError):
            dataclasses.replace(hosted, sheet_template_url=bad).check_hosted()
    assert dataclasses.replace(hosted, sheet_template_url=None).sheet_copy_url is None


@pytest.fixture
def with_template(hosted, session_factory, make_sync):
    return make_site(dataclasses.replace(hosted, sheet_template_url=TEMPLATE), session_factory,
                     make_sync)


def test_a_new_person_is_told_where_to_copy_the_template_and_that_nothing_is_set_up(
        with_template):
    invite(with_template, FRIEND)
    friend = signed_in(with_template, FRIEND)
    status = friend.get("/api/system/status", headers=tokenised(friend)).json()
    assert status["onboarding"] == {
        "copy_url": f"https://docs.google.com/spreadsheets/d/{TEMPLATE_ID}/copy",
        "sheet_set": False, "dismissed": False}


def test_pasting_a_sheet_link_is_remembered_for_that_person_only(with_template, owner_data):
    invite(with_template, FRIEND)
    friend = signed_in(with_template, FRIEND)
    reply = friend.put("/api/settings", json={"sheet_id": f"https://docs.google.com/spreadsheets/"
                                                          f"d/{MY_SHEET}/edit"},
                       headers=tokenised(friend))
    assert reply.status_code == 200 and reply.json()["sheet_id"] == MY_SHEET
    assert friend.get("/api/system/status", headers=tokenised(friend)).json()[
        "onboarding"]["sheet_set"] is True
    owner = admin_browser(with_template)
    seen = owner.get("/api/settings", headers=tokenised(owner)).json()
    assert seen["sheet_id"] is None  # not the friend's Sheet


def test_hiding_the_get_started_card_is_remembered_for_that_person_only(with_template):
    invite(with_template, FRIEND)
    friend = signed_in(with_template, FRIEND)
    hidden = friend.put("/api/settings", json={"onboarding_dismissed": True},
                        headers=tokenised(friend))
    assert hidden.status_code == 200
    status = friend.get("/api/system/status", headers=tokenised(friend)).json()
    assert status["onboarding"]["dismissed"] is True
    owner = admin_browser(with_template)
    assert owner.get("/api/system/status", headers=tokenised(owner)).json()[
        "onboarding"]["dismissed"] is False


def test_a_bad_sheet_link_is_refused_and_changes_nothing(with_template):
    invite(with_template, FRIEND)
    friend = signed_in(with_template, FRIEND)
    assert friend.put("/api/settings", json={"sheet_id": "https://example.com/x"},
                      headers=tokenised(friend)).status_code == 422
    assert friend.get("/api/settings", headers=tokenised(friend)).json()["sheet_id"] is None
