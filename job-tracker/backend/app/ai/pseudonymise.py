"""Pseudonymisation (spec 10.4 step 3): identifying details become tokens before anything leaves.

Names of the people involved, email addresses, profile and other URLs, employee IDs and street
addresses are replaced by tokens such as <CONTACT_1> or <EMAIL_1>. Phone numbers are replaced too,
and stay replaced even when the owner turns masking off for one request. The mapping stays on this
machine, and the real values are put back into a draft locally. Company names and the job title
are left alone: the message needs them.

This hides names and contact details. It is not anonymity: what a message says can still point to
a person. The preview says so.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# A match may only start where the previous character could not be part of it: without that, a long
# run of letters costs a scan from every position.
EMAIL = r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"
URL = r"(?:https?://|www\.)[^\s<>\"')]+"
PHONE = r"(?<![\w<])\+?\d[\d\s().-]{6,}\d(?!\w)"
EMPLOYEE_ID = (
    r"\b(?:emp(?:loyee)?|staff|badge|id)[\s_#:.-]{0,5}(?:(?:id|no\.?|number)[\s_#:.-]{0,5})?"
    r"[A-Za-z]{0,3}\d{3,}\b"
)
ADDRESS = (
    r"\b\d{1,5}[A-Za-z]?[,\s]+(?:[A-Za-z][\w.'-]*[,\s]+){0,4}"
    r"(?:street|st|road|rd|avenue|ave|lane|ln|drive|dr|boulevard|blvd|nagar|marg|colony|sector)\b\.?"
)
TOKEN = re.compile(r"<([A-Za-z]+_\d+(?:_[A-Za-z]+)?)>")
PERSON = re.compile(r"<([A-Z]+_\d+)")
ISO_DATE_START = re.compile(r"\d{4}-\d{2}-\d{2}")
MIN_NAME_PART = 3
KIND_WORD = {"email": "EMAIL", "url": "URL", "phone": "PHONE", "other": "DETAIL"}


@dataclass(frozen=True)
class Person:
    label: str  # "CONTACT" or "SENDER"
    name: str | None
    email: str | None = None
    phone: str | None = None
    linkedin_url: str | None = None


def _digits(text: str) -> int:
    return sum(c.isdigit() for c in text)


class Masker:
    """Masks text and puts the real values back. One Masker is one request: tokens are shared."""

    def __init__(self, people: list[Person], *, mask_identifying: bool = True) -> None:
        self.enabled = mask_identifying
        self.map: dict[str, str] = {}  # token -> the real value
        self._used: dict[str, str] = {}  # token -> kind, for what was actually replaced
        self._tokens: dict[tuple[str, str], str] = {}
        self._issued: dict[str, int] = {}
        self._handlers: list[tuple[str, str | None]] = []
        parts: list[str] = []

        def add(pattern: str, kind: str, fixed: str | None = None) -> None:
            parts.append(f"(?P<g{len(self._handlers)}>{pattern})")
            self._handlers.append((kind, fixed))

        for person in people:
            if person.phone:
                add(re.escape(person.phone), "phone")
        if mask_identifying:
            counters: dict[str, int] = {}
            for person in people:
                counters[person.label] = counters.get(person.label, 0) + 1
                self._add_person(add, f"{person.label}_{counters[person.label]}", person)
            add(EMAIL, "email")
            add(URL, "url")
            add(EMPLOYEE_ID, "other")
            add(ADDRESS, "other")
        add(PHONE, "phone")
        self._pattern = re.compile("|".join(parts), re.IGNORECASE)

    def _add_person(self, add, label: str, person: Person) -> None:
        for value, kind in ((person.email, "email"), (person.linkedin_url, "url")):
            if value:
                add(re.escape(value), kind)
        name = " ".join((person.name or "").split())
        if len(name) < MIN_NAME_PART or name.lower() == "me":
            return
        full = f"<{label}>"
        self.map[full] = name
        add(r"(?<!\w)" + r"\s+".join(re.escape(w) for w in name.split()) + r"(?!\w)", "name", full)
        words = name.split()
        if len(words) > 1:
            for position, word in enumerate(words):
                if len(word) < MIN_NAME_PART:
                    continue
                last = position == len(words) - 1
                where = "FIRST" if position == 0 else "LAST" if last else "MID"
                token = f"<{label}_{where}>"
                self.map[token] = word
                add(r"(?<!\w)" + re.escape(word) + r"(?!\w)", "name", token)

    def _issue(self, kind: str, value: str) -> str:
        key = (kind, value.lower())
        if key not in self._tokens:
            self._issued[kind] = self._issued.get(kind, 0) + 1
            token = f"<{KIND_WORD[kind]}_{self._issued[kind]}>"
            self._tokens[key] = token
            self.map[token] = value
        return self._tokens[key]

    def _replace(self, match: re.Match[str]) -> str:
        kind, fixed = self._handlers[int(match.lastgroup[1:])]
        text = match.group(0)
        if kind == "phone" and (
            ISO_DATE_START.match(text) or not (text.startswith("+") or _digits(text) >= 10)
        ):
            return text  # a date or a plain number, not a phone number
        if fixed is not None:
            self._used[fixed] = kind
            return fixed
        value = text.rstrip(".,;:")  # keep sentence punctuation outside the token
        token = self._issue(kind, value)
        self._used[token] = kind
        return token + text[len(value):]

    def mask(self, text: str) -> str:
        return self._pattern.sub(self._replace, text)

    def unmask(self, text: str) -> str:
        """Puts the real values back. A token the model changed in case still works."""
        return TOKEN.sub(lambda m: self.map.get(f"<{m.group(1).upper()}>", m.group(0)), text)

    def counts(self) -> dict[str, int]:
        """How many distinct things were masked, by kind, for the preview."""
        people = {m.group(1) for t, k in self._used.items()
                  if k == "name" and (m := PERSON.match(t))}
        kinds = list(self._used.values())
        return {
            "names": len(people),
            "emails": kinds.count("email"),
            "phones": kinds.count("phone"),
            "urls": kinds.count("url"),
            "other": kinds.count("other"),
        }

    def map_for_storage(self) -> dict[str, str]:
        """Only what was used, so a stored map holds nothing that was not in the request."""
        return {t: v for t, v in self.map.items() if t in self._used}


def unmask_with(mapping: dict[str, str], text: str) -> str:
    """Puts real values back using a stored map. A token the model changed in case still works."""
    return TOKEN.sub(lambda m: mapping.get(f"<{m.group(1).upper()}>", m.group(0)), text)
