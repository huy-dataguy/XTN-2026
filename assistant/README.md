# XTN Assistant (governed agent service)

Dịch vụ AI chính thức cho XTN: FastAPI + LangGraph + PostgreSQL riêng, expose
capability catalog của XTN API qua **6 tool cố định** thay vì viết tool cho từng
endpoint. LLM không bao giờ ghi dữ liệu XTN trực tiếp; mọi thao tác ghi đi qua
proposal và người dùng xác nhận trong UI. Tool thứ 6 `search_xtn_handbook` tra cứu
kho tri thức tĩnh chiến dịch Xuân Tình Nguyện 2027 (có nguồn, ưu tiên nguồn, ghi
chú mâu thuẫn giữa tài liệu).

- Tài liệu phân tích/kiến trúc/bảo mật: [`docs/ai-agent/enterprise/`](../docs/ai-agent/enterprise/README.md)
- Frontend: [`frontend/src/assistant/`](../frontend/src/assistant/)

## 1. Kiến trúc ngắn gọn

```text
Browser (XTN React)
  └─ Assistant panel ── Bearer XTN JWT ──► FastAPI /api/v1/assistant/*
                                              │
                                              ├─ Scope guard (rules + LLM classifier)
                                              ├─ Quota service (per-user/min + daily tokens)
                                              ├─ LangGraph: chat ⇄ tool loop (6 tools)
                                              │     ├─ search_capabilities / describe_capability
                                              │     ├─ read_xtn (chỉ GET trong catalog)
                                              │     ├─ propose_xtn_action (chỉ tạo proposal)
                                              │     ├─ ui_control (điều hướng UI an toàn)
                                              │     └─ search_xtn_handbook (tài liệu XTN 2027)
                                              ├─ Assistant PostgreSQL (chat, proposals, usage, audit)
                                              └─ XTN API (forward JWT user, source of truth)
```

6 tool:
`search_capabilities`, `describe_capability`, `read_xtn`, `propose_xtn_action`,
`ui_control`, `search_xtn_handbook`. Thêm endpoint XTN = cập nhật
[`contracts/xtn-capabilities.json`](contracts/xtn-capabilities.json) (script
`scripts/build_catalog.py`), không viết thêm tool/handler.

## 1.1 Kho tri thức chiến dịch XTN 2027

- File: [`knowledge/xtn-2027.json`](knowledge/xtn-2027.json) — biên tập từ 2 Google
  Docs (biên bản Họp chiến sĩ lần 2, ghi chú nháp 5 tuần) và bài đăng tuyển chiến sĩ.
- Mỗi mục có `sources` (label/url/priority), `conflict` (nếu tài liệu mâu thuẫn),
  `keywords` tiếng Việt (không dấu vẫn khớp); retrieval local bằng token + bigram,
  không embeddings, không gọi mạng.
- Ưu tiên nguồn: `priority` 1 = biên bản Họp chiến sĩ lần 2 (chính thức, mới nhất),
  2 = ghi chú nháp, 3 = bài đăng. Khi mâu thuẫn (ví dụ KPI tuần 1), tool trả cả
  `conflict`, prompt yêu cầu trợ lý nêu rõ khác biệt và ưu tiên biên bản lần 2.
- Cập nhật tài liệu: sửa JSON (thêm/sửa `entries`, giữ `id` ổn định) rồi chạy test
  `test_knowledge.py`. Có thể đổi đường dẫn bằng env `KNOWLEDGE_PATH`.
- Kho tri thức chỉ là tài liệu tĩnh; số liệu vận hành thực tế (đơn, tồn kho, KPI
  thực nhận...) vẫn đọc qua `read_xtn`.

## 2. Chạy local

Yêu cầu: Python 3.12+, PostgreSQL riêng cho assistant (không dùng chung DB XTN),
XTN API local/test và một key LLM đặt ở server.

```bash
cd assistant
cp .env.example .env   # điền DATABASE_URL, XTN_API_BASE, OPENAI_*
uv sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8300
```

Frontend (Vite):

```bash
cd frontend
npm install
VITE_API_BASE_URL=http://127.0.0.1:5000/api/v1 \
VITE_ASSISTANT_URL=http://127.0.0.1:8300 \
npm run dev -- --port 5180
```

Biến môi trường chính (xem `.env.example`):
- `DATABASE_URL`: DB **riêng** của assistant (bảng `assistant_*` + checkpointer).
- `XTN_API_BASE`: XTN API; mọi call forward JWT người dùng, không dùng service token.
- `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`, `OPENCODE_SESSION_ID`: chỉ ở server.
- `ALLOWED_ORIGINS` / `REQUIRE_ORIGIN`: CORS và chặn request không đến từ web XTN.
- `SCOPE_GUARD_MODE`: `hybrid` (mặc định: rules + LLM classifier), `rules`, `llm`, `off`.
- `RATE_LIMIT_PER_MINUTE`, `DAILY_REQUEST_LIMIT`, `DAILY_TOKEN_LIMIT`,
  `MAX_MESSAGE_CHARS`, `LLM_MAX_TOKENS`, `LLM_MAX_TOOL_ROUNDS`, `PROPOSAL_TTL_MINUTES`.
- `KNOWLEDGE_PATH` (tùy chọn): đường dẫn corpus JSON chiến dịch, mặc định
  `assistant/knowledge/xtn-2027.json`.

## 3. API cho frontend

Mọi route dưới `/api/v1/assistant` yêu cầu `Authorization: Bearer <XTN JWT>`:

| Method | Path | Mô tả |
|---|---|---|
| POST | `/sessions` | Tạo phiên chat thuộc user |
| GET | `/sessions` | Danh sách phiên của chính user |
| DELETE | `/sessions/{id}` | Xóa mềm phiên + checkpoint/messages/proposals |
| GET | `/sessions/{id}/messages` | Lịch sử tin nhắn + proposal đính kèm |
| POST | `/chat/stream` | SSE: `meta`, `token`, `step`, `proposal`, `ui`, `done`, `error` |
| GET | `/bootstrap` | Gộp usage + sessions cho panel (1 round-trip) |
| POST | `/presence` | Heartbeat panel, trả số người đang chat (cửa sổ 30 giây) |
| GET | `/usage` | Hạn mức/đã dùng hôm nay (requests, tokens, bị chặn) |
| GET | `/proposals/{id}` | Xem proposal của chính user |
| POST | `/proposals/{id}/confirm` | Người dùng xác nhận → gọi XTN API (idempotency) |
| POST | `/proposals/{id}/reject` | Bỏ qua proposal |
| POST | `/proposals/{id}/consume` | Đánh dấu đã xử lý (form đơn đã gửi) |
| GET | `/admin/usage?days=7` | Governance: usage theo user + sự kiện bị chặn (ADMIN) |
| GET | `/admin/overview?days=7` | Tổng quan số lượng chat, token, phiên/tin nhắn và hạn mức từng thành viên (ADMIN) |
| GET | `/admin/sessions?days=30&userId=&search=&limit=&offset=` | Danh sách hội thoại của tất cả thành viên, lọc theo người/nội dung/thời gian (ADMIN) |
| GET | `/admin/sessions/{id}/messages` | Toàn bộ tin nhắn, cảnh báo chặn phạm vi và đề xuất trong một phiên (ADMIN) |
| PUT | `/admin/members/{userId}/quota` | Đặt hạn mức yêu cầu/token mỗi ngày riêng cho thành viên; `null` = về mặc định (ADMIN) |
| POST | `/admin/members/{userId}/reset-usage` | Đặt lại bộ đếm sử dụng hôm nay của thành viên (ADMIN) |

Giao diện quản trị: menu **Trợ lý AI** (`/assistant`) trong web XTN (chỉ ADMIN),
gồm tab **Sử dụng & hạn mức** (xem/cập nhật hạn mức riêng từng thành viên, đặt lại
lượt chat hôm nay) và **Lịch sử chat** (xem hội thoại của mọi thành viên, lọc theo
người/khoảng thời gian/từ khóa). Hạn mức riêng lưu ở bảng
`assistant_user_quota`, được áp dụng ngay trong `admit_chat`/`reserve_tokens` và
phản ánh vào `/usage` của thành viên.

Health: `/health`, `/health/live`, `/health/ready`.

## 4. Kiểm thử

```bash
# Cần PostgreSQL riêng cho test (không dùng DB XTN thật/production)
cd assistant
TEST_DATABASE_URL=postgresql://xtn:xtnlocal@127.0.0.1:55443/assistant_test \
  uv run pytest -q
```

Bộ test hiện có 62 test: contract drift (mọi route Express backend đều có trong
catalog hoặc danh sách loại trừ), RBAC/validation/path traversal, scope guard,
quota reserve/reconcile, tool read/propose, knowledge base chiến dịch XTN 2027
(retrieval không dấu, nguồn/ưu tiên/mâu thuẫn, tool index/entry/search, scope rules),
proposal confirm idempotent + XTN conflict, cross-user isolation, origin check, SSE persistence.

Script tạo API key/model trong test dùng mock; không cần gọi LLM thật.

## 5. Deploy

- Assistant là container/process thường (không đặt chung Vercel serverless của
  XTN web/API): xem `Dockerfile`, `compose.yaml`.
- Dùng database/schema riêng (Neon project/database khác hoặc schema `assistant`).
  Không cấp quyền đọc/ghi bảng nghiệp vụ XTN cho assistant.
- Secrets đặt ở secret manager; **không** đưa `OPENAI_API_KEY` vào `VITE_*`.
- Chỉ mở CORS cho domain web XTN (`ALLOWED_ORIGINS`), bật `REQUIRE_ORIGIN=true`
  ở production; đặt sau reverse proxy/HTTPS; rate limit IP ở edge nếu có.
- Xem `docs/ai-agent/enterprise/06-trien-khai-van-hanh.md`.
