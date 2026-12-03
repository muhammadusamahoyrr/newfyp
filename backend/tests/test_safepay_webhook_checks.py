"""Safepay webhook: a collision-free fallback id, and the charge is checked
against the payment before settling (2026-12-02). Pure unit tests: no network,
no database; the HMAC secret is a test value.
"""
import hashlib
import hmac
import json

import pytest

from app.services.payment_service import _charge_mismatch
from app.services.payments.safepay import SafepayProvider

SECRET = "test-webhook-secret"


@pytest.fixture
def provider(monkeypatch):
    from app.core.config import settings
    monkeypatch.setattr(settings, "safepay_webhook_secret", SECRET)
    return SafepayProvider()


def _signed(body: dict) -> tuple[dict, bytes]:
    raw = json.dumps(body).encode()
    return {"x-sfpy-signature": hmac.new(SECRET.encode(), raw, hashlib.sha256).hexdigest()}, raw


async def test_two_events_sharing_a_long_prefix_get_different_fallback_ids(provider):
    """The fallback id was the first 64 characters of the JSON, so two
    different events with the same leading keys collided and one was deduped."""
    pad = "x" * 80
    a = await provider.verify_and_parse_webhook(*_signed({"data": {"note": pad, "state": "paid", "n": 1}}))
    b = await provider.verify_and_parse_webhook(*_signed({"data": {"note": pad, "state": "paid", "n": 2}}))
    assert a["event_id"] != b["event_id"]


async def test_the_charged_amount_and_currency_are_carried_through(provider):
    ev = await provider.verify_and_parse_webhook(*_signed(
        {"data": {"tracker": "trk_1", "state": "paid", "amount": 500000, "currency": "PKR"}}))
    assert (ev["amount"], ev["currency"]) == (500000, "PKR")


@pytest.mark.parametrize("event,ok", [
    ({}, True),                                        # nothing stated: nothing to check
    ({"amount": 5000}, True),                          # rupees
    ({"amount": 500000}, True),                        # minor units, as we send
    ({"amount": "5000.00", "currency": "pkr"}, True),
    ({"amount": 50}, False),                           # a different charge
    ({"amount": 5000, "currency": "USD"}, False),
    ({"amount": "lots"}, False),
])
def test_a_paid_event_must_match_the_payment(event, ok):
    payment = {"amount": 5000.0, "currency": "PKR"}
    assert (_charge_mismatch(payment, event) is None) is ok
