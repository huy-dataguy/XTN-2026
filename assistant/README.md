# XTN Assistant (governed agent service)

Dịch vụ AI chính thức cho XTN: FastAPI + LangGraph + PostgreSQL riêng, expose
capability catalog của XTN API qua **5 tool cố định** thay vì viết tool cho từng
endpoint. LLM không bao giờ ghi dữ liệu XTN trực tiếp; mọi thao tác ghi đi qua
proposal và người dùng xác nhận trong UI.

- Tài liệu phân tích/kiến trúc/bảo mật: [`docs/ai-agent/enterprise/`](../docs/ai-agent/enterprise/README.md)
- Frontend: [`frontend/src/assistant/`](../frontend/src/assistant/)

## 1. Kiến trúc ngắn gọn

```text
Browser (XTN React)
  └─ Assistant panel ── Bearer XTN JWT ──► FastAPI /api/v1/assistant/*
                                              │
                                              ├─ Scope guard (rules + LLM classifier)
                                              ├─ Quota service (per-user/min + daily tokens)
                                              ├─ LangGraph: chat ⇄ tool loop (5 tools)
                                              │     ├─ search_capabilities / describe_capability
                                              │     ├─ read_xtn (chỉ GET trong catalog)
                                              │     ├─ propose_xtn_action (chỉ tạo proposal)
                                              │     └─ ui_control (điều hướng UI an toàn)
                                              ├─ Assistant PostgreSQL (chat, proposals, usage, audit)
                                              └─ XTN API (forward JWT user, source of truth)
```

5 tool:
`search_capabilities`, `describe_capability`, `read_xtn`, `propose_xtn_action`,
`ui_control`. Thêm endpoint XTN = cập nhật
[`contracts/xtn-capabilities.json`](contracts/xtn-capabilities.json) (script
`scripts/build_catalog.py`), không viết thêm tool/handler.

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

## 3. API cho frontend

Mọi route dưới `/api/v1/assistant` yêu cầu `Authorization: Bearer <XTN JWT>`:

| Method | Path | Mô tả |
|---|---|---|
| POST | `/sessions` | Tạo phiên chat thuộc user |
| GET | `/sessions` | Danh sách phiên của chính user |
| DELETE | `/sessions/{id}` | Xóa mềm phiên + checkpoint/messages/proposals |
| GET | `/sessions/{id}/messages` | Lịch sử tin nhắn + proposal đính kèm |
| POST | `/chat/stream` | SSE: `meta`, `token`, `step`, `proposal`, `ui`, `done`, `error` |
| GET | `/usage` | Hạn mức/đã dùng hôm nay (requests, tokens, bị chặn) |
| GET | `/proposals/{id}` | Xem proposal của chính user |
| POST | `/proposals/{id}/confirm` | Người dùng xác nhận → gọi XTN API (idempotency) |
| POST | `/proposals/{id}/reject` | Bỏ qua proposal |
| POST | `/proposals/{id}/consume` | Đánh dấu đã xử lý (form đơn đã gửi) |
| GET | `/admin/usage?days=7` | Governance: usage theo user + sự kiện bị chặn (ADMIN) |

Health: `/health`, `/health/live`, `/health/ready`.

## 4. Kiểm thử

```bash
# Cần PostgreSQL riêng cho test (không dùng DB XTN thật/production)
cd assistant
TEST_DATABASE_URL=postgresql://xtn:xtnlocal@127.0.0.1:55443/assistant_test \
  uv run pytest -q
```

Bộ test hiện có 51 test: contract drift (mọi route Express backend đều có trong
catalog hoặc danh sách loại trừ), RBAC/validation/path traversal, scope guard,
quota reserve/reconcile, tool read/propose, proposal confirm idempotent + XTN
conflict, cross-user isolation, origin check, SSE persistence.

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
