"""Constrained, fail-safe query rewrite (2026-12-12). Deep trace: 4 of 8 rewrites
came back EMPTY, others invented Indian law (IPC 506, IT Act 66A, Motor Vehicles
Act) or guessed section numbers. No live LLM here: the fast LLM is faked."""
import asyncio
from types import SimpleNamespace

import pytest

import app.ai.nodes.retrieval_node as rn


class _FakeLLM:
    def __init__(self, replies):
        self.replies, self.calls = list(replies), []

    def invoke(self, messages):
        self.calls.append(messages)
        r = self.replies.pop(0)
        if isinstance(r, Exception):
            raise r
        return SimpleNamespace(content=r)


@pytest.fixture
def fake(monkeypatch):
    def install(*replies):
        llm = _FakeLLM(replies)
        monkeypatch.setattr(rn, "get_fast_llm", lambda purpose=None: llm)
        return llm
    return install


def run(q, english=False):
    return asyncio.run(rn._expand_query(q, english))


def test_good_rewrite_is_appended(fake):
    llm = fake("cheating dishonest inducement recovery of money")
    assert run("he took my money for a job abroad") == \
        "he took my money for a job abroad cheating dishonest inducement recovery of money"
    assert len(llm.calls) == 1
    assert "Never Indian law" in llm.calls[0][0]["content"]


def test_empty_then_good_retries_once(fake):
    llm = fake("", "criminal intimidation extortion")
    assert run("he threatens to post my pictures").endswith("criminal intimidation extortion")
    assert len(llm.calls) == 2 and "previous answer was empty" in llm.calls[1][0]["content"]


@pytest.mark.parametrize("bad", [
    "IPC 506 criminal intimidation",
    "Information Technology Act Section 66A offence",
    "Motor Vehicles Act negligence compensation",
    "Dowry Prohibition Act 1961 dowry recovery",
    "Encroachment Act 1974 illegal possession",
])
def test_foreign_law_rejected_falls_back_to_query(fake, bad):
    fake(bad, bad)
    assert run("my neighbour occupied my plot") == "my neighbour occupied my plot"


def test_two_failures_return_query_and_exception_is_safe(fake):
    fake("", "")
    assert run("salary not paid") == "salary not paid"
    fake(RuntimeError("provider down"))
    assert run("salary not paid") == "salary not paid"


def test_invented_numbers_stripped_given_numbers_kept(fake):
    fake("PPC Section 489-F dishonoured cheque CrPC 437 bail")
    out = run("cheque bounced, is 489-F bailable")
    assert "489-F" in out and "437" not in out and "bail" in out


def test_no_legal_term_rejected(fake):
    fake("hello how are you", "nice weather")
    assert run("help me") == "help me"
