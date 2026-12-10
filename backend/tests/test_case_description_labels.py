"""The case description people read carries plain labels; the analysis keeps
the model's instructions (2026-12-09). Seen by a lawyer in a client's shared
summary: "(state them as the client's answers; do not contradict or rewrite
them)" and "Unknown to the client (do not assume either way)"."""
import pytest

from app.services import case_service, intake_service
from tests.test_intake_subtype_flow import _case, _fill, _step2, ai, client  # noqa: F401

pytestmark = pytest.mark.integration


async def test_description_has_plain_labels_and_the_analysis_keeps_instructions(client, ai):
    token = await _fill(client, _step2())
    out = await intake_service.convert_to_case(token, client)
    case = await _case(out["case_id"])
    desc = case["description"]
    assert "do not contradict" not in desc and "do not assume" not in desc
    assert "The client's answers in the intake form:" in desc
    assert "Not known to the client:" in desc
    # The analysis prompt still gets the instructions, from its own copy.
    assert "do not assume either way" in ai["query"]
    assert "do not assume either way" in case["analysis_input"]
    # And that copy never leaves the API.
    assert "analysis_input" not in case_service._public_case(case)
