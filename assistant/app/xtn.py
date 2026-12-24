"""Thin server-side client for the XTN API.

The assistant is never given a service account: every call forwards the signed-in
user's XTN JWT so RBAC, ownership, field redaction, versioning and audit remain
enforced by the XTN backend.
"""
from __future__ import annotations

import hashlib
import time
from typing import Any

import httpx

from app.config import settings


class XtnError(Exception):
    def __init__(self, status: int, code: str, message: str, details: Any = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


class XtnClient:
    def __init__(self, base_url: str | None = None) -> None:
        self._base_url = (base_url or settings.xtn_api_base).rstrip("/")
        self._client = httpx.AsyncClient(
            base_url=self._base_url,
            timeout=httpx.Timeout(20.0, connect=5.0),
            limits=httpx.Limits(max_connections=100, max_keepalive_connections=20),
        )
        self._me_cache: dict[str, tuple[dict[str, Any], float]] = {}

    async def close(self) -> None:
        await self._client.aclose()

    @staticmethod
    def _headers(token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
        headers = {
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
        }
        if extra:
            headers.update(extra)
        return headers

    async def request(
        self,
        token: str,
        method: str,
        path: str,
        *,
        params: dict[str, Any] | None = None,
        json_body: Any = None,
        extra_headers: dict[str, str] | None = None,
    ) -> Any:
        if not path.startswith("/api/v1/"):
            raise XtnError(400, "POLICY", "Chỉ được gọi API XTN /api/v1")
        clean_params = {
            key: value
            for key, value in (params or {}).items()
            if value is not None and value != ""
        }
        try:
            response = await self._client.request(
                method.upper(),
                path,
                params=clean_params or None,
                json=json_body,
                headers=self._headers(token, extra_headers),
            )
        except httpx.HTTPError as exc:
            raise XtnError(
                503, "XTN_UNAVAILABLE", f"XTN API không phản hồi: {exc.__class__.__name__}"
            ) from exc

        try:
            data = response.json()
        except ValueError:
            data = None

        if response.status_code >= 400:
            if isinstance(data, dict):
                code = str(data.get("code") or "XTN_ERROR")
                message = str(data.get("message") or f"XTN API trả lỗi {response.status_code}")
            else:
                code = "XTN_ERROR"
                message = f"XTN API trả lỗi {response.status_code}"
            raise XtnError(response.status_code, code, message)
        return data

    async def get(
        self, token: str, path: str, params: dict[str, Any] | None = None
    ) -> Any:
        return await self.request(token, "GET", path, params=params)

    async def me(self, token: str, *, fresh: bool = False) -> dict[str, Any]:
        key = hashlib.sha256(token.encode("utf-8")).hexdigest()
        now = time.monotonic()
        cached = self._me_cache.get(key)
        if not fresh and cached and cached[1] > now:
            return cached[0]
        data = await self.get(token, "/api/v1/auth/me")
        if not isinstance(data, dict) or not data.get("id"):
            raise XtnError(401, "SESSION_EXPIRED", "Không xác minh được phiên XTN")
        if len(self._me_cache) > 500:
            self._me_cache = {k: v for k, v in self._me_cache.items() if v[1] > now}
        self._me_cache[key] = (data, now + 30.0)
        return data

    def invalidate_me(self, token: str) -> None:
        key = hashlib.sha256(token.encode("utf-8")).hexdigest()
        self._me_cache.pop(key, None)


xtn = XtnClient()
