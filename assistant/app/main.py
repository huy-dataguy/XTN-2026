"""FastAPI app for the XTN governed assistant.

HTTP surface (all under /api/v1/assistant, user's XTN JWT required):
  sessions CRUD, message history, SSE chat stream, usage/quota, proposals
  confirm/reject/consume, admin usage governance.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from app import actions, db
from app.actions import ActionError
from app.config import settings
from app.context import ToolContext, UsageCollector
from app.graph import agent
from app.scope import REFUSAL_MESSAGE, scope_guard
from app.xtn import XtnError, xtn

logger = logging.getLogger("xtn.assistant.api")

MAX_BODY_BYTES = 100_000


class ApiError(Exception):
    def __init__(self, status_code: int, code: str, message: str, **extra: Any):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.extra = extra


@dataclass(frozen=True)
class AuthUser:
    id: str
    name: str
    username: str
    role: str
    token: str
    request_id: str


def _bearer(request: Request) -> str:
    header = request.headers.get("authorization") or ""
    if not header.lower().startswith("bearer "):
        raise ApiError(401, "UNAUTHENTICATED", "Cần đăng nhập XTN")
    token = header[7:].strip()
    if not token:
        raise ApiError(401, "UNAUTHENTICATED", "Thiếu token XTN")
    return token


async def current_user(request: Request) -> AuthUser:
    token = _bearer(request)
    try:
        user = await xtn.me(token)
    except XtnError as exc:
        status = 401 if exc.status in (401, 403) else 503
        code = "SESSION_EXPIRED" if status == 401 else exc.code
        raise ApiError(status, code, exc.message) from exc
    return AuthUser(
        id=str(user["id"]),
        name=str(user.get("name") or user.get("username") or ""),
        username=str(user.get("username") or ""),
        role=str(user.get("role") or "DISTRIBUTOR"),
        token=token,
        request_id=getattr(request.state, "request_id", str(uuid.uuid4())),
    )


def _ctx(user: AuthUser, session_id: str) -> ToolContext:
    return ToolContext(
        user_id=user.id,
        name=user.name,
        username=user.username,
        role=user.role,
        token=user.token,
        request_id=user.request_id,
        session_id=session_id,
        collector=UsageCollector(),
    )


@asynccontextmanager
async def lifespan(app: FastAPI):
    await db.init_schema()
    await agent.create_graph()
    yield
    await agent.close()
    await xtn.close()
    await db.close_pool()


app = FastAPI(title="XTN Assistant", version="1.0.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.allowed_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.middleware("http")
async def request_guard(request: Request, call_next):
    request.state.request_id = str(uuid.uuid4())
    content_length = request.headers.get("content-length")
    if content_length and content_length.isdigit() and int(content_length) > MAX_BODY_BYTES:
        return JSONResponse(status_code=413, content={"code": "PAYLOAD_TOO_LARGE", "message": "Yêu cầu quá lớn"})
    origin = request.headers.get("origin")
    if origin is not None and origin not in settings.allowed_origins:
        return JSONResponse(status_code=403, content={"code": "ORIGIN_NOT_ALLOWED", "message": "Nguồn yêu cầu không được phép"})
    if settings.require_origin and request.method not in ("GET", "OPTIONS") and not origin:
        return JSONResponse(status_code=403, content={"code": "ORIGIN_REQUIRED", "message": "Thiếu Origin"})
    response = await call_next(request)
    response.headers["X-Request-Id"] = request.state.request_id
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(ApiError)
async def api_error_handler(request: Request, exc: ApiError):
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": exc.code, "message": exc.message, **exc.extra},
    )


@app.exception_handler(ActionError)
async def action_error_handler(request: Request, exc: ActionError):
    return JSONResponse(
        status_code=exc.status_code,
        content={"code": exc.code, "message": exc.message, **exc.extra},
    )


@app.exception_handler(Exception)
async def unhandled_error_handler(request: Request, exc: Exception):
    logger.error("unhandled_error:%s", exc.__class__.__name__)
    return JSONResponse(
        status_code=500,
        content={"code": "INTERNAL_ERROR", "message": "Không thể xử lý yêu cầu"},
    )


# ---------------- health ----------------


@app.get("/health")
async def health():
    return {"status": "ok", "service": "xtn-assistant", "version": "1.0.0"}


@app.get("/health/live")
async def health_live():
    return {"status": "ok"}


@app.get("/health/ready")
async def health_ready():
    try:
        pool = await db.get_pool()
        async with pool.connection() as conn:
            await conn.execute("SELECT 1")
    except Exception:
        return JSONResponse(status_code=503, content={"status": "unavailable"})
    return {"status": "ready"}


# ---------------- sessions ----------------


@app.post("/api/v1/assistant/sessions")
async def create_session(user: AuthUser = Depends(current_user)):
    return await db.create_session(user.id)


@app.get("/api/v1/assistant/sessions")
async def list_sessions(user: AuthUser = Depends(current_user)):
    return {"items": await db.list_sessions(user.id)}


@app.delete("/api/v1/assistant/sessions/{session_id}")
async def delete_session(session_id: str, user: AuthUser = Depends(current_user)):
    ok = await db.delete_session(session_id, user.id)
    if not ok:
        raise ApiError(404, "NOT_FOUND", "Không tìm thấy phiên chat")
    return {"ok": True}


@app.get("/api/v1/assistant/sessions/{session_id}/messages")
async def get_messages(session_id: str, user: AuthUser = Depends(current_user)):
    session = await db.get_owned_session(session_id, user.id)
    if not session:
        raise ApiError(404, "NOT_FOUND", "Không tìm thấy phiên chat")
    return {"items": await db.list_messages(session_id, user.id)}


# ---------------- usage / config ----------------


def _usage_payload(data: dict[str, Any]) -> dict[str, Any]:
    data.update(
        {
            # Effective limits include any per-member override set by admin.
            "dailyRequestLimit": data.get("requestLimit", settings.daily_request_limit),
            "dailyTokenLimit": data.get("tokenLimit", settings.daily_token_limit),
            "rateLimitPerMinute": settings.rate_limit_per_minute,
            "maxMessageChars": settings.max_message_chars,
            "proposalTtlMinutes": settings.proposal_ttl_minutes,
        }
    )
    return data


@app.get("/api/v1/assistant/usage")
async def usage(user: AuthUser = Depends(current_user)):
    return _usage_payload(await db.get_usage(user.id))


@app.get("/api/v1/assistant/bootstrap")
async def bootstrap(user: AuthUser = Depends(current_user)):
    """One round-trip for the assistant panel: usage limits + owned sessions."""
    usage_data, sessions = await asyncio.gather(
        db.get_usage(user.id),
        db.list_sessions(user.id),
    )
    return {"usage": _usage_payload(usage_data), "sessions": sessions}


@app.post("/api/v1/assistant/presence")
async def presence(user: AuthUser = Depends(current_user)):
    """Panel heartbeat: how many distinct users are using the assistant now."""
    return await db.touch_presence(user.id)


# ---------------- chat SSE ----------------


class ChatRequest(BaseModel):
    # Empty/omitted sessionId lets the first message create a session in the same
    # request, saving one Tailscale/API round-trip on new chats.
    sessionId: str = Field(default="", max_length=100)
    message: str = Field(min_length=1, max_length=20000)
    context: dict[str, Any] | None = None


def _sse(event: dict[str, Any]) -> str:
    return f"data: {json.dumps(event, ensure_ascii=False, default=str)}\n\n"


def _clean_ui_context(context: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(context, dict):
        return {}
    result: dict[str, Any] = {}
    for key in ("path", "page", "tab", "search", "visibleCount"):
        value = context.get(key)
        if isinstance(value, (str, int, float, bool)) and value is not None:
            result[key] = str(value)[:80] if not isinstance(value, (int, float, bool)) else value
    return result


@app.post("/api/v1/assistant/chat/stream")
async def chat_stream(body: ChatRequest, user: AuthUser = Depends(current_user)):
    message = body.message.strip()
    if not message:
        raise ApiError(400, "VALIDATION", "Tin nhắn không được để trống")
    if len(message) > settings.max_message_chars:
        raise ApiError(
            400,
            "MESSAGE_TOO_LONG",
            f"Tin nhắn tối đa {settings.max_message_chars} ký tự",
        )
    session_id = body.sessionId.strip()
    if session_id:
        session = await db.get_owned_session(session_id, user.id)
        if not session:
            raise ApiError(404, "NOT_FOUND", "Không tìm thấy phiên chat")
    else:
        created = await db.create_session(user.id, title=message[:60])
        session_id = str(created["id"])
    ctx = _ctx(user, session_id)
    started = time.monotonic()
    try:
        event_id = await db.admit_chat(
            user_id=user.id,
            session_id=session_id,
            request_id=user.request_id,
            model=settings.openai_model,
        )
    except db.QuotaError as exc:
        raise ApiError(429, exc.code, exc.message, retryAfterSeconds=exc.retry_after) from exc

    existing = await db.list_messages(session_id, user.id)
    has_history = len(existing) > 0
    await db.touch_session(session_id, title=message[:60])
    await db.add_message(
        session_id=session_id,
        owner_user_id=user.id,
        role="user",
        content=message,
    )

    try:
        decision = await scope_guard.check(message, ctx, has_history=has_history)
    except db.QuotaError as exc:
        await db.finish_usage_event(
            event_id,
            status="failed_quota",
            input_tokens=ctx.collector.input_tokens,
            output_tokens=ctx.collector.output_tokens,
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        raise ApiError(429, exc.code, exc.message) from exc

    if not decision.allowed:
        await db.add_message(
            session_id=session_id,
            owner_user_id=user.id,
            role="assistant",
            content=REFUSAL_MESSAGE,
            meta={"refused": True, "layer": decision.layer},
        )
        await db.finish_usage_event(
            event_id,
            status="refused",
            guard_result=decision.layer,
            input_tokens=ctx.collector.input_tokens,
            output_tokens=ctx.collector.output_tokens,
            duration_ms=int((time.monotonic() - started) * 1000),
            blocked=True,
        )

        async def refusal_stream():
            message_id = str(uuid.uuid4())
            yield _sse({"type": "meta", "messageId": message_id, "sessionId": session_id})
            yield _sse({"type": "token", "text": REFUSAL_MESSAGE})
            yield _sse({"type": "done", "messageId": message_id, "finishReason": "refused"})

        return StreamingResponse(
            refusal_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache, no-transform",
                "X-Accel-Buffering": "no",
            },
        )

    ui_context = _clean_ui_context(body.context)

    async def event_generator():
        parts: list[str] = []
        proposal_ids: list[str] = []
        status = "ok"
        guard_result = decision.layer
        events: asyncio.Queue[dict[str, Any] | None] = asyncio.Queue()

        async def produce():
            try:
                async for event in agent.get_response_text(
                    session_id=session_id,
                    message=message,
                    ctx=ctx,
                    ui_context=ui_context,
                ):
                    await events.put(event)
            except Exception as exc:  # noqa: BLE001
                logger.error("stream_error:%s", exc.__class__.__name__)
                await events.put(
                    {
                        "type": "error",
                        "code": "STREAM_ERROR",
                        "message": "Kết nối bị gián đoạn, vui lòng thử lại.",
                        "retryable": True,
                    }
                )
            finally:
                await events.put(None)

        producer = asyncio.create_task(produce())
        try:
            while True:
                try:
                    event = await asyncio.wait_for(events.get(), timeout=5.0)
                except asyncio.TimeoutError:
                    # SSE comment keeps long model/tool waits alive through
                    # proxies; the client parser ignores frames without data.
                    yield ": keepalive\n\n"
                    continue
                if event is None:
                    break
                kind = event.get("type")
                if kind == "token":
                    parts.append(str(event.get("text") or ""))
                elif kind == "proposal":
                    proposal = event.get("proposal") or {}
                    if proposal.get("proposalId"):
                        proposal_ids.append(str(proposal["proposalId"]))
                elif kind == "error":
                    status = "error"
                    guard_result = event.get("code") or guard_result
                yield _sse(event)
        except Exception as exc:  # noqa: BLE001
            logger.error("stream_error:%s", exc.__class__.__name__)
            status = "error"
            yield _sse(
                {
                    "type": "error",
                    "code": "STREAM_ERROR",
                    "message": "Kết nối bị gián đoạn, vui lòng thử lại.",
                    "retryable": True,
                }
            )
        finally:
            if not producer.done():
                producer.cancel()
            try:
                await producer
            except BaseException:
                pass
            text = "".join(parts).strip()
            if text:
                try:
                    await db.add_message(
                        session_id=session_id,
                        owner_user_id=user.id,
                        role="assistant",
                        content=text,
                        meta={"proposalIds": proposal_ids},
                    )
                except Exception:
                    logger.error("save_message_failed")
            try:
                await db.finish_usage_event(
                    event_id,
                    status=status,
                    guard_result=guard_result,
                    input_tokens=ctx.collector.input_tokens,
                    output_tokens=ctx.collector.output_tokens,
                    duration_ms=int((time.monotonic() - started) * 1000),
                )
            except Exception:
                logger.error("finish_usage_failed")

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ---------------- proposals / confirmed actions ----------------


@app.get("/api/v1/assistant/proposals/{proposal_id}")
async def get_proposal(proposal_id: str, user: AuthUser = Depends(current_user)):
    proposal = await db.get_owned_proposal(proposal_id, user.id)
    if not proposal:
        raise ApiError(404, "NOT_FOUND", "Không tìm thấy proposal")
    return proposal


@app.post("/api/v1/assistant/proposals/{proposal_id}/confirm")
async def confirm_proposal(proposal_id: str, user: AuthUser = Depends(current_user)):
    return await actions.confirm_proposal(user, proposal_id)


@app.post("/api/v1/assistant/proposals/{proposal_id}/reject")
async def reject_proposal(proposal_id: str, user: AuthUser = Depends(current_user)):
    return await actions.reject_proposal(user, proposal_id)


@app.post("/api/v1/assistant/proposals/{proposal_id}/consume")
async def consume_proposal(proposal_id: str, user: AuthUser = Depends(current_user)):
    return await actions.consume_proposal(user, proposal_id)


# ---------------- admin governance ----------------


def _require_admin(user: AuthUser) -> None:
    if user.role != "ADMIN":
        raise ApiError(403, "FORBIDDEN", "Chỉ quản trị được quản lý trợ lý AI")


class QuotaUpdate(BaseModel):
    dailyRequestLimit: int | None = Field(default=None, ge=0, le=100000)
    dailyTokenLimit: int | None = Field(default=None, ge=0, le=1_000_000_000)


@app.get("/api/v1/assistant/admin/usage")
async def admin_usage(days: int = 7, user: AuthUser = Depends(current_user)):
    _require_admin(user)
    return await db.admin_usage(days)


@app.get("/api/v1/assistant/admin/overview")
async def admin_overview(days: int = 7, user: AuthUser = Depends(current_user)):
    _require_admin(user)
    return await db.admin_overview(days)


@app.get("/api/v1/assistant/admin/sessions")
async def admin_sessions(
    days: int = 30,
    userId: str = "",
    search: str = "",
    limit: int = 20,
    offset: int = 0,
    user: AuthUser = Depends(current_user),
):
    _require_admin(user)
    return await db.admin_list_sessions(
        days=days,
        user_id=userId.strip()[:100] or None,
        search=search.strip()[:200] or None,
        limit=limit,
        offset=offset,
    )


@app.get("/api/v1/assistant/admin/sessions/{session_id}/messages")
async def admin_session_messages(session_id: str, user: AuthUser = Depends(current_user)):
    _require_admin(user)
    data = await db.admin_session_messages(session_id)
    if not data:
        raise ApiError(404, "NOT_FOUND", "Không tìm thấy phiên chat")
    return data


@app.put("/api/v1/assistant/admin/members/{target_user_id}/quota")
async def admin_set_quota(
    target_user_id: str,
    body: QuotaUpdate,
    user: AuthUser = Depends(current_user),
):
    _require_admin(user)
    target = target_user_id.strip()
    if not target or len(target) > 100:
        raise ApiError(400, "VALIDATION", "Mã thành viên không hợp lệ")
    return await db.admin_set_quota(
        actor_user_id=user.id,
        target_user_id=target,
        daily_request_limit=body.dailyRequestLimit,
        daily_token_limit=body.dailyTokenLimit,
    )


@app.post("/api/v1/assistant/admin/members/{target_user_id}/reset-usage")
async def admin_reset_usage(target_user_id: str, user: AuthUser = Depends(current_user)):
    _require_admin(user)
    target = target_user_id.strip()
    if not target or len(target) > 100:
        raise ApiError(400, "VALIDATION", "Mã thành viên không hợp lệ")
    return await db.admin_reset_usage(target)
