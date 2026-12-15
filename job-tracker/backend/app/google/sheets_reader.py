"""Reads Sheet1 through the Sheets API with the read-only scope. It can't change the Sheet."""

from __future__ import annotations

import re
from collections.abc import Callable
from typing import Any, Protocol

SHEET_RANGE = "Sheet1!A1:S"
_ID = re.compile(r"^[A-Za-z0-9_-]{20,128}$")
_URL = re.compile(r"^https://docs\.google\.com/spreadsheets/d/([A-Za-z0-9_-]{20,128})(?:[/?#]|$)")


class NotConnected(Exception):
    """Google isn't connected, so there are no credentials to read with."""


class InvalidSheetId(ValueError):
    pass


def extract_sheet_id(text: str) -> str:
    """The spreadsheet ID from a bare ID or a docs.google.com link. Refuses anything else, so a
    stray value never reaches the API call."""
    text = text.strip()
    if _ID.match(text):
        return text
    match = _URL.match(text)
    if match:
        return match.group(1)
    raise InvalidSheetId("Give the Sheet's link or its ID (the long code in the link).")


class SheetsReader(Protocol):
    def read_values(self, sheet_id: str) -> list[list[Any]]: ...


class GoogleSheetsReader:
    def __init__(self, credentials: Callable[[], Any]) -> None:
        self._credentials = credentials

    def read_values(self, sheet_id: str) -> list[list[Any]]:
        from googleapiclient.discovery import build

        creds = self._credentials()
        if creds is None:
            raise NotConnected("Google isn't connected.")
        service = build("sheets", "v4", credentials=creds, cache_discovery=False)
        reply = (
            service.spreadsheets()
            .values()
            .get(
                spreadsheetId=sheet_id,
                range=SHEET_RANGE,
                valueRenderOption="UNFORMATTED_VALUE",  # numbers stay numbers
                dateTimeRenderOption="SERIAL_NUMBER",  # dates arrive as serial numbers
            )
            .execute()
        )
        return reply.get("values", [])
