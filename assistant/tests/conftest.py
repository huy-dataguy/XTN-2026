from __future__ import annotations

import os
from dataclasses import asdict

import pytest
import pytest_asyncio

TEST_DB = os.getenv(
    "TEST_DATABASE_URL",
    "postgresql://xtn:xtnlocal@127.0.0.1:55442/assistant_test",
)
os.environ["DATABASE_URL"] = TEST_DB
os.environ["SCOPE_GUARD_MODE"] = "rules"
os.environ["DAILY_REQUEST_LIMIT"] = "1000"
os.environ["DAILY_TOKEN_LIMIT"] = "10000000"
os.environ["RATE_LIMIT_PER_MINUTE"] = "100"

from app import db  # noqa: E402
from app.config import settings  # noqa: E402
from app.llm import gateway  # noqa: E402
from app.scope import scope_guard  # noqa: E402
from app.xtn import xtn  # noqa: E402


@pytest_asyncio.fixture(scope="session", autouse=True)
async def _schema():
    settings.database_url = TEST_DB
    await db.init_schema()
    yield
    await db.close_pool()


@pytest_asyncio.fixture(autouse=True)
async def _clean_state():
    snapshot = asdict(settings)
    pool = await db.get_pool()
    async with pool.connection() as conn:
        await conn.execute(
            """TRUNCATE assistant_message, assistant_proposal, assistant_session,
                        assistant_usage_daily, assistant_usage_event, assistant_tool_log,
                        assistant_action_log, assistant_presence, assistant_user_quota
                        RESTART IDENTITY"""
        )
    xtn._me_cache.clear()
    gateway.reset()
    scope_guard._cache.clear()
    yield
    for key, value in snapshot.items():
        setattr(settings, key, value)
    xtn._me_cache.clear()
    gateway.reset()
    scope_guard._cache.clear()
