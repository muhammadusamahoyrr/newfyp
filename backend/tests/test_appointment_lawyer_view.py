"""The lawyer's view for the client after a consultation (2026-12-10).

Optional on completion. A choice always comes with a reason. The client sees
it; the private notes stay private.
"""
import pytest
from pydantic import ValidationError

from app.schemas.appointment import CompleteAppointmentRequest
from tests.test_appointment_transitions import _book, _confirm, _elapse, parties  # noqa: F401

pytestmark = pytest.mark.integration


def test_a_view_needs_a_known_choice_and_a_reason():
    ok = CompleteAppointmentRequest(lawyer_view={"choice": "gather_papers", "reason": "  Bring the bank slip.  "})
    assert ok.lawyer_view.reason == "Bring the bank slip."
    for bad in ({"choice": "win", "reason": "x"}, {"choice": "proceed", "reason": "   "},
                {"choice": "proceed", "reason": "x" * 401}, {"choice": "proceed"}):
        with pytest.raises(ValidationError):
            CompleteAppointmentRequest(lawyer_view=bad)
    assert CompleteAppointmentRequest().lawyer_view is None


async def test_the_client_sees_the_view_but_not_the_private_notes(parties):  # noqa: F811
    from app.services import appointment_service

    appt = await _book(parties)
    await _confirm(appt["id"], parties["lawyer_id"])
    await _elapse(appt["id"])
    await appointment_service.complete_appointment(
        appt_id=appt["id"], lawyer_id=parties["lawyer_id"],
        lawyer_notes="Private: client was late", meeting_link=None,
        lawyer_view={"choice": "gather_papers", "reason": "Get the bank return slip first."})

    seen = await appointment_service.get_appointment(appt["id"], parties["client_id"], "client")
    assert seen["lawyer_view"]["choice"] == "gather_papers"
    assert seen["lawyer_view"]["reason"] == "Get the bank return slip first."
    assert seen["lawyer_view"]["at"]
    assert "lawyer_notes" not in seen

    mine = await appointment_service.get_appointment(appt["id"], parties["lawyer_id"], "lawyer")
    assert mine["lawyer_view"]["choice"] == "gather_papers"
    assert mine["lawyer_notes"] == "Private: client was late"


async def test_completing_without_a_view_shares_none(parties):  # noqa: F811
    from app.services import appointment_service

    appt = await _book(parties)
    await _confirm(appt["id"], parties["lawyer_id"])
    await _elapse(appt["id"])
    await appointment_service.complete_appointment(
        appt_id=appt["id"], lawyer_id=parties["lawyer_id"], lawyer_notes=None, meeting_link=None)
    seen = await appointment_service.get_appointment(appt["id"], parties["client_id"], "client")
    assert "lawyer_view" not in seen
