"""Annual plans are charged for twelve months (2026-11-30).

`TIERS[...]["price"]` is a per-month figure for both cycles -- the plans page
shows annual as "Rs 1,499 /mo". `subscribe()` used to charge that bare figure
once and `activate()` then granted 365 days: a year for one month's price.
These pin the charge without a database: the subscriptions collection and the
payment service are stand-ins.
"""
import pytest

from app.services import subscription_service as subs


class _NoSubscription:
    async def find_one(self, *_a, **_k):
        return None


@pytest.fixture
def recorded(monkeypatch):
    seen = {}

    async def fake_create(lawyer_id, tier, cycle, amount):
        seen.update(lawyer_id=lawyer_id, tier=tier, cycle=cycle, amount=amount)
        return {"id": "pay-1"}

    async def fake_checkout(payment_id, lawyer_id):
        return {"checkout_url": "https://example.test/pay"}

    from app.services import payment_service
    monkeypatch.setattr(subs, "get_subscriptions_col", lambda: _NoSubscription())
    monkeypatch.setattr(payment_service, "create_subscription_payment", fake_create)
    monkeypatch.setattr(payment_service, "create_checkout", fake_checkout)
    return seen


@pytest.mark.parametrize("tier", ["professional", "firm"])
async def test_annual_is_charged_twelve_months(recorded, tier):
    out = await subs.subscribe("l1", tier, "annual")
    expected = subs.TIERS[tier]["price"]["annual"] * 12
    assert recorded["amount"] == expected
    assert out["amount"] == expected


@pytest.mark.parametrize("tier", ["professional", "firm"])
async def test_monthly_is_charged_one_month(recorded, tier):
    out = await subs.subscribe("l1", tier, "monthly")
    assert recorded["amount"] == subs.TIERS[tier]["price"]["monthly"]
    assert out["amount"] == subs.TIERS[tier]["price"]["monthly"]


@pytest.mark.parametrize("tier", ["professional", "firm"])
@pytest.mark.parametrize("cycle,days", [("monthly", 30), ("annual", 365)])
def test_the_charge_buys_exactly_its_period(tier, cycle, days):
    """The plan-conversion maths values a period at `_daily_price`; what is
    charged for one period must buy that same period, or a conversion hands
    out days nobody paid for."""
    assert subs.period_charge(tier, cycle) == pytest.approx(subs._daily_price(tier, cycle) * days)
