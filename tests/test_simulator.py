from types import SimpleNamespace

import pytest

from interview_sim import personas
from interview_sim.simulator import (
    END_TOKEN,
    Agent,
    RefusalError,
    render_markdown,
    run_interview,
)


class ScriptedClient:
    """Fake Anthropic client that replays a fixed list of replies and records requests."""

    def __init__(self, replies, stop_reason="end_turn"):
        self.replies = list(replies)
        self.calls = []
        self.stop_reason = stop_reason
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        self.calls.append({**kwargs, "messages": [dict(m) for m in kwargs["messages"]]})
        text = self.replies.pop(0)
        return SimpleNamespace(
            content=[SimpleNamespace(type="text", text=text)],
            stop_reason=self.stop_reason,
        )


@pytest.fixture
def schedule():
    return personas.InterviewSchedule()


def make_agents(schedule, interviewer_replies, candidate_replies):
    profile = "Vedang Wajge. Junior SDE at Sciative."
    iv = Agent(personas.interviewer(schedule, profile), ScriptedClient(interviewer_replies))
    cd = Agent(personas.candidate(schedule, profile), ScriptedClient(candidate_replies))
    return iv, cd


def test_interview_stops_on_end_token(schedule):
    iv, cd = make_agents(
        schedule,
        ["Hi, tell me about yourself.", f"Thanks, that's all.\n{END_TOKEN}"],
        ["I'm Vedang..."],
    )
    transcript = run_interview(iv, cd, max_rounds=10)
    assert [t.speaker for t in transcript] == ["Ananya Iyer", "Vedang Wajge", "Ananya Iyer"]
    assert END_TOKEN not in transcript[-1].text


def test_histories_alternate_and_mirror(schedule):
    iv, cd = make_agents(schedule, ["Q1", "Q2", END_TOKEN], ["A1", "A2"])
    run_interview(iv, cd, max_rounds=10)
    assert [m["role"] for m in iv.history] == ["user", "assistant"] * 3
    assert [m["role"] for m in cd.history] == ["user", "assistant"] * 2
    # The candidate hears exactly what the interviewer said, and vice versa.
    assert cd.history[0]["content"] == "Q1"
    assert iv.history[2]["content"] == "A1"


def test_max_rounds_caps_conversation_and_adds_time_check(schedule):
    iv, cd = make_agents(schedule, ["Q"] * 3, ["A"] * 3)
    transcript = run_interview(iv, cd, max_rounds=3, wrap_up_at=2)
    assert len(transcript) == 6
    sent_to_interviewer = [m["content"] for m in iv.history if m["role"] == "user"]
    assert "Time check" not in sent_to_interviewer[1]
    assert "Time check" in sent_to_interviewer[2]


def test_request_shape(schedule):
    iv, cd = make_agents(schedule, [END_TOKEN], [])
    run_interview(iv, cd)
    call = iv.client.calls[0]
    assert call["model"] == "claude-opus-5-5"
    assert call["output_config"] == {"effort": "medium"}
    assert call["fallbacks"] == "default"
    assert call["system"][0]["cache_control"] == {"type": "ephemeral"}
    assert "thinking" not in call  # Opus 5.5 rejects disabled thinking / budgets


def test_refusal_raises(schedule):
    profile = "x"
    agent = Agent(
        personas.interviewer(schedule, profile), ScriptedClient(["no"], stop_reason="refusal")
    )
    with pytest.raises(RefusalError):
        agent.respond("hello")


def test_render_markdown(schedule):
    iv, cd = make_agents(schedule, ["Hello", END_TOKEN], ["Hi"])
    md = render_markdown(run_interview(iv, cd), schedule, iv.persona, cd.persona)
    assert md.startswith("# Mock technical interview")
    assert "**Ananya Iyer:**" in md and "**Vedang Wajge:**" in md
