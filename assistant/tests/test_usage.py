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
