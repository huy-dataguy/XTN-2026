from __future__ import annotations

from types import SimpleNamespace

import pytest

from app import actions, db
from app.actions import ActionError
from app.catalog import catalog
from app.xtn import XtnError, xtn

WEEK_ID = "a" * 24


async def make_proposal(user_id: str = "u1", role: str = "ADMIN") -> dict:
    op = catalog.get("weeks.lock", role)
    payload = {
        "operationId": "weeks.lock",
        "method": op.method,
        "path": f"/api/v1/order-weeks/{WEEK_ID}/lock",
        "pathParams": {"id": WEEK_ID},
        "query": {},
        "body": {"locked": True, "version": 3, "reason": "Chốt tuần"},
        "title": op.title,
        "summary": op.get("summary", ""),
        "access": "admin",
        "destructive": False,
        "confirmation": op.get("confirmation", ""),
    }
    return await db.create_proposal(
        owner_user_id=user_id,
        session_id=None,
        operation_id="weeks.lock",
        kind="action",
        title=op.title,
        payload=payload,
    )


@pytest.mark.asyncio
async def test_confirm_executes_xtn_write_once_with_idempotency_and_rechecks_role(monkeypatch):
    proposal = await make_proposal()
    user = SimpleNamespace(id="u1", token="tok-1")
    calls = []

    async def fake_me(token, *, fresh=False):
        assert fresh is True
        return {"id": "u1", "role": "ADMIN"}

    async def fake_request(token, method, path, *, params=None, json_body=None, extra_headers=None):
        calls.append((token, method, path, params, json_body, extra_headers))
        return {"id": WEEK_ID, "locked": True, "version": 4}

    monkeypatch.setattr(xtn, "me", fake_me)
    monkeypatch.setattr(xtn, "request", fake_request)
    result = await actions.confirm_proposal(user, proposal["proposalId"])
    assert result["status"] == "CONFIRMED"
    assert result["result"]["version"] == 4
    assert len(calls) == 1
    token, method, path, params, body, headers = calls[0]
    assert (token, method, path) == ("tok-1", "POST", f"/api/v1/order-weeks/{WEEK_ID}/lock")
    assert body == {"locked": True, "version": 3, "reason": "Chốt tuần"}
    assert headers == {"Idempotency-Key": f"assistant-{proposal['proposalId']}"}

    # Repeated confirm is idempotent: returns stored result, no second XTN call.
    replay = await actions.confirm_proposal(user, proposal["proposalId"])
    assert replay["replayed"] is True
    assert len(calls) == 1
    stored = await db.get_owned_proposal(proposal["proposalId"], "u1")
    assert stored["status"] == "CONFIRMED"
    assert stored["result"]["version"] == 4


@pytest.mark.asyncio
async def test_confirm_denies_proposal_when_fresh_role_lost(monkeypatch):
    proposal = await make_proposal()

    async def fake_me(token, *, fresh=False):
        return {"id": "u1", "role": "DISTRIBUTOR"}

    async def no_call(*args, **kwargs):
        raise AssertionError("must not call XTN write when role check fails")

    monkeypatch.setattr(xtn, "me", fake_me)
    monkeypatch.setattr(xtn, "request", no_call)
    with pytest.raises(ActionError) as exc:
        await actions.confirm_proposal(SimpleNamespace(id="u1", token="tok"), proposal["proposalId"])
    assert exc.value.code == "FORBIDDEN"
    stored = await db.get_owned_proposal(proposal["proposalId"], "u1")
    assert stored["status"] == "FAILED"
    assert stored["error"]["code"] == "FORBIDDEN"


@pytest.mark.asyncio
async def test_confirm_is_owner_scoped_and_expired_proposal_rejected(monkeypatch):
    proposal = await make_proposal()
    with pytest.raises(ActionError) as exc:
        await actions.confirm_proposal(SimpleNamespace(id="intruder", token="tok"), proposal["proposalId"])
    assert exc.value.status_code == 404

    pool = await db.get_pool()
    async with pool.connection() as conn:
        await conn.execute(
            "UPDATE assistant_proposal SET expires_at = now() - interval '1 minute' WHERE id = %s",
            (proposal["proposalId"],),
        )
    monkeypatch.setattr(xtn, "me", lambda *a, **k: None)

    async def fake_me(token, *, fresh=False):
        return {"id": "u1", "role": "ADMIN"}

    monkeypatch.setattr(xtn, "me", fake_me)
    with pytest.raises(ActionError) as exc:
        await actions.confirm_proposal(SimpleNamespace(id="u1", token="tok"), proposal["proposalId"])
    assert exc.value.code == "PROPOSAL_EXPIRED"


@pytest.mark.asyncio
async def test_confirm_records_xtn_state_conflict_as_failed(monkeypatch):
    proposal = await make_proposal()

    async def fake_me(token, *, fresh=False):
        return {"id": "u1", "role": "ADMIN"}

    async def conflict(*args, **kwargs):
        raise XtnError(409, "STATE_CONFLICT", "Tuần đã thay đổi")

    monkeypatch.setattr(xtn, "me", fake_me)
    monkeypatch.setattr(xtn, "request", conflict)
    with pytest.raises(ActionError) as exc:
        await actions.confirm_proposal(SimpleNamespace(id="u1", token="tok"), proposal["proposalId"])
    assert exc.value.status_code == 409
    assert exc.value.code == "STATE_CONFLICT"
    stored = await db.get_owned_proposal(proposal["proposalId"], "u1")
    assert stored["status"] == "FAILED"
    assert stored["error"]["message"] == "Tuần đã thay đổi"


@pytest.mark.asyncio
async def test_confirm_order_draft_submits_order_body(monkeypatch):
    payload = {
        "operationId": "orders.create",
        "method": "POST",
        "path": "/api/v1/orders",
        "orderWeekId": WEEK_ID,
        "items": [
            {
                "productId": "c" * 24,
                "productName": "Bánh tráng",
                "quantity": 2,
                "unitPrice": 45000,
                "lineTotal": 90000,
            }
        ],
        "gifts": [],
        "totalAmount": 90000,
        "warnings": [],
        "submitBody": {
            "orderWeekId": WEEK_ID,
            "items": [{"productId": "c" * 24, "quantity": 2}],
            "gifts": [],
        },
    }
    proposal = await db.create_proposal(
        owner_user_id="member1",
        session_id=None,
        operation_id="orders.create",
        kind="order_draft",
        title="Tạo yêu cầu cấp hàng – Tuần 9",
        payload=payload,
    )
    calls = []

    async def fake_me(token, *, fresh=False):
        return {"id": "member1", "role": "DISTRIBUTOR"}

    async def fake_request(token, method, path, *, params=None, json_body=None, extra_headers=None):
        calls.append((method, path, json_body))
        return {"id": "o" * 24, "status": "PENDING"}

    monkeypatch.setattr(xtn, "me", fake_me)
    monkeypatch.setattr(xtn, "request", fake_request)
    result = await actions.confirm_proposal(SimpleNamespace(id="member1", token="tok"), proposal["proposalId"])
    assert result["status"] == "CONFIRMED"
    assert calls == [("POST", "/api/v1/orders", payload["submitBody"])]


@pytest.mark.asyncio
async def test_reject_and_consume_are_owner_scoped_and_one_way(monkeypatch):
    proposal = await make_proposal()
    rejected = await actions.reject_proposal(SimpleNamespace(id="u1", token="tok"), proposal["proposalId"])
    assert rejected["status"] == "REJECTED"
    again = await actions.reject_proposal(SimpleNamespace(id="u1", token="tok"), proposal["proposalId"])
    assert again["status"] == "REJECTED"
    with pytest.raises(ActionError) as exc:
        await actions.confirm_proposal(SimpleNamespace(id="u1", token="tok"), proposal["proposalId"])
    assert exc.value.code == "PROPOSAL_CLOSED"

    other = await make_proposal()
    consumed = await actions.consume_proposal(SimpleNamespace(id="u1", token="tok"), other["proposalId"])
    assert consumed["status"] == "CONSUMED"
    again = await actions.consume_proposal(SimpleNamespace(id="u1", token="tok"), other["proposalId"])
    assert again["status"] == "CONSUMED"
    with pytest.raises(ActionError):
        await actions.reject_proposal(SimpleNamespace(id="intruder", token="tok"), other["proposalId"])
