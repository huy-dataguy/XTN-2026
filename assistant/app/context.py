"""Request-scoped identity/context. Never persisted in LangGraph checkpoints."""
from __future__ import annotations

from contextvars import ContextVar
from dataclasses import dataclass, field


@dataclass
class UsageCollector:
    input_tokens: int = 0
    output_tokens: int = 0

    def add(self, input_tokens: int, output_tokens: int) -> None:
        self.input_tokens += max(0, int(input_tokens))
        self.output_tokens += max(0, int(output_tokens))


@dataclass
class ToolContext:
    user_id: str
    name: str
    username: str
    role: str
    token: str
    request_id: str
    session_id: str
    collector: UsageCollector = field(default_factory=UsageCollector)


_tool_context: ContextVar[ToolContext | None] = ContextVar("xtn_tool_context", default=None)


def current_context() -> ToolContext:
    ctx = _tool_context.get()
    if ctx is None:
        raise RuntimeError("missing ToolContext")
    return ctx


def set_context(ctx: ToolContext):
    return _tool_context.set(ctx)


def reset_context(token) -> None:
    _tool_context.reset(token)
