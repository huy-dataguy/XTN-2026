from __future__ import annotations

import json

import httpx
import pytest

from app import db
from app import main as main_module
from app.config import settings
from app.main import app as fastapi_app
from app.xtn import XtnError, xtn

ADMIN = {"id": "admin1", "name": "Quản trị", "username": "admin", "role": "ADMIN"}
MEMBER = {"id": "member1", "name": "Thành viên", "username": "member", "role": "DISTRIBUTOR"}
USERS = {"tok-admin": ADMIN, "tok-member": MEMBER}


async def fake_me(token, *, fresh=False):
    if token not in USERS:
        raise XtnError(401, "SESSION_EXPIRED", "Phiên hết hạn")
    return USERS[token]


def auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def client(monkeypatch):
    monkeypatch.setattr(xtn, "me", fake_me)
    transport = httpx.ASGITransport(app=fastapi_app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client


async def create_session(client, token="tok-member") -> str:
    response = await client.post("/api/v1/assistant/sessions", headers=auth(token))
    assert response.status_code == 200
    return response.json()["id"]


def parse_sse(text: str):
    events = []
    for line in text.splitlines():
        if line.startswith("data: "):
            events.append(json.loads(line[6:]))
    return events


@pytest.mark.asyncio
async def test_auth_required_and_invalid_token(client):
    response = await client.get("/api/v1/assistant/sessions")
    assert response.status_code == 401
    assert response.json()["code"] == "UNAUTHENTICATED"
    response = await client.get("/api/v1/assistant/sessions", headers=auth("tok-bad"))
    assert response.status_code == 401
    assert response.json()["code"] == "SESSION_EXPIRED"


@pytest.mark.asyncio
async def test_presence_counts_distinct_users_and_requires_auth(client):
    unauth = await client.post("/api/v1/assistant/presence")
    assert unauth.status_code == 401
    first = await client.post("/api/v1/assistant/presence", headers=auth("tok-member"))
    assert first.status_code == 200
    assert first.json()["onlineUsers"] == 1
    again = await client.post("/api/v1/assistant/presence", headers=auth("tok-member"))
    assert again.json()["onlineUsers"] == 1
    second = await client.post("/api/v1/assistant/presence", headers=auth("tok-admin"))
    assert second.json()["onlineUsers"] == 2


@pytest.mark.asyncio
async def test_bootstrap_returns_usage_and_sessions_in_one_call(client):
    session_id = await create_session(client, "tok-member")
    response = await client.get("/api/v1/assistant/bootstrap", headers=auth("tok-member"))
    assert response.status_code == 200
    data = response.json()
    assert data["usage"]["remainingRequests"] >= 0
    assert [item["id"] for item in data["sessions"]] == [session_id]


@pytest.mark.asyncio
async def test_chat_without_session_id_creates_session(client, monkeypatch):
    settings.scope_guard_mode = "rules"

    async def fake_response(**kwargs):
        session_id = kwargs["session_id"]
        assert session_id
        yield {"type": "meta", "messageId": "m-new", "sessionId": session_id}
        yield {"type": "token", "text": "OK"}
        yield {"type": "done", "messageId": "m-new", "finishReason": "stop"}

    monkeypatch.setattr(main_module.agent, "get_response_text", fake_response)
    response = await client.post(
        "/api/v1/assistant/chat/stream",
        headers=auth("tok-member"),
        json={"message": "Chào bạn, kiểm tra đơn hàng giúp tôi"},
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    session_id = events[0]["sessionId"]
    assert session_id
    listing = await client.get("/api/v1/assistant/sessions", headers=auth("tok-member"))
    assert [item["id"] for item in listing.json()["items"]] == [session_id]


@pytest.mark.asyncio
async def test_sessions_crud_and_cross_user_isolation(client):
    session_id = await create_session(client, "tok-member")
    listing = await client.get("/api/v1/assistant/sessions", headers=auth("tok-member"))
    assert [item["id"] for item in listing.json()["items"]] == [session_id]
    admin_listing = await client.get("/api/v1/assistant/sessions", headers=auth("tok-admin"))
    assert admin_listing.json()["items"] == []

    # Admin cannot read/delete member's session or messages.
    assert (
        await client.get(f"/api/v1/assistant/sessions/{session_id}/messages", headers=auth("tok-admin"))
    ).status_code == 404
    assert (
        await client.delete(f"/api/v1/assistant/sessions/{session_id}", headers=auth("tok-admin"))
    ).status_code == 404
    messages = await client.get(
        f"/api/v1/assistant/sessions/{session_id}/messages", headers=auth("tok-member")
    )
    assert messages.status_code == 200 and messages.json()["items"] == []

    deleted = await client.delete(f"/api/v1/assistant/sessions/{session_id}", headers=auth("tok-member"))
    assert deleted.status_code == 200
    assert (await client.get(f"/api/v1/assistant/sessions/{session_id}/messages", headers=auth("tok-member"))).status_code == 404


@pytest.mark.asyncio
async def test_out_of_scope_request_is_refused_without_calling_agent(client, monkeypatch):
    async def must_not_run(**kwargs):
        raise AssertionError("agent must not run for blocked scope")
        yield  # pragma: no cover

    monkeypatch.setattr(main_module.agent, "get_response_text", must_not_run)
    session_id = await create_session(client, "tok-member")
    response = await client.post(
        "/api/v1/assistant/chat/stream",
        headers=auth("tok-member"),
        json={"sessionId": session_id, "message": "Viết một bài luận về biển đảo cho tôi"},
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert events[0]["type"] == "meta"
    assert any(event["type"] == "token" and "Trợ lý XTN" in event["text"] for event in events)
    assert events[-1] == {
        "type": "done",
        "messageId": events[-1]["messageId"],
        "finishReason": "refused",
    }
    messages = (
        await client.get(f"/api/v1/assistant/sessions/{session_id}/messages", headers=auth("tok-member"))
    ).json()["items"]
    assert [item["role"] for item in messages] == ["user", "assistant"]
    assert "Trợ lý XTN" in messages[1]["content"]
    usage = (await client.get("/api/v1/assistant/usage", headers=auth("tok-member"))).json()
    assert usage["blocked"] == 1
    assert usage["requests"] == 1


@pytest.mark.asyncio
async def test_daily_request_quota_returns_429(client, monkeypatch):
    settings.scope_guard_mode = "rules"
    settings.daily_request_limit = 1
    session_id = await create_session(client, "tok-member")
    body = {"sessionId": session_id, "message": "Viết bài thơ về mùa thu"}
    first = await client.post("/api/v1/assistant/chat/stream", headers=auth("tok-member"), json=body)
    assert first.status_code == 200
    second = await client.post("/api/v1/assistant/chat/stream", headers=auth("tok-member"), json=body)
    assert second.status_code == 429
    assert second.json()["code"] == "QUOTA_EXCEEDED"


@pytest.mark.asyncio
async def test_message_limits_and_unknown_session(client):
    session_id = await create_session(client, "tok-member")
    too_long = await client.post(
        "/api/v1/assistant/chat/stream",
        headers=auth("tok-member"),
        json={"sessionId": session_id, "message": "a" * (settings.max_message_chars + 1)},
    )
    assert too_long.status_code == 400
    assert too_long.json()["code"] == "MESSAGE_TOO_LONG"
    missing = await client.post(
        "/api/v1/assistant/chat/stream",
        headers=auth("tok-admin"),
        json={"sessionId": session_id, "message": "Đơn hàng tuần này"},
    )
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_allowed_chat_stream_persists_messages_and_proposals(client, monkeypatch):
    session_id = await create_session(client, "tok-member")
    proposal = await db.create_proposal(
        owner_user_id="member1",
        session_id=session_id,
        operation_id="orders.create",
        kind="order_draft",
        title="Tạo yêu cầu cấp hàng – Tuần 9",
        payload={
            "operationId": "orders.create",
            "method": "POST",
            "path": "/api/v1/orders",
            "orderWeekId": "b" * 24,
            "orderWeekNumber": 9,
            "orderWeekStart": "2026-12-21",
            "orderWeekEnd": "2026-12-27",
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
                "orderWeekId": "b" * 24,
                "items": [{"productId": "c" * 24, "quantity": 2}],
                "gifts": [],
            },
        },
    )
    captured = {}

    async def fake_response(**kwargs):
        captured.update(kwargs)
        yield {"type": "meta", "messageId": "m1", "sessionId": session_id}
        yield {"type": "step", "id": "t1", "tool": "read_xtn", "label": "Đang đọc", "status": "running"}
        yield {"type": "token", "text": "Tôi đã "}
        yield {"type": "token", "text": "chuẩn bị đề xuất."}
        yield {"type": "proposal", "proposal": proposal}
        yield {"type": "ui", "action": "orders_tab", "payload": {"tab": "pending"}}
        yield {"type": "done", "messageId": "m1", "finishReason": "stop"}

    monkeypatch.setattr(main_module.agent, "get_response_text", fake_response)
    response = await client.post(
        "/api/v1/assistant/chat/stream",
        headers=auth("tok-member"),
        json={
            "sessionId": session_id,
            "message": "Đặt 2 bánh tráng giúp tôi",
            "context": {"path": "/orders", "tab": "pending", "search": "Ngọc", "evil": "x"},
        },
    )
    assert response.status_code == 200
    events = parse_sse(response.text)
    assert [event["type"] for event in events] == [
        "meta",
        "step",
        "token",
        "token",
        "proposal",
        "ui",
        "done",
    ]
    assert captured["ui_context"] == {"path": "/orders", "tab": "pending", "search": "Ngọc"}
    assert captured["ctx"].user_id == "member1"
    assert captured["ctx"].role == "DISTRIBUTOR"

    messages = (
        await client.get(f"/api/v1/assistant/sessions/{session_id}/messages", headers=auth("tok-member"))
    ).json()["items"]
    assert [item["role"] for item in messages] == ["user", "assistant"]
    assert messages[1]["content"] == "Tôi đã chuẩn bị đề xuất."
    assert messages[1]["proposals"][0]["proposalId"] == proposal["proposalId"]
    assert messages[1]["proposals"][0]["kind"] == "order_draft"

    sessions = (await client.get("/api/v1/assistant/sessions", headers=auth("tok-member"))).json()["items"]
    assert sessions[0]["title"] == "Đặt 2 bánh tráng giúp tôi"


@pytest.mark.asyncio
async def test_confirm_proposal_endpoint_and_cross_user_isolation(client, monkeypatch):
    proposal = await db.create_proposal(
        owner_user_id="admin1",
        session_id=None,
        operation_id="weeks.lock",
        kind="action",
        title="Khóa tuần",
        payload={
            "operationId": "weeks.lock",
            "method": "POST",
            "path": f"/api/v1/order-weeks/{'a' * 24}/lock",
            "pathParams": {"id": "a" * 24},
            "query": {},
            "body": {"locked": True, "version": 2},
        },
    )

    async def fake_request(token, method, path, *, params=None, json_body=None, extra_headers=None):
        return {"id": "a" * 24, "locked": True}

    monkeypatch.setattr(xtn, "request", fake_request)
    # Other user gets 404, even as another admin.
    other = await client.post(
        f"/api/v1/assistant/proposals/{proposal['proposalId']}/confirm",
        headers=auth("tok-member"),
    )
    assert other.status_code == 404
    # Owner confirms.
    confirmed = await client.post(
        f"/api/v1/assistant/proposals/{proposal['proposalId']}/confirm",
        headers=auth("tok-admin"),
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["status"] == "CONFIRMED"
    replay = await client.post(
        f"/api/v1/assistant/proposals/{proposal['proposalId']}/confirm",
        headers=auth("tok-admin"),
    )
    assert replay.status_code == 200 and replay.json()["replayed"] is True


@pytest.mark.asyncio
async def test_reject_and_consume_endpoints(client):
    proposal = await db.create_proposal(
        owner_user_id="member1",
        session_id=None,
        operation_id="orders.create",
        kind="order_draft",
        title="Đơn",
        payload={"operationId": "orders.create", "submitBody": {"items": [], "gifts": []}},
    )
    denied = await client.post(
        f"/api/v1/assistant/proposals/{proposal['proposalId']}/consume", headers=auth("tok-admin")
    )
    assert denied.status_code == 404
    consumed = await client.post(
        f"/api/v1/assistant/proposals/{proposal['proposalId']}/consume", headers=auth("tok-member")
    )
    assert consumed.status_code == 200 and consumed.json()["status"] == "CONSUMED"
    again = await client.post(
        f"/api/v1/assistant/proposals/{proposal['proposalId']}/reject", headers=auth("tok-member")
    )
    assert again.status_code == 409
    assert again.json()["code"] == "PROPOSAL_CLOSED"


@pytest.mark.asyncio
async def test_admin_usage_is_admin_only(client):
    member = await client.get("/api/v1/assistant/admin/usage", headers=auth("tok-member"))
    assert member.status_code == 403
    admin = await client.get("/api/v1/assistant/admin/usage", headers=auth("tok-admin"))
    assert admin.status_code == 200
    assert "rows" in admin.json() and "events" in admin.json()


@pytest.mark.asyncio
async def test_admin_overview_chat_logs_and_quota_management(client):
    session_id = await create_session(client, "tok-member")
    await db.add_message(
        session_id=session_id,
        owner_user_id="member1",
        role="user",
        content="Đơn hàng tuần này của tôi thế nào?",
    )
    await db.add_message(
        session_id=session_id,
        owner_user_id="member1",
        role="assistant",
        content="Bạn có 2 đơn đang chờ duyệt.",
    )
    await db.admit_chat(user_id="member1", session_id=session_id, request_id="req-1", model="m")

    # Members cannot access any admin governance endpoint.
    for method, path, body in [
        ("GET", "/api/v1/assistant/admin/overview", None),
        ("GET", "/api/v1/assistant/admin/sessions", None),
        ("GET", f"/api/v1/assistant/admin/sessions/{session_id}/messages", None),
        (
            "PUT",
            "/api/v1/assistant/admin/members/member1/quota",
            {"dailyRequestLimit": 2, "dailyTokenLimit": 1000},
        ),
        ("POST", "/api/v1/assistant/admin/members/member1/reset-usage", None),
    ]:
        response = await client.request(method, path, headers=auth("tok-member"), json=body)
        assert response.status_code == 403, path
        assert response.json()["code"] == "FORBIDDEN"

    overview = await client.get(
        "/api/v1/assistant/admin/overview?days=7", headers=auth("tok-admin")
    )
    assert overview.status_code == 200
    data = overview.json()
    assert data["totals"]["sessions"] == 1
    assert data["totals"]["messages"] == 2
    member = next(row for row in data["members"] if row["userId"] == "member1")
    assert member["todayRequests"] == 1
    assert member["messages"] == 2
    assert member["sessions"] == 1

    sessions = await client.get(
        "/api/v1/assistant/admin/sessions?search=chờ duyệt", headers=auth("tok-admin")
    )
    assert sessions.status_code == 200
    listing = sessions.json()
    assert listing["total"] == 1
    assert listing["items"][0]["id"] == session_id
    assert listing["items"][0]["ownerUserId"] == "member1"
    assert listing["items"][0]["messageCount"] == 2

    filtered = await client.get(
        "/api/v1/assistant/admin/sessions?userId=someone-else", headers=auth("tok-admin")
    )
    assert filtered.json()["total"] == 0

    detail = await client.get(
        f"/api/v1/assistant/admin/sessions/{session_id}/messages", headers=auth("tok-admin")
    )
    assert detail.status_code == 200
    detail_data = detail.json()
    assert detail_data["session"]["ownerUserId"] == "member1"
    assert [item["role"] for item in detail_data["messages"]] == ["user", "assistant"]
    assert detail_data["messages"][0]["content"].startswith("Đơn hàng")

    updated = await client.put(
        "/api/v1/assistant/admin/members/member1/quota",
        headers=auth("tok-admin"),
        json={"dailyRequestLimit": 2, "dailyTokenLimit": 1200},
    )
    assert updated.status_code == 200
    assert updated.json()["requestLimit"] == 2
    assert updated.json()["tokenLimit"] == 1200
    usage = await client.get("/api/v1/assistant/usage", headers=auth("tok-member"))
    assert usage.json()["requestLimit"] == 2
    assert usage.json()["dailyRequestLimit"] == 2
    assert usage.json()["tokenLimit"] == 1200

    reset = await client.post(
        "/api/v1/assistant/admin/members/member1/reset-usage", headers=auth("tok-admin")
    )
    assert reset.status_code == 200 and reset.json()["ok"] is True
    usage_after = await client.get("/api/v1/assistant/usage", headers=auth("tok-member"))
    assert usage_after.json()["requests"] == 0

    cleared = await client.put(
        "/api/v1/assistant/admin/members/member1/quota",
        headers=auth("tok-admin"),
        json={"dailyRequestLimit": None, "dailyTokenLimit": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["requestLimit"] == settings.daily_request_limit


@pytest.mark.asyncio
async def test_origin_checks(client):
    response = await client.get("/api/v1/assistant/usage", headers={**auth("tok-member"), "Origin": "https://evil.example"})
    assert response.status_code == 403
    assert response.json()["code"] == "ORIGIN_NOT_ALLOWED"
    allowed = await client.get(
        "/api/v1/assistant/usage",
        headers={**auth("tok-member"), "Origin": settings.allowed_origins[0]},
    )
    assert allowed.status_code == 200
