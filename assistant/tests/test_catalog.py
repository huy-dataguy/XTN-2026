from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

from app.catalog import CatalogError, catalog, shrink_json

BACKEND_DIR = Path(__file__).resolve().parents[2] / "backend"
CONTRACT_PATH = Path(__file__).resolve().parents[1] / "contracts" / "xtn-capabilities.json"


def _raw_contract() -> dict:
    return json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))


def test_catalog_covers_all_xtn_routes():
    """Contract drift guard: every backend route is catalogued or explicitly excluded."""
    script = """
const { routes } = require('./src/http/routes');
const r = routes({features:{gifts:true}});
const out=[];
function walk(stack){for(const l of stack){if(l.route){for(const m of Object.keys(l.route.methods).filter(m=>l.route.methods[m]))out.push({method:m.toUpperCase(),path:'/api/v1'+l.route.path});}else if(l.handle&&l.handle.stack)walk(l.handle.stack);}}
walk(r.stack);console.log(JSON.stringify(out));
"""
    result = subprocess.run(
        ["node", "-e", script], cwd=BACKEND_DIR, capture_output=True, text=True, check=True
    )
    routes = json.loads(result.stdout)
    covered = {(op["method"], op["path"]) for op in catalog.operations.values()}
    excluded = {(item["method"], item["path"]) for item in _raw_contract()["excluded"]}
    missing = [route for route in routes if (route["method"], route["path"]) not in covered | excluded]
    assert missing == [], f"Backend routes missing from capability contract: {missing}"


def test_contract_has_no_credential_or_auth_operations():
    ids = set(catalog.operations)
    assert "orders.create" in ids
    for forbidden in (
        "users.create",
        "users.password",
        "auth.login",
        "auth.register",
        "auth.impersonate",
    ):
        assert forbidden not in ids
    excluded_paths = {item["path"] for item in _raw_contract()["excluded"]}
    assert "/api/v1/users/:id/password" in excluded_paths
    assert "/api/v1/auth/impersonate/:id" in excluded_paths
    assert "password" not in json.dumps(
        [op for op in _raw_contract()["operations"]]
    ).lower().replace("password field excluded", "")


def test_all_read_operations_are_get_and_all_writes_need_confirmation():
    for op in catalog.operations.values():
        if op["kind"] == "read":
            assert op["method"] == "GET", op["operationId"]
            assert op["body"] is None
        else:
            assert op["method"] in ("POST", "PUT", "PATCH", "DELETE"), op["operationId"]
            assert op.get("body") is not None, op["operationId"]
            assert op.get("confirmation"), op["operationId"]


def test_role_filtering_hides_admin_operations_from_member():
    admin_ids = {item["operationId"] for item in catalog.search("thống kê đơn hàng", "ADMIN", limit=20)}
    member_ids = {item["operationId"] for item in catalog.search("thống kê đơn hàng", "DISTRIBUTOR", limit=20)}
    assert "orders.statistics" in admin_ids
    assert "orders.statistics" not in member_ids
    with pytest.raises(CatalogError) as exc:
        catalog.get("orders.statistics", "DISTRIBUTOR")
    assert exc.value.code == "FORBIDDEN"
    assert catalog.get("orders.create", "DISTRIBUTOR").title
    with pytest.raises(CatalogError):
        catalog.get("orders.create", "ADMIN")


def test_search_finds_vietnamese_intents_without_diacritics():
    cases = {
        "don chua duyet": "orders.list",
        "duyet don": "orders.setStatus",
        "khoa tuan": "weeks.lock",
        "ton kho": "inventory.get",
        "thong ke thieu": "orders.statistics",
        "qua tang kem": "gifts.list",
        "thu chi": "cash.summary",
        "cong viec": "tasks.list",
        "bang xep hang": "analytics.fundraising",
        "san pham": "products.list",
        "kpi": "kpi.get",
    }
    for query, expected in cases.items():
        results = catalog.search(query, "ADMIN", limit=8)
        ids = [item["operationId"] for item in results]
        assert expected in ids[:5], f"{query} -> {ids}"


def test_validation_rejects_bad_ids_unknown_fields_and_bad_dates():
    op = catalog.get("orders.get", "DISTRIBUTOR")
    with pytest.raises(CatalogError) as exc:
        catalog.validate(op, path_params={"id": "../../etc/passwd"})
    assert exc.value.code == "VALIDATION"
    with pytest.raises(CatalogError):
        catalog.validate(op, path_params={"id": "a" * 24, "extra": "x"})
    weeks = catalog.get("weeks.lock", "ADMIN")
    with pytest.raises(CatalogError):
        catalog.validate(weeks, path_params={"id": "a" * 24}, body={"locked": "yes", "version": 1})
    with pytest.raises(CatalogError):
        catalog.validate(weeks, path_params={"id": "a" * 24}, body={"locked": True})
    with pytest.raises(CatalogError):
        catalog.validate(weeks, path_params={"id": "a" * 24}, body={"locked": True, "version": 1, "evil": 1})


def test_validation_coerces_query_strings_and_validates_dates():
    op = catalog.get("orders.list", "ADMIN")
    validated = catalog.validate(op, query={"limit": "20", "includeReceived": "true", "stage": "pending"})
    assert validated["query"]["limit"] == 20
    assert validated["query"]["includeReceived"] is True
    wire = catalog.wire_query(validated["query"])
    assert wire == {"limit": "20", "includeReceived": "true", "stage": "pending"}
    with pytest.raises(CatalogError):
        catalog.validate(op, query={"limit": 999})
    with pytest.raises(CatalogError):
        catalog.validate(op, query={"orderWeekFrom": "2026-12-08", "orderWeekTo": "2026-12-14"})
    with pytest.raises(CatalogError):
        catalog.validate(op, query={"orderWeekFrom": "2026-02-31", "orderWeekTo": "2026-12-14"})


def test_build_path_uses_only_catalog_templates_without_traversal():
    op = catalog.get("orders.get", "DISTRIBUTOR")
    assert catalog.build_path(op, {"id": "a" * 24}) == f"/api/v1/orders/{'a' * 24}"
    lock = catalog.get("weeks.lock", "ADMIN")
    assert catalog.build_path(lock, {"id": "b" * 24}) == f"/api/v1/order-weeks/{'b' * 24}/lock"
    with pytest.raises(CatalogError):
        catalog.build_path(op, {"id": "abc/../def"})
    assert catalog.get("config.get", "DISTRIBUTOR").path == "/api/v1/public/config"


def test_read_operation_rejects_body_and_free_form_url():
    op = catalog.get("orders.list", "ADMIN")
    with pytest.raises(CatalogError) as exc:
        catalog.validate(op, body={"x": 1})
    assert exc.value.code == "VALIDATION"
    with pytest.raises(CatalogError) as exc:
        catalog.validate(op, query={"url": "http://evil.example"})
    assert exc.value.code == "VALIDATION"
    with pytest.raises(CatalogError):
        catalog.get("http://evil.example/steal")


def test_shrink_json_caps_arrays_and_bytes():
    big = {"items": [{"id": i, "text": "x" * 500} for i in range(100)]}
    shrunk, meta = shrink_json(big, max_items=5, max_bytes=16000)
    assert meta["truncated"] is True
    assert len(shrunk["items"]) <= 5
    assert meta["truncatedArrays"]


def test_catalog_version_is_present_and_operations_unique():
    raw = _raw_contract()
    assert raw["version"]
    ids = [op["operationId"] for op in raw["operations"]]
    assert len(ids) == len(set(ids))
    assert len(ids) >= 60
