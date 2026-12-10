"""GET /billing/subscription right after a lawyer's FIRST plan (2026-12-10).

activate() upserts the subscription, so Mongo gives it an ObjectId; the
response model's `id` is a string, and the route answered 500. Found running
the demo: the plan was paid and active, but the page could not show it.
"""
import secrets

import pytest
from bson import ObjectId

pytestmark = pytest.mark.integration


async def test_a_first_subscription_reads_back_with_a_string_id(app_indexes):
    from app.db.collections import get_subscriptions_col
    from app.api.v1.routes.billing import SubscriptionResponse
    from app.services import subscription_service

    lawyer = f"SUBID-L-{secrets.token_hex(4)}"
    await get_subscriptions_col().insert_one(
        {"_id": ObjectId(), "lawyer_id": lawyer, "tier": "professional", "cycle": "monthly",
         "status": "active", "current_period_end": None})
    try:
        out = await subscription_service.get_my_subscription(lawyer)
        assert isinstance(out["id"], str)
        SubscriptionResponse.model_validate(out)   # what the route returns
    finally:
        await get_subscriptions_col().delete_many({"lawyer_id": lawyer})
