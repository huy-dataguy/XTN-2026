#!/usr/bin/env python3
"""Build the XTN capability contract consumed by the AI assistant.

The contract is the single source of truth for what the assistant may ask the
XTN API to do. It is intentionally explicit: regeneration is a reviewed change,
and `tests/test_catalog.py` checks it against the Express route table so drift
is caught before deployment.

Usage: python scripts/build_catalog.py
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "contracts" / "xtn-capabilities.json"

ID = {"type": "string", "pattern": "^[a-fA-F0-9]{24}$", "description": "ID 24 ký tự hex"}
DATE = {"type": "string", "pattern": "^\\d{4}-\\d{2}-\\d{2}$", "x-format": "date"}
WEEK = {
    "type": "string",
    "pattern": "^\\d{4}-\\d{2}-\\d{2}$",
    "x-format": "week",
    "description": "Ngày thứ Hai (YYYY-MM-DD), đại diện tuần/kỳ",
}
DATETIME = {"type": "string", "format": "date-time", "description": "ISO 8601 có offset múi giờ"}
MONEY = {"type": "integer", "minimum": 0, "maximum": 1000000000000}
QTY = {"type": "integer", "minimum": 0, "maximum": 1000000}
POS_QTY = {"type": "integer", "minimum": 1, "maximum": 1000000}
TEXT = {"type": "string", "minLength": 1, "maxLength": 200}
VERSION = {"type": "integer", "minimum": 0}


def obj(props: dict[str, Any], required: list[str] | None = None) -> dict[str, Any]:
    schema: dict[str, Any] = {
        "type": "object",
        "properties": props,
        "additionalProperties": False,
    }
    if required:
        schema["required"] = required
    return schema


def page(query: dict[str, Any] | None = None, required: list[str] | None = None) -> dict[str, Any]:
    props: dict[str, Any] = {
        "limit": {"type": "integer", "minimum": 1, "maximum": 200, "default": 50},
        "offset": {"type": "integer", "minimum": 0, "maximum": 100000, "default": 0},
    }
    props.update(query or {})
    return obj(props, required)


def path_id(extra: dict[str, Any] | None = None, name: str = "id") -> dict[str, Any]:
    props = {name: ID}
    props.update(extra or {})
    return obj(props, [name])


def item_line() -> dict[str, Any]:
    return obj({"productId": ID, "quantity": POS_QTY}, ["productId", "quantity"])


def order_items_body() -> dict[str, Any]:
    return {"type": "array", "minItems": 1, "maxItems": 100, "items": item_line()}


def receipt_items() -> dict[str, Any]:
    return {"type": "array", "minItems": 1, "maxItems": 100, "items": item_line()}


def op(
    operation_id: str,
    method: str,
    path: str,
    title: str,
    domain: str,
    access: str,
    summary: str,
    *,
    kind: str | None = None,
    path_params: dict[str, Any] | None = None,
    query: dict[str, Any] | None = None,
    body: dict[str, Any] | None = None,
    terms: list[str] | None = None,
    notes: str = "",
    destructive: bool = False,
    confirmation: str | None = None,
    returns: str = "",
) -> dict[str, Any]:
    inferred_kind = kind or ("read" if method == "GET" else "write")
    entry: dict[str, Any] = {
        "operationId": operation_id,
        "method": method,
        "path": path,
        "title": title,
        "summary": summary,
        "domain": domain,
        "kind": inferred_kind,
        "access": access,
        "pathParams": path_params,
        "query": query,
        "body": body,
        "terms": terms or [],
        "notes": notes,
        "returns": returns,
    }
    if inferred_kind == "write":
        entry["destructive"] = destructive
        entry["confirmation"] = confirmation or (
            "Hành động này thay đổi dữ liệu XTN thật. Hệ thống chỉ tạo đề xuất; "
            "người dùng phải bấm xác nhận trong giao diện."
        )
    return entry


ORDERS = "orders"
OPS: list[dict[str, Any]] = [
    # ---------------- Reads: weeks / products / orders ----------------
    op(
        "weeks.list", "GET", "/api/v1/order-weeks", "Xem cấu hình tuần đặt hàng", "weeks",
        "authenticated",
        "Liệt kê các tuần đặt hàng đã cấu hình kèm ngày bắt đầu/kết thúc và trạng thái khóa/mở/mở lại.",
        terms=["tuần đặt hàng", "lịch tuần", "tuần đang mở", "tuần khóa", "mở lại tuần"],
        returns="Danh sách tuần: id, weekNumber, startDate, endDate, locked, autoLocked, reopened.",
    ),
    op(
        "weeks.logs", "GET", "/api/v1/order-weeks/logs", "Lịch sử khóa/mở tuần và thay đổi đơn", "weeks",
        "admin",
        "Xem lịch sử khóa/mở lại tuần đặt hàng và mọi thay đổi đơn hàng trong tuần.",
        query=page(
            {
                "weekId": {**ID, "description": "Lọc theo tuần đặt hàng"},
            }
        ),
        terms=["lịch sử tuần", "log khóa tuần", "lịch sử thay đổi đơn"],
    ),
    op(
        "products.list", "GET", "/api/v1/products", "Danh sách sản phẩm", "products", "authenticated",
        "Liệt kê sản phẩm kèm giá bán, giá vốn (nếu API trả theo quyền), tồn kho và trạng thái cấp. "
        "Dùng productId ở đây để tạo đề xuất đơn hàng.",
        query=page(), terms=["sản phẩm", "mặt hàng", "bảng giá", "tồn kho sản phẩm", "giá bán"],
        returns="items[] gồm id, name, price, unitCost (admin), onHand, reserved, active, category.",
    ),
    op(
        "products.deleted", "GET", "/api/v1/products/deleted", "Sản phẩm đã xóa", "products", "admin",
        "Liệt kê sản phẩm đã xóa mềm để xem lại/khôi phục.",
        query=page(), terms=["sản phẩm đã xóa", "thùng rác sản phẩm"],
    ),
    op(
        "products.history", "GET", "/api/v1/products/:id/history", "Lịch sử phiên bản sản phẩm", "products",
        "admin",
        "Xem các phiên bản thay đổi của một sản phẩm (tạo, sửa, điều chỉnh tồn, xóa/khôi phục).",
        path_params=path_id(), terms=["lịch sử sản phẩm", "phiên bản sản phẩm"],
    ),
    op(
        "orders.list", "GET", "/api/v1/orders", "Danh sách đơn cấp hàng", ORDERS, "authenticated",
        "Liệt kê đơn cấp hàng (thành viên chỉ thấy đơn của mình; quản trị thấy toàn bộ). Hỗ trợ lọc "
        "theo stage vận hành, tuần đặt hàng, khoảng ngày tạo, tên khách và đơn đã nhận đủ.",
        query=page(
            {
                "from": {**DATE, "description": "Từ ngày tạo đơn (YYYY-MM-DD)"},
                "to": {**DATE, "description": "Đến ngày tạo đơn (YYYY-MM-DD, đi cùng from)"},
                "orderWeekFrom": {**WEEK, "description": "Tuần đặt hàng bắt đầu (startDate của tuần)"},
                "orderWeekTo": {**WEEK, "description": "Tuần đặt hàng kết thúc (đi cùng orderWeekFrom)"},
                "stage": {
                    "type": "string",
                    "enum": ["pending", "preparing", "delivering"],
                    "description": "pending=Chưa duyệt; preparing=Đang chuẩn bị hàng; delivering=Đang giao",
                },
                "search": {"type": "string", "minLength": 1, "maxLength": 100},
                "includeReceived": {"type": "boolean", "description": "Bao gồm đơn đã nhận đủ (lịch sử)"},
            }
        ),
        terms=["đơn hàng", "đơn cấp hàng", "chưa duyệt", "đang giao", "chưa nhận", "đã nhận", "tìm khách"],
        returns="items[] đơn kèm memberName, status, totalAmount, receivedAmount, items, orderWeekNumber.",
    ),
    op(
        "orders.archived", "GET", "/api/v1/orders/archived", "Đơn đã ẩn", ORDERS, "admin",
        "Liệt kê đơn đã bị ẩn/xóa mềm (đơn đã hủy hoặc bị từ chối).",
        query=page(), terms=["đơn đã xóa", "đơn đã ẩn", "khôi phục đơn"],
    ),
    op(
        "orders.statistics", "GET", "/api/v1/orders/statistics", "Thống kê đơn theo tuần", ORDERS, "admin",
        "Thống kê tổng hợp đơn theo từng tuần: tổng hợp đơn, chưa đặt, chưa nhận, KPI từng thành viên, "
        "quà tặng kèm. Bắt buộc from/to là ngày Thứ Hai của tuần.",
        query=obj(
            {
                "from": {**WEEK, "description": "Tuần bắt đầu"},
                "to": {**WEEK, "description": "Tuần kết thúc"},
                "createdFrom": {**DATE, "description": "Lọc theo ngày tạo từ (tùy chọn)"},
                "createdTo": {**DATE, "description": "Lọc theo ngày tạo đến (đi cùng createdFrom)"},
            },
            ["from", "to"],
        ),
        terms=["thống kê đơn", "chưa đặt hàng", "chưa nhận hàng", "chưa đạt KPI", "tổng hợp đơn", "quà tặng kèm"],
        notes="Chỉ gọi from/to là ngày thứ Hai. Để biết tuần hiện tại, gọi weeks.list trước.",
        returns="weeks[] (orders, members, quantity, amount, notOrderedMembers, unreceivedOrders, kpiChecks, gifts), totals, kpiRangeChecks.",
    ),
    op(
        "orders.receiptLogs", "GET", "/api/v1/orders/receipt-logs", "Lịch sử sửa xác nhận nhận hàng", ORDERS,
        "admin",
        "Lịch sử các lần sửa xác nhận nhận hàng, chốt nhận thiếu và hoàn tác đợt nhận.",
        query=page(), terms=["lịch sử sửa xác nhận", "log nhận hàng"],
    ),
    op(
        "orders.get", "GET", "/api/v1/orders/:id", "Chi tiết một đơn hàng", ORDERS, "authenticated",
        "Xem chi tiết đơn hàng theo id (chỉ chủ đơn hoặc quản trị). Trả về version cần cho các thao tác sửa.",
        path_params=path_id(), terms=["chi tiết đơn", "đơn của tôi", "trạng thái đơn"],
    ),
    op(
        "orders.receipts", "GET", "/api/v1/orders/:id/receipts", "Các đợt nhận hàng của đơn", ORDERS,
        "authenticated",
        "Liệt kê các đợt nhận hàng đã ghi nhận cho một đơn.",
        path_params=path_id(), terms=["đợt nhận hàng", "lịch sử nhận hàng"],
    ),
    op(
        "inventory.get", "GET", "/api/v1/inventory", "Tồn kho và giá trị kho", "inventory",
        "authenticated",
        "Xem tồn kho hiện tại, hàng đang giữ, giá trị kho. Quản trị xem toàn bộ; thành viên chỉ dữ liệu "
        "được API cho phép (ẩn giá vốn/lãi nếu không đủ quyền).",
        query=obj(
            {
                "memberId": {**ID, "description": "Chỉ quản trị được xem kho của thành viên khác"},
            }
        ),
        terms=["tồn kho", "kho hàng", "giá trị kho", "hàng giữ chỗ"],
    ),
    op(
        "analytics.fundraising", "GET", "/api/v1/analytics/fundraising", "Thống kê thi đua gây quỹ", "analytics",
        "authenticated",
        "Xem doanh thu, KPI, bảng xếp hạng ban/cá nhân theo khoảng tuần hoặc khoảng ngày. API tự bỏ "
        "trường lãi/cost với tài khoản không phải quản trị.",
        query=obj(
            {
                "from": {**WEEK, "description": "Tuần bắt đầu (tùy chọn, mặc định tuần cấu hình đầu)"},
                "to": {**WEEK, "description": "Tuần kết thúc (bắt buộc đi cùng from)"},
                "fromDate": {**DATE, "description": "Từ ngày YYYY-MM-DD (đi cùng toDate)"},
                "toDate": {**DATE, "description": "Đến ngày YYYY-MM-DD (đi cùng fromDate)"},
            }
        ),
        terms=["thi đua", "bảng xếp hạng", "doanh thu", "gây quỹ", "thành tích", "KPI", "ban dẫn đầu"],
        returns="totals, groups[], members[] (rank, revenue, kpiAmount, sold, targetRevenue, achievement, contribution nếu admin), asOfRecordedAt.",
    ),
    op(
        "analytics.weekly", "GET", "/api/v1/analytics/weekly", "Analytics theo tuần", "analytics",
        "authenticated",
        "Xem analytics tuần: doanh thu, KPI, tổng hợp thành viên. Non-admin không nhận cost/profit.",
        query=obj(
            {
                "from": {**WEEK, "description": "Tuần bắt đầu"},
                "to": {**WEEK, "description": "Tuần kết thúc"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 200, "default": 50},
                "offset": {"type": "integer", "minimum": 0, "maximum": 100000, "default": 0},
            },
            ["from", "to"],
        ),
        terms=["analytics tuần", "doanh thu tuần", "tổng hợp tuần", "memberTotals"],
    ),
    op(
        "kpi.get", "GET", "/api/v1/kpi", "Cấu hình KPI", "kpi", "authenticated",
        "Xem cấu hình KPI theo giai đoạn (phases) và KPI theo tuần.",
        query=obj(
            {
                "from": {**WEEK, "description": "Tuần bắt đầu (tùy chọn)"},
                "to": {**WEEK, "description": "Tuần kết thúc (tùy chọn)"},
            }
        ),
        terms=["KPI", "mục tiêu", "chỉ tiêu", "giai đoạn KPI"],
    ),
    # ---------------- Reads: admin governance ----------------
    op(
        "users.list", "GET", "/api/v1/users", "Danh sách tài khoản/đội ngũ", "team", "admin",
        "Liệt kê tài khoản/đội ngũ kèm tên, username, vai trò, ban/nhóm và trạng thái hoạt động.",
        query=page(), terms=["đội ngũ", "thành viên", "tài khoản", "nhân sự", "ban", "nhóm"],
    ),
    op(
        "tasks.list", "GET", "/api/v1/tasks", "Danh sách công việc", "tasks", "admin",
        "Liệt kê công việc hỗ trợ kèm người phụ trách, ưu tiên, trạng thái, hạn.",
        query=page(), terms=["công việc", "task", "phân công", "việc cần làm"],
    ),
    op(
        "tags.list", "GET", "/api/v1/tags", "Danh sách nhãn giao dịch", "finance", "admin",
        "Liệt kê nhãn/phân loại dùng cho giao dịch thu chi.",
        query=page({"includeInactive": {"type": "boolean", "description": "Bao gồm nhãn ngừng hoạt động"}}),
        terms=["nhãn", "tag giao dịch"],
    ),
    op(
        "groups.list", "GET", "/api/v1/groups", "Danh sách ban/nhóm", "team", "admin",
        "Liệt kê các ban/nhóm thành viên.",
        query=page(), terms=["ban", "nhóm", "phòng ban"],
    ),
    op(
        "cash.summary", "GET", "/api/v1/cash/summary", "Tổng quan thu chi", "finance", "admin",
        "Tổng hợp tổng thu, tổng chi, dòng tiền ròng (có thể lọc theo nhãn).",
        query=obj({"tagId": {**ID, "description": "Lọc theo nhãn giao dịch"}}),
        terms=["thu chi", "dòng tiền", "số dư", "tổng thu", "tổng chi"],
    ),
    op(
        "statements.list", "GET", "/api/v1/statements", "Danh sách giao dịch thu chi", "finance", "admin",
        "Liệt kê giao dịch thu/chi kèm ngày, loại, số tiền, đối tác, mã tham chiếu, trạng thái.",
        query=page({"tagId": {**ID, "description": "Lọc theo nhãn"}}),
        terms=["giao dịch", "thu chi", "phiếu thu", "phiếu chi", "hóa đơn"],
    ),
    op(
        "audit.list", "GET", "/api/v1/audit", "Lịch sử audit", "audit", "admin",
        "Liệt kê sự kiện audit hệ thống (ai làm gì, đối tượng nào) mới nhất trước.",
        query=page(), terms=["audit", "lịch sử hệ thống", "nhật ký hoạt động"],
    ),
    op(
        "gifts.list", "GET", "/api/v1/gift-items", "Danh mục quà tặng kèm", "gifts", "authenticated",
        "Liệt kê quà tặng kèm trong danh mục (nếu tính năng quà tặng kèm đang bật).",
        query=obj(
            {
                "includeInactive": {"type": "boolean", "description": "Quản trị: gồm quà đã ngừng"},
                "includeDeleted": {"type": "boolean", "description": "Quản trị: gồm quà đã xóa"},
            }
        ),
        terms=["quà tặng kèm", "quà", "gift"],
    ),
    op(
        "migration.status", "GET", "/api/v1/migration/status", "Trạng thái dữ liệu legacy", "system", "admin",
        "Đếm dữ liệu legacy cần chuyển đổi (sản phẩm/đơn/báo cáo cũ).",
        query=obj({}), terms=["migration", "dữ liệu cũ"],
    ),
    op(
        "config.get", "GET", "/api/v1/public/config", "Cấu hình công khai", "system", "authenticated",
        "Xem cờ tính năng công khai của hệ thống (ví dụ quà tặng kèm, hiệu ứng Noel bật/tắt).",
        query=obj({}), terms=["cấu hình", "feature flag", "bật tắt tính năng"],
    ),
    op(
        "settings.features", "GET", "/api/v1/settings/features", "Cấu hình tính năng giao diện", "system", "admin",
        "Xem trạng thái bật/tắt các tính năng giao diện dùng chung (ví dụ hiệu ứng Giáng sinh Noel) và phiên bản cấu hình.",
        query=obj({}), terms=["cấu hình tính năng", "hiệu ứng noel", "giáng sinh", "bật tắt noel"],
    ),
    # ---------------- Writes: products / inventory ----------------
    op(
        "products.create", "POST", "/api/v1/products", "Tạo sản phẩm", "products", "admin",
        "Tạo sản phẩm mới trong kho.",
        body=obj(
            {
                "name": TEXT,
                "price": MONEY,
                "unitCost": {**MONEY, "nullable": True},
                "openingStock": QTY,
                "category": {"type": "string", "maxLength": 100},
                "image": {"type": "string", "maxLength": 1000, "pattern": "^(https?://.*)?$"},
            },
            ["name", "price", "openingStock"],
        ),
        terms=["thêm sản phẩm", "tạo sản phẩm"],
    ),
    op(
        "products.update", "PUT", "/api/v1/products/:id", "Sửa sản phẩm", "products", "admin",
        "Cập nhật tên, giá, giá vốn, danh mục, ảnh hoặc trạng thái cấp của sản phẩm.",
        path_params=path_id(),
        body=obj(
            {
                "name": TEXT,
                "price": MONEY,
                "unitCost": {**MONEY, "nullable": True},
                "category": {"type": "string", "maxLength": 100},
                "image": {"type": "string", "maxLength": 1000, "pattern": "^(https?://.*)?$"},
                "active": {"type": "boolean"},
            }
        ),
        terms=["sửa sản phẩm", "đổi giá", "ngừng cấp sản phẩm"],
    ),
    op(
        "products.delete", "DELETE", "/api/v1/products/:id", "Xóa sản phẩm", "products", "admin",
        "Xóa mềm sản phẩm (có thể khôi phục). Cần version hiện tại; sản phẩm còn tồn có thể cần xuất hủy tồn.",
        path_params=path_id(),
        body=obj(
            {
                "reason": TEXT,
                "version": VERSION,
                "writeOffStock": {"type": "boolean", "default": False},
            },
            ["reason", "version"],
        ),
        terms=["xóa sản phẩm", "bỏ sản phẩm"], destructive=True,
    ),
    op(
        "products.restore", "POST", "/api/v1/products/:id/restore", "Khôi phục sản phẩm", "products", "admin",
        "Khôi phục sản phẩm đã xóa mềm.",
        path_params=path_id(),
        body=obj({"reason": TEXT, "version": VERSION}, ["version"]),
        terms=["khôi phục sản phẩm"],
    ),
    op(
        "products.adjust", "POST", "/api/v1/products/:id/adjust", "Điều chỉnh tồn kho", "products", "admin",
        "Tăng/giảm tồn kho thủ công kèm lý do (delta khác 0).",
        path_params=path_id(),
        body=obj(
            {
                "delta": {"type": "integer", "minimum": -1000000, "maximum": 1000000},
                "reason": TEXT,
            },
            ["delta", "reason"],
        ),
        notes="delta không được bằng 0.",
        terms=["điều chỉnh tồn", "cộng tồn", "trừ tồn", "kiểm kê"],
    ),
    op(
        "products.activity", "POST", "/api/v1/products/:id/activity", "Ghi nhận hàng hư/tặng", "products", "admin",
        "Ghi nhận hàng hỏng hoặc hàng tặng (tốt/hư) khỏi kho kèm lý do.",
        path_params=path_id(),
        body=obj(
            {
                "damaged": {**QTY, "default": 0},
                "giftGood": {**QTY, "default": 0},
                "giftDamaged": {**QTY, "default": 0},
                "reason": TEXT,
            },
            ["reason"],
        ),
        notes="Tổng damaged + giftGood + giftDamaged phải lớn hơn 0.",
        terms=["hàng hư", "hàng hỏng", "hàng tặng", "xuất hủy"],
    ),
    # ---------------- Writes: orders ----------------
    op(
        "orders.create", "POST", "/api/v1/orders", "Tạo yêu cầu cấp hàng", ORDERS, "member",
        "Tạo yêu cầu cấp hàng cho thành viên (DISTRIBUTOR). Hệ thống dựng bản đề xuất có bảng giá/ Tạm tính "
        "và mở form điền sẵn; đơn chỉ được tạo khi thành viên bấm gửi/xác nhận.",
        body=obj(
            {
                "orderWeekId": {**ID, "description": "ID tuần đặt hàng đang mở (bỏ trống để tự chọn tuần mở gần nhất)"},
                "items": {
                    "type": "array",
                    "maxItems": 100,
                    "description": "Sản phẩm trong đơn; có thể là [] nếu đơn chỉ gồm quà tặng kèm",
                    "items": item_line(),
                },
                "gifts": {
                    "type": "array",
                    "maxItems": 100,
                    "items": obj(
                        {
                            "giftItemId": {**ID, "nullable": True},
                            "giftName": TEXT,
                            "quantity": POS_QTY,
                        },
                        ["quantity"],
                    ),
                },
            },
            ["items"],
        ),
        terms=["đặt hàng", "tạo đơn", "yêu cầu cấp hàng", "đặt sản phẩm", "mua hàng", "quà tặng kèm"],
        notes="Chỉ thành viên (DISTRIBUTOR) được tạo. productId phải lấy từ products.list; "
        "orderWeekId lấy từ weeks.list. Quà tặng kèm: lấy giftItemId thật từ gifts.list rồi truyền "
        "gifts=[{giftItemId, quantity}] (hoặc giftName cho quà tự tạo); đơn có thể chỉ gồm quà "
        "(items=[]). Không tự bịa ID/giá.",
    ),
    op(
        "orders.update", "PUT", "/api/v1/orders/:id", "Sửa yêu cầu cấp hàng", ORDERS, "authenticated",
        "Sửa danh sách sản phẩm/quà/tuần của đơn đang chờ duyệt (cần version hiện tại).",
        path_params=path_id(),
        body=obj(
            {
                "items": order_items_body(),
                "gifts": {"type": "array", "maxItems": 100, "items": {"type": "object"}},
                "version": VERSION,
                "orderWeekId": ID,
            },
            ["items", "version"],
        ),
        notes="Chỉ đơn PENDING và đúng chủ đơn; XTN kiểm tra điều kiện cuối cùng.",
        terms=["sửa đơn", "đổi số lượng", "cập nhật đơn"],
    ),
    op(
        "orders.delete", "DELETE", "/api/v1/orders/:id", "Ẩn/xóa đơn bị hủy hoặc từ chối", ORDERS, "admin",
        "Ẩn mềm đơn đã hủy/bị từ chối (có thể khôi phục). Cần lý do.",
        path_params=path_id(),
        body=obj({"reason": TEXT}, ["reason"]),
        terms=["xóa đơn", "ẩn đơn", "dọn đơn"], destructive=True,
    ),
    op(
        "orders.restore", "POST", "/api/v1/orders/:id/restore", "Khôi phục đơn đã ẩn", ORDERS, "admin",
        "Khôi phục đơn đã bị ẩn/xóa mềm.",
        path_params=path_id(),
        body=obj({"reason": TEXT}),
        terms=["khôi phục đơn"],
    ),
    op(
        "orders.setStatus", "PUT", "/api/v1/orders/:id/status", "Duyệt / từ chối / hủy đơn", ORDERS,
        "authenticated",
        "Đổi trạng thái đơn: quản trị duyệt (APPROVED) hoặc từ chối (REJECTED); chủ đơn/quản trị hủy "
        "(CANCELLED). Cần version hiện tại.",
        path_params=path_id(),
        body=obj(
            {
                "status": {"type": "string", "enum": ["APPROVED", "REJECTED", "CANCELLED"]},
                "version": VERSION,
            },
            ["status", "version"],
        ),
        notes="Duyệt/từ chối chỉ quản trị; thành viên chỉ được hủy đơn của mình. XTN từ chối nếu sai.",
        terms=["duyệt đơn", "từ chối đơn", "hủy đơn", "approve", "reject"],
    ),
    op(
        "orders.setPacking", "PUT", "/api/v1/orders/:id/packing", "Đóng gói xong / bỏ đóng gói", ORDERS, "admin",
        "Đánh dấu đơn đã duyệt đã đóng gói xong hoặc bỏ đóng gói. Cần version hiện tại.",
        path_params=path_id(),
        body=obj({"packed": {"type": "boolean"}, "version": VERSION}, ["packed", "version"]),
        terms=["đóng gói", "packing", "bỏ đóng gói"],
    ),
    op(
        "orders.receive", "POST", "/api/v1/orders/:id/receipts", "Xác nhận nhận hàng", ORDERS,
        "authenticated",
        "Ghi nhận một đợt nhận hàng cho đơn đã duyệt (nhận đủ hoặc một phần). Cần danh sách sản phẩm thực "
        "nhận, version hiện tại và thời điểm hiệu lực.",
        path_params=path_id(),
        body=obj(
            {
                "items": receipt_items(),
                "version": VERSION,
                "effectiveAt": DATETIME,
            },
            ["items", "version", "effectiveAt"],
        ),
        notes="effectiveAt không được ở tương lai.",
        terms=["nhận hàng", "xác nhận nhận hàng", "nhận một phần"],
    ),
    op(
        "orders.receipts.adjust", "POST", "/api/v1/orders/:id/receipts/adjustments", "Sửa xác nhận nhận hàng", ORDERS,
        "authenticated",
        "Sửa số lượng thực nhận lũy kế của từng sản phẩm (kể cả bấm nhầm xác nhận đủ), tùy chọn chốt nhận thiếu.",
        path_params=path_id(),
        body=obj(
            {
                "items": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 100,
                    "items": obj(
                        {"productId": ID, "receivedQuantity": QTY},
                        ["productId", "receivedQuantity"],
                    ),
                },
                "version": VERSION,
                "reason": TEXT,
                "closeShort": {"type": "boolean", "default": False},
                "effectiveAt": DATETIME,
            },
            ["items", "version", "reason"],
        ),
        terms=["sửa xác nhận", "sửa nhận hàng", "chốt nhận thiếu"],
    ),
    op(
        "orders.shortClose", "POST", "/api/v1/orders/:id/short-close", "Chốt nhận thiếu", ORDERS,
        "authenticated",
        "Chốt đơn nhận thiếu (không nhận bù), giải phóng phần hàng giữ chỗ còn thiếu. Cần version và lý do.",
        path_params=path_id(),
        body=obj({"version": VERSION, "reason": TEXT}, ["version", "reason"]),
        terms=["chốt nhận thiếu", "nhận thiếu", "không nhận bù"],
    ),
    op(
        "orders.receipts.correct", "POST", "/api/v1/orders/:id/receipts/corrections", "Hoàn tác đợt nhận hàng", ORDERS,
        "authenticated",
        "Hoàn tác một hoặc nhiều đợt nhận đã bấm nhầm. Cần receiptIds, version, lý do.",
        path_params=path_id(),
        body=obj(
            {
                "receiptIds": {"type": "array", "minItems": 1, "maxItems": 100, "items": ID},
                "version": VERSION,
                "reason": TEXT,
            },
            ["receiptIds", "version", "reason"],
        ),
        terms=["hoàn tác nhận hàng", "sửa đợt nhận", "bấm nhầm"],
    ),
    # ---------------- Writes: weeks / KPI / periods ----------------
    op(
        "weeks.create", "POST", "/api/v1/order-weeks", "Thêm tuần đặt hàng", "weeks", "admin",
        "Tạo một tuần đặt hàng mới (thứ Hai–Chủ nhật, không chồng lấn).",
        body=obj(
            {
                "weekNumber": {"type": "integer", "minimum": 1, "maximum": 999},
                "startDate": WEEK,
                "endDate": {**DATE, "description": "Chủ nhật cùng tuần"},
                "reason": TEXT,
            },
            ["weekNumber", "startDate", "endDate"],
        ),
        terms=["thêm tuần", "tạo tuần đặt hàng"],
    ),
    op(
        "weeks.update", "PATCH", "/api/v1/order-weeks/:id", "Sửa tuần đặt hàng", "weeks", "admin",
        "Cập nhật số tuần/ngày bắt đầu/kết thúc của tuần đặt hàng. Cần version.",
        path_params=path_id(),
        body=obj(
            {
                "version": VERSION,
                "weekNumber": {"type": "integer", "minimum": 1, "maximum": 999},
                "startDate": WEEK,
                "endDate": DATE,
                "reason": TEXT,
            },
            ["version"],
        ),
        terms=["sửa tuần", "đổi ngày tuần"],
    ),
    op(
        "weeks.lock", "POST", "/api/v1/order-weeks/:id/lock", "Khóa / mở lại tuần đặt hàng", "weeks", "admin",
        "Khóa tuần hoặc mở lại tuần đã kết thúc (locked=false). Cần version.",
        path_params=path_id(),
        body=obj({"locked": {"type": "boolean"}, "version": VERSION, "reason": TEXT}, ["locked", "version"]),
        terms=["khóa tuần", "mở lại tuần", "mở khóa tuần"],
    ),
    op(
        "weeks.delete", "DELETE", "/api/v1/order-weeks/:id", "Xóa tuần đặt hàng", "weeks", "admin",
        "Xóa tuần đặt hàng chưa có đơn nào.",
        path_params=path_id(),
        body=obj({"version": VERSION, "reason": TEXT}, ["version"]),
        terms=["xóa tuần"], destructive=True,
    ),
    op(
        "kpi.createPhase", "POST", "/api/v1/kpi/phases", "Thêm giai đoạn KPI", "kpi", "admin",
        "Tạo giai đoạn cấu hình KPI với mục tiêu doanh thu tuần.",
        body=obj(
            {
                "startPeriod": WEEK,
                "endPeriod": WEEK,
                "weeklyTarget": MONEY,
                "reason": TEXT,
            },
            ["startPeriod", "endPeriod", "weeklyTarget", "reason"],
        ),
        terms=["thêm KPI", "cấu hình KPI", "mục tiêu KPI"],
    ),
    op(
        "kpi.updatePhase", "PATCH", "/api/v1/kpi/phases/:id", "Sửa giai đoạn KPI", "kpi", "admin",
        "Cập nhật giai đoạn KPI. Cần version.",
        path_params=path_id(),
        body=obj(
            {
                "version": VERSION,
                "startPeriod": WEEK,
                "endPeriod": WEEK,
                "weeklyTarget": MONEY,
                "reason": TEXT,
            },
            ["version", "reason"],
        ),
        terms=["sửa KPI", "đổi mục tiêu KPI"],
    ),
    op(
        "periods.configureMember", "POST", "/api/v1/periods/member", "Cấu hình KPI/kỳ cho thành viên", "kpi", "admin",
        "Đặt mục tiêu doanh thu riêng hoặc gia hạn cho một thành viên trong kỳ.",
        body=obj(
            {
                "memberId": ID,
                "periodId": WEEK,
                "targetRevenue": {**MONEY, "nullable": True},
                "extensionUntil": DATETIME,
                "reason": TEXT,
            },
            ["memberId", "periodId", "reason"],
        ),
        terms=["mục tiêu riêng", "mục tiêu thành viên", "gia hạn thành viên"],
    ),
    op(
        "periods.close", "POST", "/api/v1/periods/close", "Chốt kỳ", "kpi", "admin",
        "Đóng/chốt kỳ theo ngày bắt đầu tuần.",
        body=obj({"periodId": WEEK, "reason": TEXT}, ["periodId", "reason"]),
        terms=["chốt kỳ", "đóng kỳ"],
    ),
    op(
        "periods.reopen", "POST", "/api/v1/periods/reopen", "Mở lại kỳ", "kpi", "admin",
        "Mở lại kỳ đã chốt kèm lý do.",
        body=obj({"periodId": WEEK, "reason": TEXT}, ["periodId", "reason"]),
        terms=["mở lại kỳ", "mở chốt kỳ"],
    ),
    # ---------------- Writes: gifts ----------------
    op(
        "gifts.create", "POST", "/api/v1/gift-items", "Tạo quà tặng kèm", "gifts", "authenticated",
        "Thêm quà tặng kèm vào danh mục (chỉ khi tính năng quà tặng kèm đang bật).",
        body=obj({"name": TEXT}, ["name"]),
        terms=["thêm quà", "tạo quà tặng kèm"],
    ),
    op(
        "gifts.update", "PUT", "/api/v1/gift-items/:id", "Sửa quà tặng kèm", "gifts", "admin",
        "Cập nhật tên hoặc trạng thái hoạt động của quà tặng kèm. Cần version.",
        path_params=path_id(),
        body=obj({"name": TEXT, "active": {"type": "boolean"}, "version": VERSION}, ["version"]),
        notes="Cần ít nhất name hoặc active.",
        terms=["sửa quà", "ngừng quà"],
    ),
    op(
        "gifts.delete", "DELETE", "/api/v1/gift-items/:id", "Xóa quà tặng kèm", "gifts", "admin",
        "Xóa mềm quà tặng kèm khỏi danh mục. Cần version.",
        path_params=path_id(),
        body=obj({"version": VERSION, "reason": TEXT}, ["version"]),
        terms=["xóa quà"], destructive=True,
    ),
    op(
        "gifts.restore", "POST", "/api/v1/gift-items/:id/restore", "Khôi phục quà tặng kèm", "gifts", "admin",
        "Khôi phục quà tặng kèm đã xóa mềm. Cần version.",
        path_params=path_id(),
        body=obj({"version": VERSION, "reason": TEXT}, ["version"]),
        terms=["khôi phục quà"],
    ),
    # ---------------- Writes: system feature settings ----------------
    op(
        "settings.noel.update", "PUT", "/api/v1/settings/noel", "Bật/tắt hiệu ứng Noel", "system", "admin",
        "Bật hoặc tắt hiệu ứng Giáng sinh (tuyết rơi, dây đèn) cho toàn bộ giao diện. Cần version hiện tại.",
        body=obj({"enabled": {"type": "boolean"}, "version": VERSION}, ["enabled", "version"]),
        terms=["bật noel", "tắt noel", "hiệu ứng giáng sinh", "tuyết rơi"],
    ),
    # ---------------- Writes: team / tasks / tags / groups ----------------
    op(
        "users.update", "PUT", "/api/v1/users/:id", "Sửa tài khoản/đội ngũ", "team", "admin",
        "Cập nhật tên, ban/nhóm hoặc khóa/mở tài khoản (chỉ ADMIN).",
        path_params=path_id(),
        body=obj(
            {
                "name": TEXT,
                "group": {"type": "string", "maxLength": 100},
                "active": {"type": "boolean"},
            }
        ),
        notes="Không dùng cho mật khẩu/tạo tài khoản — việc đó phải làm thủ công trong UI.",
        terms=["sửa tài khoản", "đổi tên thành viên", "khóa tài khoản", "mở tài khoản", "đổi ban"],
    ),
    op(
        "users.delete", "DELETE", "/api/v1/users/:id", "Xóa tài khoản", "team", "admin",
        "Xóa tài khoản (tombstone nếu đã có giao dịch) kèm lý do.",
        path_params=path_id(),
        body=obj({"reason": TEXT}, ["reason"]),
        terms=["xóa tài khoản", "xóa thành viên"], destructive=True,
    ),
    op(
        "tasks.create", "POST", "/api/v1/tasks", "Tạo công việc", "tasks", "admin",
        "Tạo công việc hỗ trợ, có thể phân công cho một hoặc nhiều quản trị đang hoạt động.",
        body=obj(
            {
                "title": TEXT,
                "description": {"type": "string", "maxLength": 2000},
                "assigneeIds": {"type": "array", "maxItems": 50, "items": ID},
                "priority": {"type": "string", "enum": ["LOW", "MEDIUM", "HIGH"]},
                "status": {"type": "string", "enum": ["TODO", "IN_PROGRESS", "REVIEW", "DONE"]},
                "dueDate": {"type": "string", "format": "date-time", "nullable": True},
            },
            ["title"],
        ),
        terms=["tạo công việc", "giao việc", "thêm task"],
    ),
    op(
        "tasks.update", "PUT", "/api/v1/tasks/:id", "Cập nhật công việc", "tasks", "admin",
        "Đổi trạng thái, bật/tắt hoặc phân công người phụ trách công việc.",
        path_params=path_id(),
        body=obj(
            {
                "status": {"type": "string", "enum": ["TODO", "IN_PROGRESS", "REVIEW", "DONE"]},
                "active": {"type": "boolean"},
                "assigneeIds": {"type": "array", "maxItems": 50, "items": ID},
            }
        ),
        terms=["cập nhật công việc", "phân công", "đánh dấu xong"],
    ),
    op(
        "tags.create", "POST", "/api/v1/tags", "Tạo nhãn giao dịch", "finance", "admin",
        "Tạo nhãn phân loại cho giao dịch thu chi.",
        body=obj(
            {
                "name": TEXT,
                "color": {
                    "type": "string",
                    "enum": ["red", "blue", "green", "yellow", "purple", "gray", "orange", "teal"],
                },
            },
            ["name"],
        ),
        terms=["thêm nhãn", "tạo tag"],
    ),
    op(
        "tags.update", "PUT", "/api/v1/tags/:id", "Sửa nhãn giao dịch", "finance", "admin",
        "Đổi tên hoặc bật/tắt nhãn giao dịch.",
        path_params=path_id(),
        body=obj({"name": TEXT, "active": {"type": "boolean"}}),
        terms=["sửa nhãn"],
    ),
    op(
        "groups.create", "POST", "/api/v1/groups", "Tạo ban/nhóm", "team", "admin",
        "Tạo ban/nhóm thành viên mới kèm màu hiển thị.",
        body=obj(
            {
                "name": TEXT,
                "color": {
                    "type": "string",
                    "enum": ["red", "blue", "green", "yellow", "purple", "gray", "orange", "teal"],
                },
            },
            ["name"],
        ),
        terms=["thêm ban", "tạo nhóm"],
    ),
    op(
        "groups.update", "PUT", "/api/v1/groups/:id", "Sửa ban/nhóm", "team", "admin",
        "Đổi tên hoặc bật/tắt ban/nhóm.",
        path_params=path_id(),
        body=obj({"name": TEXT, "active": {"type": "boolean"}}),
        terms=["sửa ban", "đổi tên nhóm"],
    ),
    # ---------------- Writes: finance ----------------
    op(
        "statements.create", "POST", "/api/v1/statements", "Ghi nhận giao dịch thu/chi", "finance", "admin",
        "Tạo phiếu thu (IN) hoặc chi (OUT) với số tiền, đối tác, ngày giao dịch, mô tả, nhãn.",
        body=obj(
            {
                "transactionDate": DATETIME,
                "type": {"type": "string", "enum": ["IN", "OUT"]},
                "amount": {"type": "integer", "minimum": 1, "maximum": 1000000000000},
                "partnerName": TEXT,
                "description": {"type": "string", "maxLength": 2000},
                "reference": {"type": "string", "minLength": 1, "maxLength": 200},
                "tags": {"type": "array", "maxItems": 20, "items": ID},
            },
            ["transactionDate", "type", "amount", "partnerName"],
        ),
        notes="transactionDate không được ở tương lai.",
        terms=["ghi thu", "ghi chi", "thêm giao dịch", "phiếu thu", "phiếu chi"],
    ),
    op(
        "statements.void", "POST", "/api/v1/statements/:id/void", "Hủy giao dịch thu/chi", "finance", "admin",
        "Vô hiệu hóa một giao dịch thu chi kèm lý do.",
        path_params=path_id(),
        body=obj({"reason": TEXT}, ["reason"]),
        terms=["hủy giao dịch", "void giao dịch"], destructive=True,
    ),
]

EXCLUDED = [
    {"method": "POST", "path": "/api/v1/auth/login", "reason": "Luồng xác thực, không cho AI gọi"},
    {"method": "POST", "path": "/api/v1/auth/register", "reason": "Luồng xác thực, không cho AI gọi"},
    {"method": "POST", "path": "/api/v1/auth/logout", "reason": "Luồng xác thực, không cho AI gọi"},
    {"method": "GET", "path": "/api/v1/auth/me", "reason": "Định danh phiên, assistant tự dùng nội bộ"},
    {"method": "POST", "path": "/api/v1/auth/impersonate/:id", "reason": "Thao tác đặc quyền nguy hiểm"},
    {"method": "POST", "path": "/api/v1/users", "reason": "Tạo tài khoản kèm mật khẩu — không đưa qua LLM"},
    {"method": "PUT", "path": "/api/v1/users/:id/password", "reason": "Đổi mật khẩu — không đưa qua LLM"},
    {"method": "GET", "path": "/api/v1/public/order-weeks", "reason": "Bản công khai trùng weeks.list (đã có, yêu cầu đăng nhập)"},
    {"method": "GET", "path": "/api/v1/public/fundraising", "reason": "Bản công khai trùng analytics.fundraising"},
    {"method": "GET", "path": "/health/live", "reason": "Health check hạ tầng"},
    {"method": "GET", "path": "/health/ready", "reason": "Health check hạ tầng"},
]


def main() -> None:
    contract = {
        "version": "2026-12-24.2",
        "source": "backend routes (Express /api/v1)",
        "baseUrlEnv": "XTN_API_BASE",
        "auth": "Forward the signed-in user's XTN Bearer JWT on every call; XTN API is the final RBAC authority.",
        "principle": "Assistant never connects to the XTN business database and never calls write endpoints from the LLM loop.",
        "operations": OPS,
        "excluded": EXCLUDED,
    }
    ids = [item["operationId"] for item in OPS]
    assert len(ids) == len(set(ids)), "duplicate operationId"
    OUT.write_text(json.dumps(contract, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(OPS)} operations to {OUT}")


if __name__ == "__main__":
    main()
