"""Assistant-only persistence (separate from the XTN business database).

Tables:
  - assistant_session / assistant_message   : visible chat history
  - assistant_proposal                     : human-confirmation proposals
  - assistant_usage_daily / usage_event     : quota, governance and audit trail
  - assistant_tool_log / assistant_action_log
  - LangGraph checkpointer tables (owned by AsyncPostgresSaver)
"""
from __future__ import annotations

import hashlib
import json
import uuid
from datetime import UTC, date, datetime, timedelta, timezone
from typing import Any

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool

from app.config import settings

VN_TZ = timezone(timedelta(hours=7))

SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS assistant_session (
  id text PRIMARY KEY,
  owner_user_id text NOT NULL,
  title text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS assistant_session_owner_idx
  ON assistant_session(owner_user_id, updated_at DESC) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS assistant_message (
  id text PRIMARY KEY,
  session_id text NOT NULL,
  owner_user_id text NOT NULL,
  role text NOT NULL CHECK (role IN ('user','assistant')),
  content text NOT NULL DEFAULT '',
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_message_session_idx
  ON assistant_message(session_id, created_at ASC);

CREATE TABLE IF NOT EXISTS assistant_proposal (
  id text PRIMARY KEY,
  owner_user_id text NOT NULL,
  session_id text,
  operation_id text NOT NULL,
  kind text NOT NULL,
  title text NOT NULL DEFAULT '',
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'OPEN',
  result jsonb,
  error jsonb,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS assistant_proposal_owner_idx
  ON assistant_proposal(owner_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS assistant_proposal_session_idx
  ON assistant_proposal(session_id);

CREATE TABLE IF NOT EXISTS assistant_usage_daily (
  user_id text NOT NULL,
  day date NOT NULL,
  requests integer NOT NULL DEFAULT 0,
  input_tokens bigint NOT NULL DEFAULT 0,
  output_tokens bigint NOT NULL DEFAULT 0,
  blocked integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day)
);

CREATE TABLE IF NOT EXISTS assistant_usage_event (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  session_id text,
  request_id text,
  kind text NOT NULL DEFAULT 'chat',
  status text NOT NULL DEFAULT 'running',
  guard_result text,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  model text,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE INDEX IF NOT EXISTS assistant_usage_event_user_time_idx
  ON assistant_usage_event(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assistant_tool_log (
  id bigserial PRIMARY KEY,
  request_id text,
  user_id text NOT NULL,
  tool_name text NOT NULL,
  operation_id text,
  args_hash text,
  status text NOT NULL,
  duration_ms integer,
  error_code text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_tool_log_time_idx
  ON assistant_tool_log(created_at DESC);

CREATE TABLE IF NOT EXISTS assistant_action_log (
  id bigserial PRIMARY KEY,
  proposal_id text NOT NULL,
  user_id text NOT NULL,
  operation_id text NOT NULL,
  method text NOT NULL,
  path text NOT NULL,
  status_http integer,
  error_code text,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_action_log_user_idx
  ON assistant_action_log(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS assistant_presence (
  user_id text PRIMARY KEY,
  last_seen timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS assistant_presence_last_seen_idx
  ON assistant_presence(last_seen DESC);

CREATE TABLE IF NOT EXISTS assistant_user_quota (
  user_id text PRIMARY KEY,
  daily_request_limit integer CHECK (daily_request_limit IS NULL OR daily_request_limit >= 0),
  daily_token_limit integer CHECK (daily_token_limit IS NULL OR daily_token_limit >= 0),
  updated_by text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
"""


_pool: AsyncConnectionPool | None = None


async def get_pool() -> AsyncConnectionPool:
    global _pool
    if _pool is None:
        pool = AsyncConnectionPool(
            settings.database_url,
            open=False,
            max_size=10,
            kwargs={
                "autocommit": True,
                "connect_timeout": 5,
                "row_factory": dict_row,
            },
        )
        await pool.open()
        _pool = pool
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


async def init_schema() -> None:
    pool = await get_pool()
    async with pool.connection() as conn:
        await conn.execute(SCHEMA_SQL)


def today_vn() -> date:
    return datetime.now(VN_TZ).date()


def _iso(value: Any) -> Any:
    if isinstance(value, datetime):
        return value.astimezone(UTC).isoformat().replace("+00:00", "Z")
    if isinstance(value, date):
        return value.isoformat()
    return value


# ---------------- sessions ----------------


async def create_session(owner_user_id: str, title: str = "") -> dict[str, Any]:
    pool = await get_pool()
    session_id = str(uuid.uuid4())
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """INSERT INTO assistant_session(id, owner_user_id, title)
                   VALUES (%s, %s, %s)
                   RETURNING id, owner_user_id, title, created_at, updated_at""",
                (session_id, owner_user_id, title[:80]),
            )
        ).fetchone()
    return session_out(row)


def session_out(row: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "createdAt": _iso(row["created_at"]),
        "updatedAt": _iso(row["updated_at"]),
    }


async def list_sessions(owner_user_id: str, limit: int = 30) -> list[dict[str, Any]]:
    pool = await get_pool()
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                """SELECT id, title, created_at, updated_at
                   FROM assistant_session
                   WHERE owner_user_id = %s AND deleted_at IS NULL
                   ORDER BY updated_at DESC LIMIT %s""",
                (owner_user_id, limit),
            )
        ).fetchall()
    return [session_out(row) for row in rows]


async def get_owned_session(session_id: str, owner_user_id: str) -> dict[str, Any] | None:
    pool = await get_pool()
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """SELECT id, title, created_at, updated_at
                   FROM assistant_session
                   WHERE id = %s AND owner_user_id = %s AND deleted_at IS NULL""",
                (session_id, owner_user_id),
            )
        ).fetchone()
    return session_out(row) if row else None


async def touch_session(session_id: str, title: str | None = None) -> None:
    pool = await get_pool()
    async with pool.connection() as conn:
        if title:
            await conn.execute(
                """UPDATE assistant_session
                   SET updated_at = now(),
                       title = CASE WHEN title = '' THEN %s ELSE title END
                   WHERE id = %s""",
                (title.strip()[:80], session_id),
            )
        else:
            await conn.execute(
                "UPDATE assistant_session SET updated_at = now() WHERE id = %s",
                (session_id,),
            )


async def delete_session(session_id: str, owner_user_id: str) -> bool:
    pool = await get_pool()
    async with pool.connection() as conn:
        cur = await conn.execute(
            """UPDATE assistant_session SET deleted_at = now()
               WHERE id = %s AND owner_user_id = %s AND deleted_at IS NULL""",
            (session_id, owner_user_id),
        )
        if cur.rowcount == 0:
            return False
        await conn.execute("DELETE FROM assistant_proposal WHERE session_id = %s", (session_id,))
        await conn.execute("DELETE FROM assistant_message WHERE session_id = %s", (session_id,))
        old_tables = ("checkpoint_blobs", "checkpoint_writes", "checkpoints")
        existing = await (
            await conn.execute(
                """SELECT table_name FROM information_schema.tables
                   WHERE table_schema = current_schema() AND table_name = ANY(%s)""",
                (list(old_tables),),
            )
        ).fetchall()
        for row in existing:
            await conn.execute(f'DELETE FROM "{row["table_name"]}" WHERE thread_id = %s', (session_id,))
    return True


# ---------------- messages ----------------


async def add_message(
    *,
    session_id: str,
    owner_user_id: str,
    role: str,
    content: str,
    meta: dict[str, Any] | None = None,
) -> str:
    pool = await get_pool()
    message_id = str(uuid.uuid4())
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO assistant_message(id, session_id, owner_user_id, role, content, meta)
               VALUES (%s, %s, %s, %s, %s, %s::jsonb)""",
            (
                message_id,
                session_id,
                owner_user_id,
                role,
                content,
                json.dumps(meta or {}, ensure_ascii=False),
            ),
        )
    return message_id


async def list_messages(session_id: str, owner_user_id: str) -> list[dict[str, Any]]:
    pool = await get_pool()
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                """SELECT id, role, content, meta, created_at
                   FROM assistant_message
                   WHERE session_id = %s AND owner_user_id = %s
                   ORDER BY created_at ASC, id ASC""",
                (session_id, owner_user_id),
            )
        ).fetchall()
        proposal_ids = [
            pid
            for row in rows
            for pid in (row.get("meta") or {}).get("proposalIds", [])
        ]
        proposals: dict[str, dict[str, Any]] = {}
        if proposal_ids:
            found = await (
                await conn.execute(
                    """SELECT id, session_id, operation_id, kind, title, payload, status,
                              expires_at, result, error, created_at
                       FROM assistant_proposal
                       WHERE owner_user_id = %s AND id = ANY(%s)""",
                    (owner_user_id, proposal_ids),
                )
            ).fetchall()
            for prop in found:
                proposals[prop["id"]] = proposal_out(prop)
    items: list[dict[str, Any]] = []
    for row in rows:
        meta = row.get("meta") or {}
        item: dict[str, Any] = {
            "id": row["id"],
            "role": row["role"],
            "content": row["content"],
            "createdAt": _iso(row["created_at"]),
            "proposals": [
                proposals[pid] for pid in meta.get("proposalIds", []) if pid in proposals
            ],
        }
        items.append(item)
    return items


# ---------------- proposals ----------------


def proposal_out(row: dict[str, Any]) -> dict[str, Any]:
    payload = row.get("payload") or {}
    status = row.get("status", "OPEN")
    expires_at = row.get("expires_at")
    if status == "OPEN" and isinstance(expires_at, datetime) and expires_at <= datetime.now(UTC):
        status = "EXPIRED"
    return {
        "proposalId": row["id"],
        "sessionId": row.get("session_id"),
        "operationId": row.get("operation_id"),
        "kind": row.get("kind"),
        "title": row.get("title") or payload.get("title", ""),
        "status": status,
        "expiresAt": _iso(expires_at),
        "createdAt": _iso(row.get("created_at")),
        "payload": {**payload, "proposalId": row["id"], "status": status},
        "result": row.get("result"),
        "error": row.get("error"),
    }


async def create_proposal(
    *,
    owner_user_id: str,
    session_id: str | None,
    operation_id: str,
    kind: str,
    title: str,
    payload: dict[str, Any],
    ttl_minutes: int | None = None,
) -> dict[str, Any]:
    pool = await get_pool()
    proposal_id = str(uuid.uuid4())
    expires_at = datetime.now(UTC) + timedelta(minutes=ttl_minutes or settings.proposal_ttl_minutes)
    stored = {
        **payload,
        "proposalId": proposal_id,
        "ownerUserId": owner_user_id,
        "type": kind,
        "status": "OPEN",
        "expiresAt": expires_at.isoformat().replace("+00:00", "Z"),
    }
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """INSERT INTO assistant_proposal
                     (id, owner_user_id, session_id, operation_id, kind, title, payload, expires_at)
                   VALUES (%s, %s, %s, %s, %s, %s, %s::jsonb, %s)
                   RETURNING id, session_id, operation_id, kind, title, payload, status,
                             result, error, expires_at, created_at""",
                (
                    proposal_id,
                    owner_user_id,
                    session_id,
                    operation_id,
                    kind,
                    title,
                    json.dumps(stored, ensure_ascii=False, default=str),
                    expires_at,
                ),
            )
        ).fetchone()
    return proposal_out(row)


async def get_owned_proposal(proposal_id: str, owner_user_id: str) -> dict[str, Any] | None:
    pool = await get_pool()
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """SELECT id, session_id, operation_id, kind, title, payload, status,
                          result, error, expires_at, created_at
                   FROM assistant_proposal
                   WHERE id = %s AND owner_user_id = %s""",
                (proposal_id, owner_user_id),
            )
        ).fetchone()
    return proposal_out(row) if row else None


async def claim_proposal(proposal_id: str, owner_user_id: str) -> dict[str, Any] | None:
    """Atomically move OPEN -> CONFIRMING so a proposal can execute at most once."""
    pool = await get_pool()
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """UPDATE assistant_proposal
                   SET status = 'CONFIRMING'
                   WHERE id = %s AND owner_user_id = %s AND status = 'OPEN' AND expires_at > now()
                   RETURNING id, session_id, operation_id, kind, title, payload, status,
                             result, error, expires_at, created_at""",
                (proposal_id, owner_user_id),
            )
        ).fetchone()
    return proposal_out(row) if row else None


async def finish_proposal(
    proposal_id: str,
    *,
    status: str,
    result: Any = None,
    error: dict[str, Any] | None = None,
) -> None:
    pool = await get_pool()
    async with pool.connection() as conn:
        await conn.execute(
            """UPDATE assistant_proposal
               SET status = %s, result = %s::jsonb, error = %s::jsonb, decided_at = now()
               WHERE id = %s""",
            (
                status,
                json.dumps(result, ensure_ascii=False, default=str) if result is not None else None,
                json.dumps(error, ensure_ascii=False) if error is not None else None,
                proposal_id,
            ),
        )


async def set_proposal_status(proposal_id: str, owner_user_id: str, status: str) -> bool:
    pool = await get_pool()
    async with pool.connection() as conn:
        cur = await conn.execute(
            """UPDATE assistant_proposal SET status = %s, decided_at = now()
               WHERE id = %s AND owner_user_id = %s AND status = 'OPEN'""",
            (status, proposal_id, owner_user_id),
        )
    return cur.rowcount > 0


# ---------------- presence (who is using the assistant now) ----------------

PRESENCE_WINDOW_SECONDS = 30


async def touch_presence(user_id: str) -> dict[str, Any]:
    """Record this user's heartbeat and return distinct active users in the window."""
    pool = await get_pool()
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO assistant_presence(user_id, last_seen)
               VALUES (%s, now())
               ON CONFLICT (user_id) DO UPDATE SET last_seen = now()""",
            (user_id,),
        )
        row = await (
            await conn.execute(
                """SELECT count(*)::int AS count
                   FROM assistant_presence
                   WHERE last_seen > now() - (%s * interval '1 second')""",
                (PRESENCE_WINDOW_SECONDS,),
            )
        ).fetchone()
        # Best-effort cleanup of abandoned rows older than a day.
        await conn.execute(
            "DELETE FROM assistant_presence WHERE last_seen < now() - interval '1 day'"
        )
    return {
        "onlineUsers": int(row["count"]) if row else 0,
        "windowSeconds": PRESENCE_WINDOW_SECONDS,
    }


# ---------------- usage / quotas ----------------


class QuotaError(Exception):
    def __init__(self, code: str, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.retry_after = retry_after


async def _effective_limits(conn, user_id: str) -> tuple[int, int]:
    """Per-user overrides from admin, falling back to environment defaults."""
    row = await (
        await conn.execute(
            """SELECT daily_request_limit, daily_token_limit
               FROM assistant_user_quota WHERE user_id = %s""",
            (user_id,),
        )
    ).fetchone()
    request_limit = settings.daily_request_limit
    token_limit = settings.daily_token_limit
    if row:
        if row["daily_request_limit"] is not None:
            request_limit = int(row["daily_request_limit"])
        if row["daily_token_limit"] is not None:
            token_limit = int(row["daily_token_limit"])
    return max(0, int(request_limit)), max(0, int(token_limit))


async def admit_chat(
    *,
    user_id: str,
    session_id: str,
    request_id: str,
    model: str,
) -> str:
    """Admit one chat request atomically against per-minute + daily request quotas."""
    pool = await get_pool()
    event_id = request_id
    day = today_vn()
    async with pool.connection() as conn:
        async with conn.transaction():
            await conn.execute(
                "SELECT pg_advisory_xact_lock(hashtext(%s))",
                (f"assistant-quota:{user_id}",),
            )
            request_limit, token_limit = await _effective_limits(conn, user_id)
            rate_row = await (
                await conn.execute(
                    """SELECT count(*) AS count, min(created_at) AS oldest
                       FROM assistant_usage_event
                       WHERE user_id = %s AND kind = 'chat'
                         AND created_at > now() - interval '60 seconds'""",
                    (user_id,),
                )
            ).fetchone()
            if int(rate_row["count"]) >= settings.rate_limit_per_minute:
                raise QuotaError(
                    "RATE_LIMITED",
                    "Bạn gửi yêu cầu quá nhanh. Vui lòng thử lại sau ít phút.",
                    retry_after=30,
                )
            await conn.execute(
                """INSERT INTO assistant_usage_daily(user_id, day)
                   VALUES (%s, %s) ON CONFLICT (user_id, day) DO NOTHING""",
                (user_id, day),
            )
            usage = await (
                await conn.execute(
                    """SELECT requests, input_tokens, output_tokens, blocked
                       FROM assistant_usage_daily
                       WHERE user_id = %s AND day = %s FOR UPDATE""",
                    (user_id, day),
                )
            ).fetchone()
            if int(usage["requests"]) + 1 > request_limit:
                raise QuotaError(
                    "QUOTA_EXCEEDED",
                    "Bạn đã dùng hết hạn mức trò chuyện hôm nay. Vui lòng thử lại ngày mai.",
                )
            if int(usage["input_tokens"]) + int(usage["output_tokens"]) >= token_limit:
                raise QuotaError(
                    "QUOTA_EXCEEDED",
                    "Bạn đã dùng hết hạn mức token hôm nay. Vui lòng thử lại ngày mai.",
                )
            await conn.execute(
                """UPDATE assistant_usage_daily SET requests = requests + 1
                   WHERE user_id = %s AND day = %s""",
                (user_id, day),
            )
            await conn.execute(
                """INSERT INTO assistant_usage_event
                     (id, user_id, session_id, request_id, kind, status, model)
                   VALUES (%s, %s, %s, %s, 'chat', 'running', %s)""",
                (event_id, user_id, session_id, request_id, model),
            )
    return event_id


async def reserve_tokens(user_id: str, input_estimate: int, max_output: int) -> None:
    """Reserve worst-case tokens atomically before an LLM call."""
    pool = await get_pool()
    day = today_vn()
    reserve_in = max(0, int(input_estimate))
    reserve_out = max(0, int(max_output))
    async with pool.connection() as conn:
        async with conn.transaction():
            await conn.execute(
                "SELECT pg_advisory_xact_lock(hashtext(%s))",
                (f"assistant-quota:{user_id}",),
            )
            _, token_limit = await _effective_limits(conn, user_id)
            await conn.execute(
                """INSERT INTO assistant_usage_daily(user_id, day)
                   VALUES (%s, %s) ON CONFLICT (user_id, day) DO NOTHING""",
                (user_id, day),
            )
            usage = await (
                await conn.execute(
                    """SELECT input_tokens, output_tokens FROM assistant_usage_daily
                       WHERE user_id = %s AND day = %s FOR UPDATE""",
                    (user_id, day),
                )
            ).fetchone()
            total = int(usage["input_tokens"]) + int(usage["output_tokens"])
            if total + reserve_in + reserve_out > token_limit:
                raise QuotaError(
                    "QUOTA_EXCEEDED",
                    "Bạn đã dùng hết hạn mức token hôm nay. Vui lòng thử lại ngày mai.",
                )
            await conn.execute(
                """UPDATE assistant_usage_daily
                   SET input_tokens = input_tokens + %s,
                       output_tokens = output_tokens + %s
                   WHERE user_id = %s AND day = %s""",
                (reserve_in, reserve_out, user_id, day),
            )


async def reconcile_tokens(
    user_id: str,
    *,
    input_estimate: int,
    output_estimate: int,
    actual_input: int,
    actual_output: int,
) -> None:
    pool = await get_pool()
    day = today_vn()
    async with pool.connection() as conn:
        await conn.execute(
            """UPDATE assistant_usage_daily
               SET input_tokens = GREATEST(0, input_tokens - %s + %s),
                   output_tokens = GREATEST(0, output_tokens - %s + %s)
               WHERE user_id = %s AND day = %s""",
            (input_estimate, actual_input, output_estimate, actual_output, user_id, day),
        )


async def finish_usage_event(
    event_id: str,
    *,
    status: str,
    guard_result: str | None = None,
    input_tokens: int = 0,
    output_tokens: int = 0,
    duration_ms: int | None = None,
    blocked: bool = False,
) -> None:
    pool = await get_pool()
    day = today_vn()
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """UPDATE assistant_usage_event
                   SET status = %s, guard_result = %s, input_tokens = %s, output_tokens = %s,
                       duration_ms = %s, finished_at = now()
                   WHERE id = %s
                   RETURNING user_id""",
                (status, guard_result, input_tokens, output_tokens, duration_ms, event_id),
            )
        ).fetchone()
        if blocked and row:
            await conn.execute(
                """UPDATE assistant_usage_daily SET blocked = blocked + 1
                   WHERE user_id = %s AND day = %s""",
                (row["user_id"], day),
            )


async def get_usage(user_id: str) -> dict[str, Any]:
    pool = await get_pool()
    day = today_vn()
    async with pool.connection() as conn:
        row = await (
            await conn.execute(
                """SELECT requests, input_tokens, output_tokens, blocked
                   FROM assistant_usage_daily WHERE user_id = %s AND day = %s""",
                (user_id, day),
            )
        ).fetchone()
        request_limit, token_limit = await _effective_limits(conn, user_id)
    row = row or {"requests": 0, "input_tokens": 0, "output_tokens": 0, "blocked": 0}
    used_tokens = int(row["input_tokens"]) + int(row["output_tokens"])
    return {
        "day": day.isoformat(),
        "requests": int(row["requests"]),
        "requestLimit": request_limit,
        "tokens": used_tokens,
        "tokenLimit": token_limit,
        "blocked": int(row["blocked"]),
        "rateLimitPerMinute": settings.rate_limit_per_minute,
        "remainingRequests": max(0, request_limit - int(row["requests"])),
        "remainingTokens": max(0, token_limit - used_tokens),
    }


async def admin_usage(days: int = 7) -> dict[str, Any]:
    pool = await get_pool()
    days = max(1, min(days, 31))
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                """SELECT user_id, day, requests, input_tokens, output_tokens, blocked
                   FROM assistant_usage_daily
                   WHERE day >= (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - (%s::int - 1)
                   ORDER BY day DESC, requests DESC
                   LIMIT 500""",
                (days,),
            )
        ).fetchall()
        events = await (
            await conn.execute(
                """SELECT status, guard_result, count(*) AS count,
                          coalesce(sum(input_tokens + output_tokens), 0) AS tokens
                   FROM assistant_usage_event
                   WHERE created_at > now() - (%s::int * interval '1 day')
                   GROUP BY status, guard_result
                   ORDER BY count DESC""",
                (days,),
            )
        ).fetchall()
    return {
        "rows": [
            {
                "userId": row["user_id"],
                "day": _iso(row["day"]),
                "requests": row["requests"],
                "inputTokens": row["input_tokens"],
                "outputTokens": row["output_tokens"],
                "blocked": row["blocked"],
            }
            for row in rows
        ],
        "events": [
            {
                "status": row["status"],
                "guardResult": row["guard_result"],
                "count": int(row["count"]),
                "tokens": int(row["tokens"]),
            }
            for row in events
        ],
    }


# ---------------- admin governance: members, chat logs, per-user limits ----------------


async def admin_overview(days: int = 7) -> dict[str, Any]:
    """Aggregate usage and quota state for every member seen by the assistant."""
    pool = await get_pool()
    days = max(1, min(days, 31))
    today = today_vn()
    start = today - timedelta(days=days - 1)
    request_default = max(0, int(settings.daily_request_limit))
    token_default = max(0, int(settings.daily_token_limit))
    async with pool.connection() as conn:
        members = await (
            await conn.execute(
                """WITH ids AS (
                     SELECT user_id FROM assistant_usage_daily
                     UNION SELECT user_id FROM assistant_user_quota
                     UNION SELECT owner_user_id FROM assistant_session WHERE deleted_at IS NULL
                     UNION SELECT owner_user_id FROM assistant_message
                     UNION SELECT user_id FROM assistant_usage_event
                   ),
                   usage_range AS (
                     SELECT user_id,
                            coalesce(sum(requests), 0)::int AS requests,
                            coalesce(sum(input_tokens), 0)::int AS input_tokens,
                            coalesce(sum(output_tokens), 0)::int AS output_tokens,
                            coalesce(sum(blocked), 0)::int AS blocked
                     FROM assistant_usage_daily
                     WHERE day >= %s AND day <= %s
                     GROUP BY user_id
                   ),
                   usage_today AS (
                     SELECT user_id, requests,
                            (input_tokens + output_tokens)::int AS tokens,
                            blocked
                     FROM assistant_usage_daily
                     WHERE day = %s
                   ),
                   sessions AS (
                     SELECT owner_user_id AS user_id,
                            count(*)::int AS sessions,
                            max(updated_at) AS last_session_at
                     FROM assistant_session
                     WHERE deleted_at IS NULL
                     GROUP BY owner_user_id
                   ),
                   messages AS (
                     SELECT owner_user_id AS user_id,
                            count(*)::int AS messages,
                            max(created_at) AS last_message_at
                     FROM assistant_message
                     GROUP BY owner_user_id
                   ),
                   events AS (
                     SELECT user_id, max(created_at) AS last_event_at
                     FROM assistant_usage_event
                     GROUP BY user_id
                   )
                   SELECT i.user_id,
                          coalesce(ur.requests, 0) AS range_requests,
                          coalesce(ur.input_tokens, 0) AS range_input_tokens,
                          coalesce(ur.output_tokens, 0) AS range_output_tokens,
                          coalesce(ur.blocked, 0) AS range_blocked,
                          coalesce(ut.requests, 0) AS today_requests,
                          coalesce(ut.tokens, 0) AS today_tokens,
                          coalesce(ut.blocked, 0) AS today_blocked,
                          coalesce(s.sessions, 0) AS sessions,
                          coalesce(m.messages, 0) AS messages,
                          GREATEST(e.last_event_at, s.last_session_at, m.last_message_at) AS last_active_at,
                          q.daily_request_limit,
                          q.daily_token_limit,
                          coalesce(q.daily_request_limit, %s) AS effective_request_limit,
                          coalesce(q.daily_token_limit, %s) AS effective_token_limit,
                          q.updated_at AS quota_updated_at,
                          q.updated_by AS quota_updated_by
                   FROM ids i
                   LEFT JOIN usage_range ur ON ur.user_id = i.user_id
                   LEFT JOIN usage_today ut ON ut.user_id = i.user_id
                   LEFT JOIN sessions s ON s.user_id = i.user_id
                   LEFT JOIN messages m ON m.user_id = i.user_id
                   LEFT JOIN events e ON e.user_id = i.user_id
                   LEFT JOIN assistant_user_quota q ON q.user_id = i.user_id
                   ORDER BY today_requests DESC, range_requests DESC, i.user_id""",
                (start, today, today, request_default, token_default),
            )
        ).fetchall()
        totals = await (
            await conn.execute(
                """SELECT
                     (SELECT count(*) FROM assistant_session WHERE deleted_at IS NULL)::int AS sessions,
                     (SELECT count(*) FROM assistant_message)::int AS messages,
                     (SELECT count(DISTINCT user_id) FROM assistant_usage_event
                        WHERE created_at >= %s)::int AS active_users,
                     coalesce((SELECT sum(requests) FROM assistant_usage_daily
                        WHERE day >= %s AND day <= %s), 0)::int AS range_requests,
                     coalesce((SELECT sum(input_tokens + output_tokens) FROM assistant_usage_daily
                        WHERE day >= %s AND day <= %s), 0)::int AS range_tokens,
                     coalesce((SELECT sum(blocked) FROM assistant_usage_daily
                        WHERE day >= %s AND day <= %s), 0)::int AS range_blocked,
                     coalesce((SELECT sum(requests) FROM assistant_usage_daily
                        WHERE day = %s), 0)::int AS today_requests,
                     coalesce((SELECT sum(input_tokens + output_tokens) FROM assistant_usage_daily
                        WHERE day = %s), 0)::int AS today_tokens,
                     coalesce((SELECT sum(blocked) FROM assistant_usage_daily
                        WHERE day = %s), 0)::int AS today_blocked""",
                (start, start, today, start, today, start, today, today, today, today),
            )
        ).fetchone()
        events = await (
            await conn.execute(
                """SELECT status, guard_result, count(*)::int AS count,
                          coalesce(sum(input_tokens + output_tokens), 0)::int AS tokens
                   FROM assistant_usage_event
                   WHERE created_at >= %s
                   GROUP BY status, guard_result
                   ORDER BY count DESC""",
                (start,),
            )
        ).fetchall()
    return {
        "days": days,
        "fromDay": start.isoformat(),
        "toDay": today.isoformat(),
        "defaults": {
            "dailyRequestLimit": request_default,
            "dailyTokenLimit": token_default,
            "rateLimitPerMinute": settings.rate_limit_per_minute,
        },
        "totals": {
            "sessions": int(totals["sessions"]),
            "messages": int(totals["messages"]),
            "activeUsers": int(totals["active_users"]),
            "rangeRequests": int(totals["range_requests"]),
            "rangeTokens": int(totals["range_tokens"]),
            "rangeBlocked": int(totals["range_blocked"]),
            "todayRequests": int(totals["today_requests"]),
            "todayTokens": int(totals["today_tokens"]),
            "todayBlocked": int(totals["today_blocked"]),
        },
        "members": [
            {
                "userId": row["user_id"],
                "todayRequests": int(row["today_requests"]),
                "todayTokens": int(row["today_tokens"]),
                "todayBlocked": int(row["today_blocked"]),
                "rangeRequests": int(row["range_requests"]),
                "rangeInputTokens": int(row["range_input_tokens"]),
                "rangeOutputTokens": int(row["range_output_tokens"]),
                "rangeTokens": int(row["range_input_tokens"]) + int(row["range_output_tokens"]),
                "rangeBlocked": int(row["range_blocked"]),
                "sessions": int(row["sessions"]),
                "messages": int(row["messages"]),
                "lastActiveAt": _iso(row["last_active_at"]),
                "customRequestLimit": row["daily_request_limit"],
                "customTokenLimit": row["daily_token_limit"],
                "requestLimit": int(row["effective_request_limit"]),
                "tokenLimit": int(row["effective_token_limit"]),
                "quotaUpdatedAt": _iso(row["quota_updated_at"]),
                "quotaUpdatedBy": row["quota_updated_by"],
            }
            for row in members
        ],
        "events": [
            {
                "status": row["status"],
                "guardResult": row["guard_result"],
                "count": int(row["count"]),
                "tokens": int(row["tokens"]),
            }
            for row in events
        ],
    }


async def admin_list_sessions(
    *,
    days: int = 30,
    user_id: str | None = None,
    search: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> dict[str, Any]:
    """All members' assistant sessions with message counts, filterable by member/text."""
    pool = await get_pool()
    days = max(1, min(days, 365))
    limit = max(1, min(limit, 100))
    offset = max(0, offset)
    clean_user = (user_id or "").strip() or None
    clean_search = (search or "").strip()
    like = f"%{clean_search}%" if clean_search else None
    async with pool.connection() as conn:
        rows = await (
            await conn.execute(
                """SELECT s.id, s.owner_user_id, s.title, s.created_at, s.updated_at,
                          (SELECT count(*) FROM assistant_message m
                             WHERE m.session_id = s.id)::int AS message_count,
                          (SELECT count(*) FROM assistant_message m
                             WHERE m.session_id = s.id AND m.role = 'user')::int AS user_messages,
                          (SELECT m.content FROM assistant_message m
                             WHERE m.session_id = s.id
                             ORDER BY m.created_at DESC, m.id DESC LIMIT 1) AS last_message,
                          count(*) OVER()::int AS total_count
                   FROM assistant_session s
                   WHERE s.deleted_at IS NULL
                     AND s.updated_at >= now() - (%s::int * interval '1 day')
                     AND (%s::text IS NULL OR s.owner_user_id = %s)
                     AND (
                       %s::text IS NULL
                       OR s.title ILIKE %s
                       OR EXISTS (
                         SELECT 1 FROM assistant_message m
                         WHERE m.session_id = s.id AND m.content ILIKE %s
                       )
                     )
                   ORDER BY s.updated_at DESC, s.id DESC
                   LIMIT %s OFFSET %s""",
                (days, clean_user, clean_user, like, like, like, limit, offset),
            )
        ).fetchall()
    total = int(rows[0]["total_count"]) if rows else 0
    if total == 0 and (offset > 0 or clean_user or like):
        # Window count is absent on an empty page; compute the full count.
        async with pool.connection() as conn:
            count_row = await (
                await conn.execute(
                    """SELECT count(*)::int AS total
                       FROM assistant_session s
                       WHERE s.deleted_at IS NULL
                         AND s.updated_at >= now() - (%s::int * interval '1 day')
                         AND (%s::text IS NULL OR s.owner_user_id = %s)
                         AND (
                           %s::text IS NULL
                           OR s.title ILIKE %s
                           OR EXISTS (
                             SELECT 1 FROM assistant_message m
                             WHERE m.session_id = s.id AND m.content ILIKE %s
                           )
                         )""",
                    (days, clean_user, clean_user, like, like, like),
                )
            ).fetchone()
            total = int(count_row["total"]) if count_row else 0
    items = [
        {
            "id": row["id"],
            "ownerUserId": row["owner_user_id"],
            "title": row["title"],
            "createdAt": _iso(row["created_at"]),
            "updatedAt": _iso(row["updated_at"]),
            "messageCount": int(row["message_count"]),
            "userMessages": int(row["user_messages"]),
            "lastMessage": (row["last_message"] or "")[:240],
        }
        for row in rows
    ]
    return {
        "items": items,
        "total": total,
        "offset": offset,
        "limit": limit,
        "hasMore": offset + len(items) < total,
    }


async def admin_session_messages(session_id: str) -> dict[str, Any] | None:
    """Read one member session + all messages for admin governance view."""
    pool = await get_pool()
    async with pool.connection() as conn:
        session = await (
            await conn.execute(
                """SELECT id, owner_user_id, title, created_at, updated_at, deleted_at
                   FROM assistant_session WHERE id = %s""",
                (session_id,),
            )
        ).fetchone()
        if not session:
            return None
        rows = await (
            await conn.execute(
                """SELECT id, role, content, meta, created_at
                   FROM assistant_message
                   WHERE session_id = %s
                   ORDER BY created_at ASC, id ASC""",
                (session_id,),
            )
        ).fetchall()
        proposal_ids = [
            pid
            for row in rows
            for pid in (row.get("meta") or {}).get("proposalIds", [])
        ]
        proposals: dict[str, dict[str, Any]] = {}
        if proposal_ids:
            found = await (
                await conn.execute(
                    """SELECT id, session_id, operation_id, kind, title, payload, status,
                              expires_at, result, error, created_at
                       FROM assistant_proposal
                       WHERE id = ANY(%s)""",
                    (proposal_ids,),
                )
            ).fetchall()
            for prop in found:
                proposals[prop["id"]] = proposal_out(prop)
    return {
        "session": {
            "id": session["id"],
            "ownerUserId": session["owner_user_id"],
            "title": session["title"],
            "createdAt": _iso(session["created_at"]),
            "updatedAt": _iso(session["updated_at"]),
            "deleted": session["deleted_at"] is not None,
        },
        "messages": [
            {
                "id": row["id"],
                "role": row["role"],
                "content": row["content"],
                "createdAt": _iso(row["created_at"]),
                "refused": bool((row.get("meta") or {}).get("refused")),
                "layer": (row.get("meta") or {}).get("layer"),
                "proposals": [
                    proposals[pid]
                    for pid in (row.get("meta") or {}).get("proposalIds", [])
                    if pid in proposals
                ],
            }
            for row in rows
        ],
    }


async def admin_set_quota(
    *,
    actor_user_id: str,
    target_user_id: str,
    daily_request_limit: int | None,
    daily_token_limit: int | None,
) -> dict[str, Any]:
    """Set or clear (both null) a member's daily chat quota override."""
    pool = await get_pool()
    async with pool.connection() as conn:
        if daily_request_limit is None and daily_token_limit is None:
            await conn.execute(
                "DELETE FROM assistant_user_quota WHERE user_id = %s",
                (target_user_id,),
            )
        else:
            await conn.execute(
                """INSERT INTO assistant_user_quota
                     (user_id, daily_request_limit, daily_token_limit, updated_by, updated_at)
                   VALUES (%s, %s, %s, %s, now())
                   ON CONFLICT (user_id) DO UPDATE
                   SET daily_request_limit = EXCLUDED.daily_request_limit,
                       daily_token_limit = EXCLUDED.daily_token_limit,
                       updated_by = EXCLUDED.updated_by,
                       updated_at = now()""",
                (target_user_id, daily_request_limit, daily_token_limit, actor_user_id),
            )
        request_limit, token_limit = await _effective_limits(conn, target_user_id)
    return {
        "userId": target_user_id,
        "dailyRequestLimit": daily_request_limit,
        "dailyTokenLimit": daily_token_limit,
        "requestLimit": request_limit,
        "tokenLimit": token_limit,
    }


async def admin_reset_usage(target_user_id: str) -> dict[str, Any]:
    """Reset today's counters for one member (does not touch chat history)."""
    pool = await get_pool()
    day = today_vn()
    async with pool.connection() as conn:
        await conn.execute(
            """UPDATE assistant_usage_daily
               SET requests = 0, input_tokens = 0, output_tokens = 0, blocked = 0
               WHERE user_id = %s AND day = %s""",
            (target_user_id, day),
        )
    return {"ok": True, "userId": target_user_id, "day": day.isoformat()}


# ---------------- tool / action audit ----------------


async def log_tool_call(
    *,
    request_id: str,
    user_id: str,
    tool_name: str,
    operation_id: str | None,
    args_hash: str,
    status: str,
    duration_ms: int,
    error_code: str | None = None,
) -> None:
    pool = await get_pool()
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO assistant_tool_log
                 (request_id, user_id, tool_name, operation_id, args_hash, status, duration_ms, error_code)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
            (
                request_id,
                user_id,
                tool_name,
                operation_id,
                args_hash,
                status,
                duration_ms,
                error_code,
            ),
        )


async def log_action(
    *,
    proposal_id: str,
    user_id: str,
    operation_id: str,
    method: str,
    path: str,
    status_http: int | None,
    error_code: str | None,
    duration_ms: int,
) -> None:
    pool = await get_pool()
    async with pool.connection() as conn:
        await conn.execute(
            """INSERT INTO assistant_action_log
                 (proposal_id, user_id, operation_id, method, path, status_http, error_code, duration_ms)
               VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
            (
                proposal_id,
                user_id,
                operation_id,
                method,
                path,
                status_http,
                error_code,
                duration_ms,
            ),
        )


def args_hash(args: Any) -> str:
    return hashlib.sha256(
        json.dumps(args, ensure_ascii=False, sort_keys=True, default=str).encode("utf-8")
    ).hexdigest()[:32]
