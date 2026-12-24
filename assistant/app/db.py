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
            if int(usage["requests"]) + 1 > settings.daily_request_limit:
                raise QuotaError(
                    "QUOTA_EXCEEDED",
                    "Bạn đã dùng hết hạn mức trò chuyện hôm nay. Vui lòng thử lại ngày mai.",
                )
            if int(usage["input_tokens"]) + int(usage["output_tokens"]) >= settings.daily_token_limit:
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
            if total + reserve_in + reserve_out > settings.daily_token_limit:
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
    row = row or {"requests": 0, "input_tokens": 0, "output_tokens": 0, "blocked": 0}
    used_tokens = int(row["input_tokens"]) + int(row["output_tokens"])
    return {
        "day": day.isoformat(),
        "requests": int(row["requests"]),
        "requestLimit": settings.daily_request_limit,
        "tokens": used_tokens,
        "tokenLimit": settings.daily_token_limit,
        "blocked": int(row["blocked"]),
        "rateLimitPerMinute": settings.rate_limit_per_minute,
        "remainingRequests": max(0, settings.daily_request_limit - int(row["requests"])),
        "remainingTokens": max(0, settings.daily_token_limit - used_tokens),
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
