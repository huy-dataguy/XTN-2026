"""Human-confirmed proposal execution.

The LLM never calls XTN write endpoints. It creates a proposal in the assistant
database. When the signed-in user explicitly clicks confirm, this service:
  1. re-verifies the user's XTN session/role fresh against XTN API,
  2. atomically claims the proposal (at-most-once),
  3. re-validates stored arguments against the catalog,
  4. calls XTN API with the user's JWT and a deterministic Idempotency-Key,
  5. records the outcome in the proposal and action audit log.
"""
from __future__ import annotations

import time
from typing import Any

from app import db
from app.catalog import CatalogError, catalog
from app.xtn import XtnError, xtn


class ActionError(Exception):
    def __init__(self, status_code: int, code: str, message: str, **extra: Any):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.extra = extra


_STATUS_MAP = {400: 400, 401: 401, 403: 403, 404: 404, 409: 409, 422: 400, 429: 429, 503: 503}


async def confirm_proposal(user, proposal_id: str) -> dict[str, Any]:
    existing = await db.get_owned_proposal(proposal_id, user.id)
    if not existing:
        raise ActionError(404, "NOT_FOUND", "Không tìm thấy proposal")
    if existing["status"] == "CONFIRMED":
        return {
            "ok": True,
            "proposalId": proposal_id,
            "status": "CONFIRMED",
            "result": existing.get("result"),
            "replayed": True,
        }
    if existing["status"] != "OPEN":
        code = "PROPOSAL_EXPIRED" if existing["status"] == "EXPIRED" else "PROPOSAL_CLOSED"
        raise ActionError(409, code, "Proposal đã hết hạn hoặc đã được xử lý trước đó")

    # Re-check identity/role LIVE (cache bypass) so revoked/disabled accounts cannot execute.
    try:
        fresh = await xtn.me(user.token, fresh=True)
    except XtnError as exc:
        raise ActionError(_STATUS_MAP.get(exc.status, 403), "SESSION_EXPIRED", exc.message) from exc
    fresh_role = str(fresh.get("role") or "")
    fresh_id = str(fresh.get("id") or "")
    if fresh_id != user.id:
        raise ActionError(401, "SESSION_EXPIRED", "Phiên XTN không còn hợp lệ")

    claimed = await db.claim_proposal(proposal_id, user.id)
    if not claimed:
        current = await db.get_owned_proposal(proposal_id, user.id)
        if current and current["status"] == "CONFIRMED":
            return {
                "ok": True,
                "proposalId": proposal_id,
                "status": "CONFIRMED",
                "result": current.get("result"),
                "replayed": True,
            }
        if current and current["status"] == "CONFIRMING":
            raise ActionError(409, "IN_PROGRESS", "Proposal đang được xử lý, vui lòng chờ")
        raise ActionError(409, "PROPOSAL_EXPIRED", "Proposal đã hết hạn hoặc đã được xử lý")

    payload = claimed["payload"]
    operation_id = claimed["operationId"]
    started = time.monotonic()
    method = "POST"
    path = "/api/v1/orders"
    query: dict[str, Any] = {}
    body: Any = None
    try:
        op = catalog.get(operation_id, fresh_role)
        if claimed["kind"] == "order_draft" or operation_id == "orders.create":
            submit_body = payload.get("submitBody")
            if not isinstance(submit_body, dict):
                raise CatalogError("VALIDATION", "Proposal đơn hàng thiếu submitBody")
            order_op = catalog.get("orders.create", fresh_role)
            validated = catalog.validate(order_op, body=submit_body)
            body = validated["body"]
            method, path = "POST", "/api/v1/orders"
        else:
            if op.kind != "write":
                raise CatalogError("POLICY", "Proposal không phải thao tác ghi")
            validated = catalog.validate(
                op,
                path_params=payload.get("pathParams") or {},
                query=payload.get("query") or {},
                body=payload.get("body") or {},
            )
            method = op.method
            path = catalog.build_path(op, validated["path"])
            query = catalog.wire_query(validated["query"])
            body = validated["body"] if validated["body"] not in ({}, None) else None
        result = await xtn.request(
            user.token,
            method,
            path,
            params=query,
            json_body=body,
            extra_headers={"Idempotency-Key": f"assistant-{proposal_id}"},
        )
        duration = int((time.monotonic() - started) * 1000)
        await db.finish_proposal(proposal_id, status="CONFIRMED", result=result)
        await db.log_action(
            proposal_id=proposal_id,
            user_id=user.id,
            operation_id=operation_id,
            method=method,
            path=path,
            status_http=200,
            error_code=None,
            duration_ms=duration,
        )
        return {
            "ok": True,
            "proposalId": proposal_id,
            "status": "CONFIRMED",
            "operationId": operation_id,
            "result": result,
        }
    except CatalogError as exc:
        await db.finish_proposal(
            proposal_id, status="FAILED", error={"code": exc.code, "message": exc.message}
        )
        await db.log_action(
            proposal_id=proposal_id,
            user_id=user.id,
            operation_id=operation_id,
            method=method,
            path=path,
            status_http=400,
            error_code=exc.code,
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        raise ActionError(400, exc.code, exc.message) from exc
    except XtnError as exc:
        code = "SESSION_EXPIRED" if exc.status == 401 else exc.code
        error = {"code": code, "message": exc.message, "status": exc.status}
        await db.finish_proposal(proposal_id, status="FAILED", error=error)
        await db.log_action(
            proposal_id=proposal_id,
            user_id=user.id,
            operation_id=operation_id,
            method=method,
            path=path,
            status_http=exc.status,
            error_code=code,
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        raise ActionError(
            _STATUS_MAP.get(exc.status, 400), code, exc.message, xtnStatus=exc.status
        ) from exc
    except Exception as exc:  # noqa: BLE001 - never leak internals
        await db.finish_proposal(
            proposal_id,
            status="FAILED",
            error={"code": "ACTION_FAILED", "message": "Không thực hiện được thao tác"},
        )
        await db.log_action(
            proposal_id=proposal_id,
            user_id=user.id,
            operation_id=operation_id,
            method=method,
            path=path,
            status_http=500,
            error_code="ACTION_FAILED",
            duration_ms=int((time.monotonic() - started) * 1000),
        )
        raise ActionError(500, "ACTION_FAILED", "Không thực hiện được thao tác") from exc


async def reject_proposal(user, proposal_id: str) -> dict[str, Any]:
    existing = await db.get_owned_proposal(proposal_id, user.id)
    if not existing:
        raise ActionError(404, "NOT_FOUND", "Không tìm thấy proposal")
    if existing["status"] == "REJECTED":
        return {"ok": True, "proposalId": proposal_id, "status": "REJECTED"}
    if existing["status"] != "OPEN":
        raise ActionError(409, "PROPOSAL_CLOSED", "Proposal đã được xử lý hoặc hết hạn")
    changed = await db.set_proposal_status(proposal_id, user.id, "REJECTED")
    if not changed:
        raise ActionError(409, "PROPOSAL_CLOSED", "Proposal đã được xử lý hoặc hết hạn")
    return {"ok": True, "proposalId": proposal_id, "status": "REJECTED"}


async def consume_proposal(user, proposal_id: str) -> dict[str, Any]:
    existing = await db.get_owned_proposal(proposal_id, user.id)
    if not existing:
        raise ActionError(404, "NOT_FOUND", "Không tìm thấy proposal")
    if existing["status"] in ("CONSUMED", "CONFIRMED", "REJECTED"):
        return {"ok": True, "proposalId": proposal_id, "status": existing["status"]}
    if existing["status"] != "OPEN":
        raise ActionError(409, "PROPOSAL_EXPIRED", "Proposal đã hết hạn")
    changed = await db.set_proposal_status(proposal_id, user.id, "CONSUMED")
    if not changed:
        raise ActionError(409, "PROPOSAL_CLOSED", "Proposal đã được xử lý")
    return {"ok": True, "proposalId": proposal_id, "status": "CONSUMED"}
