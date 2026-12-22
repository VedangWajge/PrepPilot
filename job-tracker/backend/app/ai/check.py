"""The post-generation check (spec 10.3): what in a draft is not in the owner's records.

It flags every date, number, name, email address and URL in the draft that does not appear in the
context the draft was made from, and lists any [[fill: ...]] placeholder the model left. Flags are
advice ("not found in your records: check before sending"): a person reads the draft before
anything is used. Placeholders are different: they block "Open in Gmail" until they are edited.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date

PLACEHOLDER = re.compile(r"\[\[fill:[^\]]*\]\]", re.IGNORECASE)
EMAIL = re.compile(r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
URL = re.compile(r"(?:https?://|www\.)[^\s<>\"')]+")
NUMBER = re.compile(r"(?<![\w.])\d[\d,]*(?:\.\d+)?(?![\w])")
MONTHS = {m: i for i, m in enumerate(
    ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], start=1)}
MON = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
DATE_FORMS = [
    (re.compile(r"\b(\d{4})-(\d{2})-(\d{2})\b"), "ymd"),
    (re.compile(rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+{MON},?(?:\s+(\d{{4}}))?\b", re.I), "dmy"),
    (re.compile(rf"\b{MON}\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:,?\s+(\d{{4}}))?\b", re.I), "mdy"),
    (re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{2,4})\b"), "slash"),
]
WORD = re.compile(r"\b[A-Z][a-z]{2,}\b")
SENTENCE_START = re.compile(r"(?:^|[.!?:]\s+|\n\s*)([A-Z][a-z]+)")
NOT_NAMES = {
    "hi", "hello", "dear", "thanks", "thank", "regards", "best", "sincerely", "cheers", "please",
    "kind", "warm", "yours", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday",
    "sunday", "january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december", "subject", "email", "linkedin", "whatsapp",
}


@dataclass(frozen=True)
class Flag:
    kind: str  # date, number, name, email, url
    value: str


@dataclass
class CheckResult:
    flags: list[Flag] = field(default_factory=list)
    placeholders: list[str] = field(default_factory=list)

    @property
    def blocks_compose(self) -> bool:
        """Leftover placeholders block "Open in Gmail" until they are edited."""
        return bool(self.placeholders)

    def as_dict(self) -> dict:
        return {"flags": [{"kind": f.kind, "value": f.value} for f in self.flags],
                "placeholders": self.placeholders, "blocks_compose": self.blocks_compose}


DateKey = tuple[int | None, int, int]  # year (or None), month, day


def _dates(text: str) -> tuple[set[DateKey], list[tuple[str, DateKey]], list[tuple[int, int]]]:
    """Every (year or None, month, day) in the text, with the spans they came from."""
    found: set[DateKey] = set()
    listed: list[tuple[str, DateKey]] = []
    spans: list[tuple[int, int]] = []
    for pattern, form in DATE_FORMS:
        for m in pattern.finditer(text):
            try:
                if form == "ymd":
                    key = (int(m[1]), int(m[2]), int(m[3]))
                elif form == "dmy":
                    key = (int(m[3]) if m[3] else None, MONTHS[m[2][:3].lower()], int(m[1]))
                elif form == "mdy":
                    key = (int(m[3]) if m[3] else None, MONTHS[m[1][:3].lower()], int(m[2]))
                else:
                    year = int(m[3]) + (2000 if int(m[3]) < 100 else 0)
                    key = (year, int(m[2]), int(m[1]))
                date(key[0] or 2000, key[1], key[2])
            except (ValueError, KeyError):
                continue
            found.add(key)
            listed.append((m.group(0), key))
            spans.append(m.span())
    return found, listed, spans


def _blank(text: str, spans: list[tuple[int, int]]) -> str:
    chars = list(text)
    for start, end in spans:
        chars[start:end] = " " * (end - start)
    return "".join(chars)


def _same_date(a: DateKey, b: DateKey) -> bool:
    return a[1:] == b[1:] and (a[0] is None or b[0] is None or a[0] == b[0])


def check_draft(draft: str, context: str) -> CheckResult:
    """Compare a draft with the plain text of the context it was made from."""
    result = CheckResult(placeholders=PLACEHOLDER.findall(draft))
    body = PLACEHOLDER.sub(" ", draft)
    seen: set[tuple[str, str]] = set()

    def flag(kind: str, value: str) -> None:
        if (kind, value.lower()) not in seen:
            seen.add((kind, value.lower()))
            result.flags.append(Flag(kind, value))

    context_emails = {e.lower() for e in EMAIL.findall(context)}
    for email in EMAIL.findall(body):
        if email.lower() not in context_emails:
            flag("email", email)
    context_urls = {u.lower().rstrip(".,;:") for u in URL.findall(context)}
    for url in URL.findall(body):
        if url.lower().rstrip(".,;:") not in context_urls:
            flag("url", url.rstrip(".,;:"))
    plain = EMAIL.sub(" ", URL.sub(" ", body))

    known_dates, _, _ = _dates(context)
    _, listed, spans = _dates(plain)
    for text, key in listed:
        if not any(_same_date(key, known) for known in known_dates):
            flag("date", text)
    plain = _blank(plain, spans)

    context_plain = EMAIL.sub(" ", URL.sub(" ", context))
    _, _, context_spans = _dates(context_plain)
    context_numbers = {
        n.replace(",", "") for n in NUMBER.findall(_blank(context_plain, context_spans))}
    for number in NUMBER.findall(plain):
        if number.replace(",", "") not in context_numbers:
            flag("number", number)

    vocabulary = {w.lower() for w in re.findall(r"[A-Za-z]+", context)}
    starts = {m.start(1) for m in SENTENCE_START.finditer(plain)}
    for m in WORD.finditer(plain):
        word = m.group(0)
        if m.start() in starts or word.lower() in NOT_NAMES or word.lower() in vocabulary:
            continue
        flag("name", word)
    return result
