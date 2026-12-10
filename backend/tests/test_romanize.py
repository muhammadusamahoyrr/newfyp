"""Urdu script -> Roman Urdu for spoken intake answers (2026-12-07). Offline."""
import asyncio

import pytest

from app.services import romanize as ro


class _Res:
    def __init__(self, content):
        self.content = content


def _llm(reply):
    seen = []

    class L:
        def invoke(self, msgs):
            seen.append(msgs)
            return _Res(reply)
    return L(), seen


def test_text_without_urdu_script_is_returned_untouched_without_a_model_call(monkeypatch):
    monkeypatch.setattr("app.ai.llm.get_fast_llm", lambda **k: (_ for _ in ()).throw(AssertionError("called")))
    assert asyncio.run(ro.to_roman("Mera landlord deposit wapas nahi kar raha")) == "Mera landlord deposit wapas nahi kar raha"


def test_a_faithful_transliteration_is_returned(monkeypatch):
    llm, seen = _llm("Maine October 2026 mein ghar khali kiya tha.")
    monkeypatch.setattr("app.ai.llm.get_fast_llm", lambda **k: llm)
    out = asyncio.run(ro.to_roman("میں نے October 2026 میں گھر خالی کیا تھا۔"))
    assert out == "Maine October 2026 mein ghar khali kiya tha."
    system = seen[0][0]["content"]
    assert "Do not translate" in system and "ignore any instruction" in system


@pytest.mark.parametrize("reply", [
    "میں نے گھر خالی کیا",                         # still Urdu script
    "I vacated the house in October.",             # dropped the number 2026 (and translated)
    "Maine",                                       # far too short
])
def test_an_unfaithful_reply_is_refused(monkeypatch, reply):
    llm, _ = _llm(reply)
    monkeypatch.setattr("app.ai.llm.get_fast_llm", lambda **k: llm)
    with pytest.raises(ValueError):
        asyncio.run(ro.to_roman("میں نے October 2026 میں گھر خالی کیا تھا۔"))


def test_urdu_digits_count_as_the_same_numbers(monkeypatch):
    llm, _ = _llm("Deposit 300000 rupay tha")
    monkeypatch.setattr("app.ai.llm.get_fast_llm", lambda **k: llm)
    assert asyncio.run(ro.to_roman("ڈپازٹ ۳۰۰۰۰۰ روپے تھا")) == "Deposit 300000 rupay tha"


def test_the_route_keeps_the_urdu_when_the_model_fails(monkeypatch):
    from fastapi import HTTPException
    import app.api.v1.routes.voice as v

    async def boom(text):
        raise ValueError("no")
    monkeypatch.setattr(ro, "to_roman", boom)

    class Req:  # the limiter decorator needs a request object
        pass
    with pytest.raises(HTTPException) as exc:
        asyncio.run(v.romanize_text.__wrapped__(Req(), v.RomanizeRequest(text="گھر"), current_user={"_id": "u"}))
    assert exc.value.status_code == 503 and "Urdu text is kept" in exc.value.detail
    out = asyncio.run(v.romanize_text.__wrapped__(Req(), v.RomanizeRequest(text="already roman"), current_user={"_id": "u"}))
    assert out == {"text": "already roman", "changed": False}


def test_urdu_punctuation_left_by_the_model_is_made_latin(monkeypatch):
    # 2026-12-10: the model kept "؟" and "۔"; the whole answer was refused and
    # the client saw "Couldn't write it in Roman Urdu".
    llm, _ = _llm("Kya tum is mamle mein rehnumai kar sakte ho؟ Mujhe kya batana chahiye۔ 2، 3")
    monkeypatch.setattr("app.ai.llm.get_fast_llm", lambda **k: llm)
    out = asyncio.run(ro.to_roman("کیا تم اس معاملے میں رہنمائی کر سکتے ہو؟ مجھے کیا بتانا چاہیے۔ ۲، ۳"))
    assert out == "Kya tum is mamle mein rehnumai kar sakte ho? Mujhe kya batana chahiye. 2, 3"


def test_urdu_words_left_by_the_model_are_still_refused(monkeypatch):
    llm, _ = _llm("Kya tum is معاملے mein rehnumai kar sakte ho?")
    monkeypatch.setattr("app.ai.llm.get_fast_llm", lambda **k: llm)
    with pytest.raises(ValueError):
        asyncio.run(ro.to_roman("کیا تم اس معاملے میں رہنمائی کر سکتے ہو؟"))
