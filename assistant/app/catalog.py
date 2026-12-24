"""Capability registry loaded from the versioned XTN capability contract.

Design goal: the assistant exposes a FIXED, tiny tool surface (5 tools) while
the number of XTN endpoints can grow to hundreds. Every endpoint is described
as data in `contracts/xtn-capabilities.json`; handlers validate arguments
against JSON Schema, enforce role access and build URLs from templates — the
model never provides a free-form URL.
"""
from __future__ import annotations

import json
import re
import unicodedata
from statistics import mean
from typing import Any
from urllib.parse import quote

from jsonschema import Draft202012Validator, ValidationError

from app.config import settings


class CatalogError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def normalize_text(value: str) -> str:
    text = unicodedata.normalize("NFD", value or "")
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = text.replace("đ", "d").replace("Đ", "D").lower()
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


TOKEN_RE = re.compile(r"[a-z0-9]+")


def _tokens(value: str) -> list[str]:
    return TOKEN_RE.findall(normalize_text(value))


def _coerce(value: Any, schema: dict[str, Any]) -> Any:
    """Coerce loose model output for query/path values to JSON Schema types."""
    if not isinstance(schema, dict):
        return value
    nullable = schema.get("nullable")
    if value is None and nullable:
        return None
    types = schema.get("type")
    if isinstance(types, list):
        return value
    if types == "integer" and isinstance(value, str):
        try:
            return int(value.strip())
        except ValueError:
            return value
    if types == "number" and isinstance(value, str):
        try:
            return float(value.strip())
        except ValueError:
            return value
    if types == "boolean" and isinstance(value, str):
        lower = value.strip().lower()
        if lower in ("true", "1", "yes"):
            return True
        if lower in ("false", "0", "no"):
            return False
    return value


def _custom_format_checks(schema: dict[str, Any], value: Any, *, label: str) -> None:
    from datetime import date, datetime

    if not isinstance(schema, dict):
        return
    marker = schema.get("x-format")
    if marker == "week" and isinstance(value, str):
        try:
            parsed = date.fromisoformat(value)
        except ValueError as exc:
            raise CatalogError("VALIDATION", f"{label} không phải ngày hợp lệ") from exc
        if parsed.weekday() != 0:
            raise CatalogError("VALIDATION", f"{label} phải là ngày Thứ Hai (YYYY-MM-DD)")
    elif marker == "date" and isinstance(value, str):
        try:
            date.fromisoformat(value)
        except ValueError as exc:
            raise CatalogError("VALIDATION", f"{label} không phải ngày hợp lệ") from exc
    elif schema.get("format") == "date-time" and isinstance(value, str):
        try:
            parsed_dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError as exc:
            raise CatalogError("VALIDATION", f"{label} không phải thời gian ISO 8601 hợp lệ") from exc
        if parsed_dt.tzinfo is None:
            raise CatalogError("VALIDATION", f"{label} phải có múi giờ (offset)")
    if isinstance(value, dict):
        for key, item in value.items():
            sub = (schema.get("properties") or {}).get(key)
            if isinstance(sub, dict):
                _custom_format_checks(sub, item, label=f"{label}.{key}")
    if isinstance(value, list) and isinstance(schema.get("items"), dict):
        for index, item in enumerate(value):
            _custom_format_checks(schema["items"], item, label=f"{label}[{index}]")


def _validate(schema: dict[str, Any] | None, value: Any, *, label: str, coerce: bool = False) -> Any:
    if schema is None:
        if value not in (None, {}):
            raise CatalogError("VALIDATION", f"Không nhận tham số {label}")
        return {}
    candidate = value if value is not None else {}
    if coerce and isinstance(candidate, dict):
        props = schema.get("properties", {})
        candidate = {
            key: _coerce(item, props.get(key, {})) for key, item in candidate.items()
        }
    validator = Draft202012Validator(schema)
    errors = sorted(validator.iter_errors(candidate), key=lambda err: list(err.path))
    if errors:
        first: ValidationError = errors[0]
        path = ".".join(str(part) for part in first.path) or label
        raise CatalogError("VALIDATION", f"Tham số không hợp lệ ({path}): {first.message}")
    _custom_format_checks(schema, candidate, label=label)
    return candidate


def _wire(value: Any) -> Any:
    """Convert validated query values to how Express/Zod expects them in URLs."""
    if value is None:
        return None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, list):
        return [_wire(item) for item in value]
    return value


def _empty_schema() -> dict[str, Any]:
    return {"type": "object", "properties": {}, "additionalProperties": False}


class Operation(dict):
    """Plain dict subclass with convenient validated accessors."""

    @property
    def id(self) -> str:
        return str(self["operationId"])

    @property
    def kind(self) -> str:
        return str(self["kind"])

    @property
    def method(self) -> str:
        return str(self["method"]).upper()

    @property
    def path(self) -> str:
        return str(self["path"])

    @property
    def access(self) -> str:
        return str(self["access"])

    @property
    def title(self) -> str:
        return str(self["title"])

    @property
    def domain(self) -> str:
        return str(self["domain"])


class Catalog:
    def __init__(self, path: str | None = None) -> None:
        raw = json.loads(open(path or settings.catalog_path, encoding="utf-8").read())
        self.version = raw.get("version", "unknown")
        self.operations: dict[str, Operation] = {
            item["operationId"]: Operation(item) for item in raw.get("operations", [])
        }
        if not self.operations:
            raise CatalogError("CATALOG_EMPTY", "Catalog không có operation nào")
        self._index: dict[str, list[str]] = {}
        self._doc: dict[str, str] = {}
        for op_id, op in self.operations.items():
            doc = " ".join(
                [
                    op.title,
                    op.get("summary", ""),
                    op.get("notes", ""),
                    op.get("domain", ""),
                    op.path,
                    " ".join(op.get("terms") or []),
                    " ".join(prop.get("description", "") for prop in (op.get("query") or {}).get("properties", {}).values()),
                ]
            )
            self._doc[op_id] = doc
            self._index[op_id] = _tokens(doc)

    # ---------- access ----------
    @staticmethod
    def can_use(op: Operation, role: str) -> bool:
        access = op.access
        if access == "admin":
            return role == "ADMIN"
        if access == "member":
            return role == "DISTRIBUTOR"
        return role in ("ADMIN", "DISTRIBUTOR")

    @staticmethod
    def access_label(access: str) -> str:
        return {"admin": "ADMIN", "member": "DISTRIBUTOR", "authenticated": "Mọi tài khoản XTN"}.get(
            access, access
        )

    def get(self, op_id: str, role: str | None = None) -> Operation:
        op = self.operations.get(op_id)
        if not op:
            raise CatalogError("UNKNOWN_OPERATION", f"Không có chức năng {op_id}")
        if role is not None and not self.can_use(op, role):
            # Do not reveal admin-only details to a member.
            raise CatalogError("FORBIDDEN", "Vai trò hiện tại không được phép dùng chức năng này")
        return op

    # ---------- discovery ----------
    def search(
        self,
        query: str = "",
        role: str = "DISTRIBUTOR",
        *,
        kind: str | None = None,
        domain: str | None = None,
        limit: int = 8,
    ) -> list[dict[str, Any]]:
        q_tokens = _tokens(query)
        q_norm = normalize_text(query)
        scored: list[tuple[float, Operation]] = []
        for op_id, op in self.operations.items():
            if not self.can_use(op, role):
                continue
            if kind and op.kind != kind:
                continue
            if domain and op.domain != domain:
                continue
            score = 0.0
            if not q_tokens:
                score = 1.0
            else:
                doc_tokens = set(self._index[op_id])
                title_tokens = set(_tokens(op.title))
                term_tokens = set(_tokens(" ".join(op.get("terms") or [])))
                overlap = sum(1 for token in q_tokens if token in doc_tokens)
                score += overlap / max(1, len(q_tokens))
                score += 1.2 * sum(1 for token in q_tokens if token in title_tokens) / max(1, len(q_tokens))
                score += 1.0 * sum(1 for token in q_tokens if token in term_tokens) / max(1, len(q_tokens))
                if q_norm and q_norm in normalize_text(self._doc[op_id]):
                    score += 1.5
                if normalize_text(op.domain) in q_tokens:
                    score += 0.6
                if normalize_text(op.title) == q_norm:
                    score += 3.0
            scored.append((score, op))
        scored.sort(key=lambda pair: (-pair[0], pair[1].id))
        top = scored[: max(1, min(limit, 20))]
        min_score = 0.0
        if q_tokens and len(top) > 1:
            scores = [score for score, _ in top]
            # Drop weak tail results when the query clearly matches a subset.
            cutoff = max(0.15, mean(scores) * 0.25)
            top = [pair for pair in top if pair[0] >= cutoff or pair[0] >= 1.5]
        if q_tokens:
            with_signal = [pair for pair in top if pair[0] > 0.05]
            if with_signal:
                top = with_signal
        return [self.brief(op) for _, op in top if _ >= min_score]

    @staticmethod
    def brief(op: Operation) -> dict[str, Any]:
        required: list[str] = []
        for key in ("pathParams", "query", "body"):
            schema = op.get(key) or {}
            for name in schema.get("required", []):
                required.append(f"{key}.{name}" if key != "pathParams" else f"path.{name}")
        return {
            "operationId": op.id,
            "kind": op.kind,
            "method": op.method,
            "path": op.path,
            "title": op.title,
            "summary": op.get("summary", ""),
            "domain": op.domain,
            "access": op.access,
            "required": required,
            "destructive": bool(op.get("destructive", False)),
            "notes": op.get("notes", ""),
        }

    @staticmethod
    def describe(op: Operation) -> dict[str, Any]:
        data = Catalog.brief(op)
        data.update(
            {
                "pathParamsSchema": op.get("pathParams") or _empty_schema(),
                "querySchema": op.get("query") or _empty_schema(),
                "bodySchema": op.get("body") or _empty_schema(),
                "returns": op.get("returns", ""),
                "confirmation": op.get("confirmation", ""),
            }
        )
        return data

    # ---------- validation / path building ----------
    def validate(
        self,
        op: Operation,
        *,
        path_params: dict[str, Any] | None = None,
        query: dict[str, Any] | None = None,
        body: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if op.kind == "read":
            if body not in (None, {}):
                raise CatalogError("VALIDATION", "Thao tác đọc không nhận body")
            if op.method != "GET":
                raise CatalogError("POLICY", "Chỉ cho phép đọc bằng GET")
        return {
            "path": _validate(op.get("pathParams"), path_params, label="pathParams", coerce=True),
            "query": _validate(op.get("query"), query, label="query", coerce=True),
            "body": _validate(op.get("body"), body, label="body") if op.kind == "write" else {},
        }

    def build_path(self, op: Operation, path_params: dict[str, Any]) -> str:
        template = op.path
        pattern = re.compile(r"\{([^}]+)\}|:([A-Za-z_][A-Za-z0-9_]*)")
        names = [first or second for first, second in pattern.findall(template)]
        if set(names) != set(path_params.keys()):
            raise CatalogError("VALIDATION", "Thiếu hoặc thừa tham số đường dẫn")
        for name in names:
            value = str(path_params[name])
            if not re.fullmatch(r"[A-Za-z0-9_-]+", value):
                raise CatalogError("VALIDATION", "Giá trị đường dẫn không hợp lệ")

        def replace(match: re.Match[str]) -> str:
            name = match.group(1) or match.group(2)
            return quote(str(path_params[name]), safe="")

        filled = pattern.sub(replace, template)
        if not filled.startswith("/api/v1/") or ".." in filled or "?" in filled or "#" in filled:
            raise CatalogError("POLICY", "Đường dẫn ngoài phạm vi XTN API")
        return filled

    @staticmethod
    def wire_query(validated_query: dict[str, Any] | None) -> dict[str, Any]:
        result: dict[str, Any] = {}
        for key, value in (validated_query or {}).items():
            wired = _wire(value)
            if wired is not None and wired != "":
                result[key] = wired
        return result


def shrink_json(data: Any, *, max_items: int, max_bytes: int) -> tuple[Any, dict[str, Any]]:
    """Cap tool output so a single endpoint cannot flood the model context."""
    truncated = False
    arrays_truncated: list[str] = []

    def walk(value: Any, path: str) -> Any:
        nonlocal truncated
        if isinstance(value, dict):
            return {key: walk(item, f"{path}.{key}" if path else key) for key, item in value.items()}
        if isinstance(value, list):
            if len(value) > max_items:
                truncated = True
                arrays_truncated.append(path or "root")
                value = value[:max_items]
            return [walk(item, f"{path}[]") for item in value]
        if isinstance(value, str) and len(value) > 4000:
            truncated = True
            return value[:4000] + "…"
        return value

    result = walk(data, "")
    meta: dict[str, Any] = {"truncated": truncated}
    if arrays_truncated:
        meta["truncatedArrays"] = arrays_truncated[:10]
    encoded = json.dumps(result, ensure_ascii=False, default=str)
    if len(encoded.encode("utf-8")) > max_bytes:
        # Keep metadata while cutting the largest arrays again until it fits.
        shrunk = result
        for _ in range(4):
            head = json.dumps(shrunk, ensure_ascii=False, default=str)
            if len(head.encode("utf-8")) <= max_bytes:
                break
            if isinstance(shrunk, dict):
                changed = False
                for key, value in list(shrunk.items()):
                    if isinstance(value, list) and len(value) > 1:
                        shrunk[key] = value[: max(1, len(value) // 2)]
                        changed = True
                    elif isinstance(value, list):
                        shrunk[key] = []
                        changed = True
                if not changed:
                    break
            else:
                break
        result = shrunk
        meta["truncated"] = True
        meta["byteCapped"] = True
    return result, meta


catalog = Catalog()
