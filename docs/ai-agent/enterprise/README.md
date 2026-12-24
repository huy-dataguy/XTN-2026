# XTN AI Assistant — bản enterprise (2026-12-24)

Dịch vụ assistant có kiểm soát, tích hợp thẳng vào `frontend/` và bao phủ toàn bộ
API nghiệp vụ XTN bằng cơ chế **capability catalog + generic tool**, không viết
tay từng tool.

## Bộ tài liệu

| Tài liệu | Nội dung |
|---|---|
| [01-phan-tich.md](01-phan-tich.md) | Phân tích sâu XTN, hạn chế cách cũ, vì sao tool-per-endpoint không scale |
| [02-nghien-cuu.md](02-nghien-cuu.md) | Research mô hình doanh nghiệp (registry, governed loop, OWASP, quota, HITL) và quyết định áp dụng |
| [03-kien-truc.md](03-kien-truc.md) | Kiến trúc chi tiết, luồng request, tool model, proposal, DB, frontend, scale |
| [04-bao-mat.md](04-bao-mat.md) | Threat model + biện pháp chống lạm dụng model free, prompt injection, RBAC, replay, quota |
| [05-ma-tran-chuc-nang.md](05-ma-tran-chuc-nang.md) | Ma trận bao phủ 64 operation / toàn bộ màn hình, loại trừ có chủ đích |
| [06-trien-khai-van-hanh.md](06-trien-khai-van-hanh.md) | Cấu hình, deploy, observability, tuning quota, rollout, xử lý sự cố |
| [07-bang-chung.md](07-bang-chung.md) | Bằng chứng kiểm chứng local (test, real LLM, Playwright) |

## Code chính

- `assistant/` — FastAPI + LangGraph + PostgreSQL riêng (cổng 8300):
  - `app/catalog.py` + `contracts/xtn-capabilities.json` (64 operation)
  - `app/tools.py` — 6 tool cố định (5 nghiệp vụ + `search_xtn_handbook`)
  - `app/knowledge.py` + `knowledge/xtn-2027.json` — kho tri thức chiến dịch XTN 2027
    (nguồn, ưu tiên, mâu thuẫn, retrieval token+bigram tiếng Việt không dấu)
  - `app/scope.py` — scope guard chống dùng model ngoài mục đích
  - `app/db.py` — quota reserve/reconcile, proposals, sessions, audit
  - `app/graph.py` — agent loop, streaming, cắt context tool cũ
  - `app/actions.py` — thực thi proposal sau khi người dùng xác nhận
  - `tests/` — 62 test
- `frontend/src/assistant/` — panel chat custom, markdown an toàn, thẻ proposal,
  modal xác nhận, lịch sử phiên, hạn mức, UI điều khiển tab/form.
- `frontend/src/features/orders.tsx` — bridge mở tab/tìm kiếm/form đơn điền sẵn.

## Kết quả định lượng nhanh

| Hạng mục | Kết quả |
|---|---|
| Endpoint backend được bao phủ | 64 operation + 11 loại trừ có lý do; test drift so với route Express thật |
| Tool cố định LLM thấy | 6 (5 nghiệp vụ + handbook; không tăng khi thêm API) |
| Bundle frontend chính | 298 KB (gzip 94 KB) |
| Test backend assistant | 62/62 pass |
| Test frontend | typecheck, lint, build pass |
| Kiểm chứng LLM thật | scope refuse; đọc sản phẩm/đơn; đề xuất + xác nhận tạo task & tạo đơn; RBAC member; Playwright admin/member, mobile 390px, không lỗi console |

Trạng thái: đã build + kiểm chứng local; **chưa deploy production, chưa commit**.
