from __future__ import annotations

import pytest

from app import db
from app.config import settings


@pytest.mark.asyncio
async def test_rate_limit_per_minute():
    settings.rate_limit_per_minute = 2
    settings.daily_request_limit = 100
    for index in range(2):
        await db.admit_chat(user_id="u1", session_id="s1", request_id=f"r{index}", model="m")
    with pytest.raises(db.QuotaError) as exc:
        await db.admit_chat(user_id="u1", session_id="s1", request_id="r2", model="m")
    assert exc.value.code == "RATE_LIMITED"
    # Another user is not affected.
    await db.admit_chat(user_id="u2", session_id="s2", request_id="r3", model="m")


@pytest.mark.asyncio
async def test_daily_request_limit():
    settings.rate_limit_per_minute = 100
    settings.daily_request_limit = 1
    await db.admit_chat(user_id="u1", session_id="s1", request_id="r1", model="m")
    with pytest.raises(db.QuotaError) as exc:
        await db.admit_chat(user_id="u1", session_id="s1", request_id="r2", model="m")
    assert exc.value.code == "QUOTA_EXCEEDED"


@pytest.mark.asyncio
async def test_token_reserve_reconcile_and_limit():
    settings.daily_token_limit = 1000
    await db.reserve_tokens("u1", 100, 200)
    usage = await db.get_usage("u1")
    assert usage["tokens"] == 300
    await db.reconcile_tokens(
        "u1", input_estimate=100, output_estimate=200, actual_input=80, actual_output=50
    )
    usage = await db.get_usage("u1")
    assert usage["tokens"] == 130
    with pytest.raises(db.QuotaError) as exc:
        await db.reserve_tokens("u1", 400, 600)
    assert exc.value.code == "QUOTA_EXCEEDED"
    # Concurrent reservations cannot overspend the budget (advisory lock + row update).
    await db.reserve_tokens("u1", 100, 300)
    with pytest.raises(db.QuotaError):
        await db.reserve_tokens("u1", 200, 500)


@pytest.mark.asyncio
async def test_blocked_requests_are_counted_in_governance_usage():
    await db.admit_chat(user_id="u1", session_id="s1", request_id="r1", model="m")
    await db.finish_usage_event("r1", status="refused", guard_result="rules_block", blocked=True)
    usage = await db.get_usage("u1")
    assert usage["blocked"] == 1
    assert usage["requests"] == 1
    data = await db.admin_usage(7)
    assert any(row["blocked"] == 1 for row in data["rows"])
    assert any(event["guardResult"] == "rules_block" for event in data["events"])


@pytest.mark.asyncio
async def test_usage_isolated_between_users():
    settings.rate_limit_per_minute = 100
    settings.daily_request_limit = 100
    await db.admit_chat(user_id="u1", session_id="s1", request_id="r1", model="m")
    assert (await db.get_usage("u1"))["requests"] == 1
    assert (await db.get_usage("u2"))["requests"] == 0


@pytest.mark.asyncio
async def test_admin_quota_override_and_reset_usage():
    settings.rate_limit_per_minute = 100
    settings.daily_request_limit = 5
    settings.daily_token_limit = 5000
    await db.admin_set_quota(
        actor_user_id="admin1",
        target_user_id="u1",
        daily_request_limit=2,
        daily_token_limit=500,
    )
    usage = await db.get_usage("u1")
    assert usage["requestLimit"] == 2
    assert usage["tokenLimit"] == 500
    # Other members keep the global defaults.
    assert (await db.get_usage("u2"))["requestLimit"] == 5
    await db.admit_chat(user_id="u1", session_id="s1", request_id="r1", model="m")
    await db.admit_chat(user_id="u1", session_id="s1", request_id="r2", model="m")
    with pytest.raises(db.QuotaError) as exc:
        await db.admit_chat(user_id="u1", session_id="s1", request_id="r3", model="m")
    assert exc.value.code == "QUOTA_EXCEEDED"
    # Token override is enforced in reservation too.
    with pytest.raises(db.QuotaError):
        await db.reserve_tokens("u1", 300, 300)
    # Resetting today's counters unblocks the member without touching history.
    await db.admin_reset_usage("u1")
    assert (await db.get_usage("u1"))["requests"] == 0
    await db.admit_chat(user_id="u1", session_id="s1", request_id="r4", model="m")
    # Clearing overrides restores defaults.
    await db.admin_set_quota(
        actor_user_id="admin1",
        target_user_id="u1",
        daily_request_limit=None,
        daily_token_limit=None,
    )
    usage = await db.get_usage("u1")
    assert usage["requestLimit"] == 5
    assert usage["tokenLimit"] == 5000
