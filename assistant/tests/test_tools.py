from __future__ import annotations

import json

import pytest

from app import db
from app.context import ToolContext, reset_context, set_context
from app.tools import (
    describe_capability,
    propose_xtn_action,
    read_xtn,
    search_capabilities,
    ui_control,
)
from app.xtn import XtnError, xtn


def make_ctx(role: str = "ADMIN", user_id: str = "u1") -> ToolContext:
    return ToolContext(
        user_id=user_id,
        name="Test User",
        username="test",
        role=role,
        token=f"token-{user_id}",
        request_id="req-1",
        session_id="sess-1",
    )


@pytest.fixture
def ctx():
    context = make_ctx()
    token = set_context(context)
    yield context
    reset_context(token)


@pytest.fixture
def member_ctx():
    context = make_ctx(role="DISTRIBUTOR", user_id="member1")
    token = set_context(context)
    yield context
    reset_context(token)


def parse(raw: str):
    return json.loads(raw)


@pytest.mark.asyncio
async def test_search_filters_by_role_and_returns_hints(ctx):
    result = parse(await search_capabilities.ainvoke({"query": "thống kê đơn", "kind": "read"}))
    ids = [item["operationId"] for item in result["items"]]
    assert "orders.statistics" in ids
    assert all(item["kind"] == "read" for item in result["items"])

    member_ctx = make_ctx(role="DISTRIBUTOR", user_id="u2")
    token = set_context(member_ctx)
    try:
        member_result = parse(await search_capabilities.ainvoke({"query": "thống kê đơn"}))
        member_ids = [item["operationId"] for item in member_result["items"]]
        assert "orders.statistics" not in member_ids
    finally:
        reset_context(token)


@pytest.mark.asyncio
async def test_describe_hides_admin_operation_from_member(ctx):
    data = parse(await describe_capability.ainvoke({"operation_id": "orders.statistics"}))
    assert data["operationId"] == "orders.statistics"
    assert "querySchema" in data
    member_ctx = make_ctx(role="DISTRIBUTOR", user_id="u2")
    token = set_context(member_ctx)
    try:
        hidden = parse(await describe_capability.ainvoke({"operation_id": "orders.statistics"}))
        assert hidden["error"]["code"] == "FORBIDDEN"
    finally:
        reset_context(token)


@pytest.mark.asyncio
async def test_read_xtn_forwards_user_jwt_and_shrinks(ctx, monkeypatch):
    calls = []

    async def fake_get(token, path, params=None):
        calls.append((token, path, params))
        return {"items": [{"id": "p1"}, {"id": "p2"}]}

    monkeypatch.setattr(xtn, "get", fake_get)
    result = parse(
        await read_xtn.ainvoke(
            {"operation_id": "products.list", "query": {"limit": 2, "offset": 0}}
        )
    )
    assert result["ok"] is True
    assert calls == [("token-u1", "/api/v1/products", {"limit": "2", "offset": "0"})]
    assert result["data"]["items"][0]["id"] == "p1"


@pytest.mark.asyncio
async def test_read_xtn_blocks_write_operation_and_bad_params(ctx, monkeypatch):
    async def should_not_call(*args, **kwargs):
        raise AssertionError("XTN must not be called")

    monkeypatch.setattr(xtn, "get", should_not_call)
    write = parse(await read_xtn.ainvoke({"operation_id": "weeks.lock"}))
    assert write["error"]["code"] == "NOT_READ_OPERATION"
    bad = parse(await read_xtn.ainvoke({"operation_id": "orders.get", "path_params": {"id": "../../x"}}))
    assert bad["error"]["code"] == "VALIDATION"
    member_ctx = make_ctx(role="DISTRIBUTOR", user_id="u2")
    token = set_context(member_ctx)
    try:
        denied = parse(await read_xtn.ainvoke({"operation_id": "users.list"}))
        assert denied["error"]["code"] == "FORBIDDEN"
    finally:
        reset_context(token)


@pytest.mark.asyncio
async def test_read_xtn_maps_xtn_errors_safely(ctx, monkeypatch):
    async def fail(token, path, params=None):
        raise XtnError(403, "FORBIDDEN", "Không có quyền")

    monkeypatch.setattr(xtn, "get", fail)
    result = parse(await read_xtn.ainvoke({"operation_id": "orders.list"}))
    assert result["error"]["code"] == "FORBIDDEN"
    assert result["error"]["message"] == "Không có quyền"


@pytest.mark.asyncio
async def test_propose_generic_action_only_creates_proposal_not_xtn_write(ctx, monkeypatch):
    async def no_write(*args, **kwargs):
        raise AssertionError("propose must never call write endpoints")

    monkeypatch.setattr(xtn, "request", no_write)
    week_id = "a" * 24
    raw = await propose_xtn_action.ainvoke(
        {
            "operation_id": "weeks.lock",
            "path_params": {"id": week_id},
            "body": {"locked": True, "version": 3, "reason": "Chốt tuần"},
        }
    )
    proposal = parse(raw)
    assert proposal["kind"] == "action"
    assert proposal["status"] == "OPEN"
    assert proposal["operationId"] == "weeks.lock"
    assert proposal["payload"]["method"] == "POST"
    assert proposal["payload"]["path"] == f"/api/v1/order-weeks/{week_id}/lock"
    stored = await db.get_owned_proposal(proposal["proposalId"], "u1")
    assert stored and stored["status"] == "OPEN"


@pytest.mark.asyncio
async def test_propose_rejects_invalid_body_and_role(ctx):
    invalid = parse(
        await propose_xtn_action.ainvoke(
            {"operation_id": "weeks.lock", "path_params": {"id": "a" * 24}, "body": {"locked": True}}
        )
    )
    assert invalid["error"]["code"] == "VALIDATION"
    read = parse(await propose_xtn_action.ainvoke({"operation_id": "orders.list"}))
    assert read["error"]["code"] == "NOT_WRITE_OPERATION"
    member_ctx = make_ctx(role="DISTRIBUTOR", user_id="u2")
    token = set_context(member_ctx)
    try:
        denied = parse(
            await propose_xtn_action.ainvoke(
                {"operation_id": "weeks.lock", "path_params": {"id": "a" * 24}, "body": {"locked": True, "version": 1}}
            )
        )
        assert denied["error"]["code"] == "FORBIDDEN"
    finally:
        reset_context(token)


def _build_week_and_products():
    from datetime import datetime, timedelta, timezone

    vn = timezone(timedelta(hours=7))
    today = datetime.now(vn).date()
    monday = today - timedelta(days=today.weekday())
    sunday = monday + timedelta(days=6)
    week = {
        "id": "b" * 24,
        "weekNumber": 9,
        "startDate": monday.isoformat(),
        "endDate": sunday.isoformat(),
        "locked": False,
        "autoLocked": False,
    }
    products = {
        "items": [
            {"id": "c" * 24, "name": "Bánh tráng muối sệt", "price": 45000, "onHand": 10, "reserved": 2, "active": True},
            {"id": "d" * 24, "name": "Áo XTN", "price": 90000, "onHand": 1, "reserved": 0, "active": True},
            {"id": "e" * 24, "name": "SP ngừng", "price": 1000, "onHand": 5, "reserved": 0, "active": False},
        ]
    }
    return week, products


@pytest.mark.asyncio
async def test_propose_order_draft_builds_preview_and_submit_body(member_ctx, monkeypatch):
    week, products = _build_week_and_products()

    async def fake_get(token, path, params=None):
        if path == "/api/v1/order-weeks":
            return {"items": [week]}
        if path == "/api/v1/products":
            return products
        raise AssertionError(path)

    monkeypatch.setattr(xtn, "get", fake_get)
    result = parse(
        await propose_xtn_action.ainvoke(
            {
                "operation_id": "orders.create",
                "body": {
                    "items": [{"productId": "c" * 24, "quantity": 2}, {"productId": "d" * 24, "quantity": 2}],
                },
            }
        )
    )
    assert result["kind"] == "order_draft"
    assert result["payload"]["orderWeekId"] == "b" * 24
    assert result["payload"]["totalAmount"] == 2 * 45000 + 2 * 90000
    assert result["payload"]["submitBody"] == {
        "orderWeekId": "b" * 24,
        "items": [
            {"productId": "c" * 24, "quantity": 2},
            {"productId": "d" * 24, "quantity": 2},
        ],
        "gifts": [],
    }
    # Stock warning: product d has only 1 available but 2 requested
    assert any("Áo XTN" in warning for warning in result["payload"]["warnings"])
    stored = await db.get_owned_proposal(result["proposalId"], "member1")
    assert stored and stored["kind"] == "order_draft"


@pytest.mark.asyncio
async def test_propose_order_draft_rejects_inactive_product_and_bad_week(member_ctx, monkeypatch):
    week, products = _build_week_and_products()

    async def fake_get(token, path, params=None):
        if path == "/api/v1/order-weeks":
            return {"items": [week]}
        if path == "/api/v1/products":
            return products
        raise AssertionError(path)

    monkeypatch.setattr(xtn, "get", fake_get)
    inactive = parse(
        await propose_xtn_action.ainvoke(
            {"operation_id": "orders.create", "body": {"items": [{"productId": "e" * 24, "quantity": 1}]}}
        )
    )
    assert inactive["error"]["code"] == "PRODUCT_INACTIVE"
    week["locked"] = True
    no_open = parse(
        await propose_xtn_action.ainvoke(
            {"operation_id": "orders.create", "body": {"items": [{"productId": "c" * 24, "quantity": 1}]}}
        )
    )
    assert no_open["error"]["code"] == "NO_OPEN_WEEK"
    locked = parse(
        await propose_xtn_action.ainvoke(
            {
                "operation_id": "orders.create",
                "body": {
                    "orderWeekId": "b" * 24,
                    "items": [{"productId": "c" * 24, "quantity": 1}],
                },
            }
        )
    )
    assert locked["error"]["code"] == "ORDER_WEEK_LOCKED"


@pytest.mark.asyncio
async def test_propose_order_draft_gifts_feature_flag_and_catalog(member_ctx, monkeypatch):
    week, products = _build_week_and_products()
    state = {"gifts": False}

    async def fake_get(token, path, params=None):
        if path == "/api/v1/order-weeks":
            return {"items": [week]}
        if path == "/api/v1/products":
            return products
        if path == "/api/v1/public/config":
            return {"features": {"gifts": state["gifts"]}}
        if path == "/api/v1/gift-items":
            return {"items": [{"id": "f" * 24, "name": "Móc khóa XTN", "active": True}]}
        raise AssertionError(path)

    monkeypatch.setattr(xtn, "get", fake_get)
    body = {
        "items": [{"productId": "c" * 24, "quantity": 1}],
        "gifts": [{"giftItemId": "f" * 24, "quantity": 2}],
    }
    disabled = parse(await propose_xtn_action.ainvoke({"operation_id": "orders.create", "body": body}))
    assert disabled["error"]["code"] == "FEATURE_DISABLED"
    state["gifts"] = True
    enabled = parse(await propose_xtn_action.ainvoke({"operation_id": "orders.create", "body": body}))
    assert enabled["payload"]["gifts"] == [
        {"giftItemId": "f" * 24, "giftName": "Móc khóa XTN", "quantity": 2}
    ]
    assert enabled["payload"]["submitBody"]["gifts"] == [
        {"giftItemId": "f" * 24, "giftName": "Móc khóa XTN", "quantity": 2}
    ]


@pytest.mark.asyncio
async def test_propose_gift_only_order_draft_allows_empty_items(member_ctx, monkeypatch):
    week, products = _build_week_and_products()

    async def fake_get(token, path, params=None):
        if path == "/api/v1/order-weeks":
            return {"items": [week]}
        if path == "/api/v1/products":
            return products
        if path == "/api/v1/public/config":
            return {"features": {"gifts": True}}
        if path == "/api/v1/gift-items":
            return {"items": [{"id": "f" * 24, "name": "Thạch dừa", "active": True}]}
        raise AssertionError(path)

    monkeypatch.setattr(xtn, "get", fake_get)
    result = parse(
        await propose_xtn_action.ainvoke(
            {
                "operation_id": "orders.create",
                "body": {
                    "items": [],
                    "gifts": [{"giftItemId": "f" * 24, "quantity": 10}],
                },
            }
        )
    )
    assert result["kind"] == "order_draft"
    assert result["payload"]["items"] == []
    assert result["payload"]["totalAmount"] == 0
    assert result["payload"]["gifts"] == [
        {"giftItemId": "f" * 24, "giftName": "Thạch dừa", "quantity": 10}
    ]
    assert result["payload"]["submitBody"] == {
        "orderWeekId": "b" * 24,
        "items": [],
        "gifts": [{"giftItemId": "f" * 24, "giftName": "Thạch dừa", "quantity": 10}],
    }


@pytest.mark.asyncio
async def test_ui_control_role_and_ownership_checks(ctx):
    denied = parse(await ui_control.ainvoke({"action": "navigate", "payload": {"path": "/settings"}}))
    assert denied["ok"] is True  # admin ctx allowed
    member_ctx = make_ctx(role="DISTRIBUTOR", user_id="u2")
    token = set_context(member_ctx)
    try:
        forbidden = parse(await ui_control.ainvoke({"action": "navigate", "payload": {"path": "/settings"}}))
        assert forbidden["error"]["code"] == "FORBIDDEN"
        bad_tab = parse(await ui_control.ainvoke({"action": "orders_tab", "payload": {"tab": "pending"}}))
        assert bad_tab["error"]["code"] == "FORBIDDEN"
        missing = parse(
            await ui_control.ainvoke(
                {"action": "open_order_form", "payload": {"proposalId": "does-not-exist"}}
            )
        )
        assert missing["error"]["code"] == "NOT_FOUND"
    finally:
        reset_context(token)
    assert parse(await ui_control.ainvoke({"action": "navigate", "payload": {"path": "/orders"}}))["payload"] == {
        "path": "/orders"
    }


@pytest.mark.asyncio
async def test_ui_control_inventory_tabs_and_search(ctx, monkeypatch):
    config = {"features": {"gifts": True}}

    async def fake_get(token, path, params=None):
        if path == "/api/v1/public/config":
            return config
        raise AssertionError(path)

    monkeypatch.setattr(xtn, "get", fake_get)
    allowed = parse(
        await ui_control.ainvoke({"action": "inventory_tab", "payload": {"tab": "gifts"}})
    )
    assert allowed["ok"] is True
    assert allowed["action"] == "inventory_tab"
    assert allowed["payload"] == {"tab": "gifts"}

    config["features"]["gifts"] = False
    disabled = parse(
        await ui_control.ainvoke({"action": "inventory_tab", "payload": {"tab": "gifts"}})
    )
    assert disabled["error"]["code"] == "FEATURE_DISABLED"
    assert parse(
        await ui_control.ainvoke({"action": "inventory_tab", "payload": {"tab": "gifts"}})
    )["error"]["code"] == "FEATURE_DISABLED"
    invalid = parse(
        await ui_control.ainvoke({"action": "inventory_tab", "payload": {"tab": "nope"}})
    )
    assert invalid["error"]["code"] == "VALIDATION"
    searched = parse(
        await ui_control.ainvoke({"action": "inventory_search", "payload": {"query": "quà"}})
    )
    assert searched["ok"] is True and searched["payload"]["query"] == "quà"

    member_ctx = make_ctx(role="DISTRIBUTOR", user_id="u2")
    token = set_context(member_ctx)
    try:
        for action, payload in [
            ("inventory_tab", {"tab": "products"}),
            ("inventory_search", {"query": "x"}),
        ]:
            denied = parse(await ui_control.ainvoke({"action": action, "payload": payload}))
            assert denied["error"]["code"] == "FORBIDDEN"
    finally:
        reset_context(token)
