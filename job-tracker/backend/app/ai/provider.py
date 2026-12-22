"""The provider interface (spec 10.1) and the Claude hand-off.

A provider turns an approved prompt into text, or says why it can't. The Claude hand-off is a
provider that makes no call at all: it returns the masked prompt for the owner to paste into
Claude, and the reply comes back by hand (spec 10.5). Paid providers are never added on their own.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol

CLAUDE_URL = "https://claude.ai/new"


@dataclass(frozen=True)
class Prompt:
    system: str
    user: str

    def as_text(self) -> str:
        """The whole prompt as one piece of text, exactly as it is sent or copied."""
        return f"{self.system}\n\n{self.user}"


@dataclass(frozen=True)
class Ok:
    text: str


@dataclass(frozen=True)
class HandoffRequired:
    """Nothing was sent. The owner copies `prompt` into the provider and pastes the reply back."""

    prompt: str
    open_url: str


@dataclass(frozen=True)
class QuotaExhausted:
    retry_after: float | None = None


@dataclass(frozen=True)
class RateLimited:
    retry_after: float | None = None


@dataclass(frozen=True)
class Unavailable:
    reason: str


@dataclass(frozen=True)
class Blocked:
    reason: str


GenerationResult = Ok | HandoffRequired | QuotaExhausted | RateLimited | Unavailable | Blocked


class Provider(Protocol):
    name: str  # "gemini", "claude_handoff", later "claude_api", "ollama"
    label: str  # what the preview names as the receiver
    external: bool  # True when the prompt leaves this machine without a person copying it
    requires_handoff: bool  # True for manual copy and paste

    def generate(self, prompt: Prompt) -> GenerationResult: ...


class ClaudeHandoff:
    name = "claude_handoff"
    label = "Claude (copy and paste)"
    external = False
    requires_handoff = True

    def generate(self, prompt: Prompt) -> GenerationResult:
        return HandoffRequired(prompt=prompt.as_text(), open_url=CLAUDE_URL)
