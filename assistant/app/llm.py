"""LLM gateway: the ONLY place that talks to the model provider.

Controls enforced here for every model call:
  - provider key/base URL live server-side only (never returned to clients)
  - token reservation & reconciliation against the per-user daily budget
  - bounded output tokens and wall-clock timeout
  - no external tools/web search/memory; the model only sees the fixed XTN tools
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Any

from langchain_core.messages import BaseMessage
from langchain_openai import ChatOpenAI

from app import db
from app.config import settings
from app.context import ToolContext


def message_text(content: Any) -> str:
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        parts: list[str] = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict) and block.get("type") == "text":
                parts.append(str(block.get("text") or ""))
        return "".join(parts)
    return "" if content is None else str(content)


def estimate_tokens(text: str) -> int:
    # Vietnamese text is roughly 1 token per 2-2.5 characters; keep it conservative.
    return max(1, math.ceil(len(text) / 2.5))


def estimate_messages_tokens(messages: list[BaseMessage], tools: list[Any] | None = None) -> int:
    total = 0
    for message in messages:
        text = message_text(getattr(message, "content", ""))
        tool_calls = getattr(message, "tool_calls", None) or []
        if tool_calls:
            text += json.dumps(tool_calls, ensure_ascii=False, default=str)
        total += estimate_tokens(text) + 8
    for tool in tools or []:
        schema: Any = {}
        try:
            schema = tool.args_schema.model_json_schema() if tool.args_schema else {}
        except Exception:
            schema = {}
        blob = json.dumps(
            {
                "name": getattr(tool, "name", ""),
                "description": getattr(tool, "description", ""),
                "schema": schema,
            },
            ensure_ascii=False,
            default=str,
        )
        total += estimate_tokens(blob) + 12
    return total


@dataclass
class TokenReservation:
    input_estimate: int
    output_reserve: int


class LlmGateway:
    """Thin wrapper around ChatOpenAI with quota reservation and safe defaults."""

    def __init__(self) -> None:
        self._models: dict[str, ChatOpenAI] = {}

    def _model(
        self,
        *,
        kind: str = "agent",
        max_tokens: int | None = None,
        temperature: float | None = None,
    ) -> ChatOpenAI:
        key = f"{kind}:{max_tokens}:{temperature}"
        if key in self._models:
            return self._models[key]
        headers: dict[str, str] = {}
        if settings.opencode_session_id:
            headers["x-opencode-session"] = settings.opencode_session_id
        kwargs: dict[str, Any] = {
            "model": settings.openai_model,
            "api_key": settings.openai_api_key or "missing-key",
            "temperature": settings.llm_temperature if temperature is None else temperature,
            "max_tokens": max_tokens if max_tokens is not None else settings.llm_max_tokens,
            "timeout": settings.llm_timeout_seconds,
            "stream_usage": True,
        }
        if settings.openai_base_url:
            kwargs["base_url"] = settings.openai_base_url
        if headers:
            kwargs["default_headers"] = headers
        model = ChatOpenAI(**kwargs)
        self._models[key] = model
        return model

    def agent_model(self) -> ChatOpenAI:
        return self._model(kind="agent")

    def classifier_model(self) -> ChatOpenAI:
        return self._model(
            kind="classifier",
            max_tokens=settings.scope_classifier_max_tokens,
            temperature=0.0,
        )

    def reset(self) -> None:
        """Drop cached models (used by tests after changing settings)."""
        self._models = {}

    async def reserve(
        self,
        ctx: ToolContext,
        messages: list[BaseMessage],
        tools: list[Any] | None = None,
        *,
        output_reserve: int | None = None,
    ) -> TokenReservation:
        input_estimate = estimate_messages_tokens(messages, tools)
        reserve_out = settings.llm_max_tokens if output_reserve is None else output_reserve
        await db.reserve_tokens(ctx.user_id, input_estimate, reserve_out)
        return TokenReservation(input_estimate=input_estimate, output_reserve=reserve_out)

    @staticmethod
    def usage_from_response(
        response: Any,
        *,
        reservation: TokenReservation,
        fallback_output_text: str = "",
        fallback_input_text: str = "",
    ) -> tuple[int, int]:
        usage = getattr(response, "usage_metadata", None) or {}
        input_tokens = int(usage.get("input_tokens") or 0)
        output_tokens = int(usage.get("output_tokens") or 0)
        if input_tokens <= 0:
            input_tokens = (
                estimate_tokens(fallback_input_text) if fallback_input_text else reservation.input_estimate
            )
        if output_tokens <= 0:
            output_tokens = estimate_tokens(fallback_output_text)
        return input_tokens, output_tokens

    async def reconcile(
        self,
        ctx: ToolContext,
        reservation: TokenReservation,
        *,
        input_tokens: int,
        output_tokens: int,
    ) -> None:
        await db.reconcile_tokens(
            ctx.user_id,
            input_estimate=reservation.input_estimate,
            output_estimate=reservation.output_reserve,
            actual_input=max(0, int(input_tokens)),
            actual_output=max(0, int(output_tokens)),
        )
        ctx.collector.add(max(0, int(input_tokens)), max(0, int(output_tokens)))


gateway = LlmGateway()
