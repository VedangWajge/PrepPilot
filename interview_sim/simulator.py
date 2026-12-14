"""Runs the conversation between the interviewer agent and the candidate agent.

Each agent keeps its own message history: its own lines are `assistant` turns and the
other agent's lines arrive as `user` turns. The interviewer speaks first and ends the
interview by emitting END_TOKEN.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol

from .personas import END_TOKEN, InterviewSchedule, Persona

DEFAULT_MODEL = "claude-opus-5-5"
FALLBACK_BETA = "server-side-fallback-2026-07-01"
KICKOFF = "*The candidate has joined the video call. Begin the interview.*"


class MessagesClient(Protocol):
    """The slice of `anthropic.Anthropic` this module uses (makes tests easy to fake)."""

    beta: Any


class RefusalError(RuntimeError):
    pass


@dataclass
class Agent:
    persona: Persona
    client: MessagesClient
    model: str = DEFAULT_MODEL
    effort: str = "medium"
    max_tokens: int = 4000
    history: list[dict[str, str]] = field(default_factory=list)

    def respond(self, incoming: str) -> str:
        self.history.append({"role": "user", "content": incoming})
        response = self.client.beta.messages.create(
            model=self.model,
            max_tokens=self.max_tokens,
            # Stable per agent, so it's cached after the first turn.
            system=[
                {
                    "type": "text",
                    "text": self.persona.system_prompt,
                    "cache_control": {"type": "ephemeral"},
                }
            ],
            messages=self.history,
            output_config={"effort": self.effort},
            # If the model declines a turn, the API retries it on a fallback model.
            betas=[FALLBACK_BETA],
            fallbacks="default",
        )
        if response.stop_reason == "refusal":
            raise RefusalError(f"{self.persona.name}'s turn was declined by the model")
        text = "".join(b.text for b in response.content if b.type == "text").strip()
        self.history.append({"role": "assistant", "content": text})
        return text


@dataclass
class Turn:
    speaker: str
    text: str


def run_interview(
    interviewer: Agent,
    candidate: Agent,
    max_rounds: int = 30,
    wrap_up_at: int | None = None,
    on_turn: Any = None,
) -> list[Turn]:
    """Alternate turns until the interviewer emits END_TOKEN or max_rounds is reached.

    A round is one interviewer turn plus one candidate reply. From `wrap_up_at` onward a
    time check is attached to the candidate's message so the interviewer closes out.
    """
    if wrap_up_at is None:
        wrap_up_at = max(1, max_rounds - 3)

    transcript: list[Turn] = []

    def record(speaker: str, text: str) -> None:
        turn = Turn(speaker, text)
        transcript.append(turn)
        if on_turn:
            on_turn(turn)

    to_interviewer = KICKOFF
    for round_no in range(1, max_rounds + 1):
        question = interviewer.respond(to_interviewer)
        ended = END_TOKEN in question
        record(interviewer.persona.name, question.replace(END_TOKEN, "").strip())
        if ended:
            break
        answer = candidate.respond(question)
        record(candidate.persona.name, answer)
        to_interviewer = answer
        if round_no >= wrap_up_at:
            to_interviewer += (
                "\n\n[Time check: about 5 minutes left. Move to the candidate's "
                "questions and close the interview.]"
            )
    return transcript


def render_markdown(
    transcript: list[Turn],
    schedule: InterviewSchedule,
    interviewer: Persona,
    candidate: Persona,
) -> str:
    lines = [
        f"# Mock technical interview: {schedule.role}",
        "",
        schedule.as_markdown(),
        "",
        f"**Interviewer:** {interviewer.name}, {interviewer.title}  ",
        f"**Candidate:** {candidate.name}, {candidate.title}",
        "",
        "---",
        "",
    ]
    for turn in transcript:
        lines += [f"**{turn.speaker}:**", "", turn.text, ""]
    return "\n".join(lines).rstrip() + "\n"
