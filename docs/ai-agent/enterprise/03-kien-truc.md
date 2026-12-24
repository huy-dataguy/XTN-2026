# 03 — Kiến trúc hệ thống AI Assistant XTN

Cập nhật 2026-12-24.

## 1. Thành phần

```text
┌────────────────────────────── Browser (React 19 + Vite) ──────────────────────────────┐
│  Pages XTN ── Orders bridge (tab/search/openDraft)                                    │
│  AssistantProvider (state/actions tách context) ── AssistantWidget (panel/modal)     │
│    ├─ Assistant client: fetch JSON + SSE POST /chat/stream (Bearer XTN JWT)           │
│    └─ Chat state: sessions, messages, steps, proposals, usage, history               │
└───────────────┬───────────────────────────────────────────────────────────────────────┘
                │ HTTPS + Bearer XTN JWT (origin trong ALLOWED_ORIGINS)
                ▼
┌───────────────────────────── assistant service (FastAPI, container) ─────────────────┐
│  middleware: request-id, CORS/Origin check, payload size                              │
│  auth dependency: XTN /auth/me (cache 30s, hash token)                                │
│  scope guard: hard rules → fast allow (domain/greeting) → LLM classifier (cache 10m)  │
│  quota service: admit_chat (RPM + daily requests) / reserve→reconcile tokens          │
│  LangGraph StateGraph: chat ⇄ tool_call; AsyncPostgresSaver checkpointer              │
│   tools (fixed 5): search / describe / read_xtn / propose_xtn_action / ui_control     │
│  proposal service: confirm/reject/consume; fresh auth; atomic claim; idempotency      │
│  storage: sessions, messages, proposals, usage, tool/action logs (+checkpoints)        │
└───────┬──────────────────────────────┬───────────────────────────────────────────────┘
        │                              │
        ▼                              ▼
  Assistant PostgreSQL            XTN API /api/v1
  (DB/schema riêng)               (source of truth: RBAC, ownership,
                                    version, audit, inventory, analytics)
```

Service assistant **không** kết nối/có credential bảng nghiệp vụ XTN. Không có
service token; mọi call XTN dùng JWT người dùng hiện tại.

## 2. Capability contract

File: `assistant/contracts/xtn-capabilities.json`, sinh bởi
`assistant/scripts/build_catalog.py`.

Mỗi operation:

```json
{
  "operationId": "orders.setStatus",
  "method": "PUT",
  "path": "/api/v1/orders/:id/status",
  "title": "Duyệt / từ chối / hủy đơn",
  "summary": "...",
  "domain": "orders",
  "kind": "write",
  "access": "authenticated",
  "pathParams": { "type": "object", "properties": { "id": {"type":"string","pattern":"^[a-fA-F0-9]{24}$"} }, "required": ["id"], "additionalProperties": false },
  "query": null,
  "body": { "...": "JSON Schema strict" },
  "terms": ["duyệt đơn", "từ chối đơn", "hủy đơn"],
  "notes": "...",
  "destructive": false,
  "confirmation": "Hành động này thay đổi dữ liệu XTN thật..."
}
```

- 64 operation: 25 read (GET) + 39 write (POST/PUT/PATCH/DELETE).
- `excluded`: 11 route có chủ đích (login/register/logout/me/impersonate, tạo
  user, đổi mật khẩu, public duplicates, health).
- `access`: `authenticated` (mọi user XTN) | `admin` (ADMIN) | `member`
  (DISTRIBUTOR). Catalog lọc theo role trước khi cho LLM thấy; XTN vẫn kiểm tra lại.
- `x-format: week` + `x-format: date` + `format: date-time` được validate thêm
  trong `catalog.py` (thứ Hai hợp lệ, ngày thật, datetime có timezone).
- `tests/test_catalog.py::test_catalog_covers_all_xtn_routes` chạy Node đọc
  Express router thật và fail nếu backend có route chưa nằm trong catalog/excluded.

**Thêm/sửa API XTN**: sửa `scripts/build_catalog.py` → chạy script → test →
deploy. Không sửa `graph.py`/`tools.py`/frontend.

## 3. Tool model (6 tool cố định)

| Tool | Nhiệm vụ | Chặn an toàn |
|---|---|---|
| `search_capabilities(query, kind?, domain?)` | Tìm operation theo tiếng Việt không dấu, lọc theo role; trả brief + required params | Không lộ operation admin cho member |
| `describe_capability(operationId)` | Trả schema pathParams/query/body, notes, confirmation | Role check như search |
| `read_xtn(operationId, path_params?, query?)` | Validate schema, build path từ template, gọi `GET` XTN, cắt output (`max_items`/`max_bytes`) | Chỉ `kind=read` + method GET; không body; không URL tự do; chặn traversal; forward JWT; lỗi XTN map safe |
| `propose_xtn_action(operationId, path_params?, query?, body?)` | Validate schema, tạo proposal trong DB assistant; special-case `orders.create` dựng preview đơn + `submitBody` | Chỉ `kind=write`; không gọi API ghi; `orders.create` kiểm tra role member, tuần mở, sản phẩm active, giá/tồn snapshot, gifts feature flag |
| `ui_control(action, payload?)` | `navigate`, `orders_tab`, `orders_search`, `open_order_form` | Route/tab allowlist theo role; `open_order_form` chỉ với proposal order_draft thuộc user và còn OPEN |
| `search_xtn_handbook(query?, entry_id?, limit?)` | Tra corpus JSON tĩnh `knowledge/xtn-2027.json` (token + bigram tiếng Việt không dấu), trả mục + nguồn (label/url/priority) + `conflict` | Chỉ đọc file cấu hình `KNOWLEDGE_PATH`; không gọi mạng/API; query cắt 300 ký tự; limit ≤ 5; không phải dữ liệu vận hành thời gian thực |

Tool handler không giữ state; `ToolContext` (user, role, token, request/session id,
collector) nằm trong `contextvars`, không lưu checkpoint.

## 4. Agent graph

`GraphState = { messages (add_messages), tool_rounds }`.

```text
entry: chat
  ├─ system prompt (role, ngày VN, scope, workflow, nguyên tắc data, UI context)
  ├─ history: các lượt cũ chỉ giữ text user/assistant (bỏ tool trace cũ) + lượt hiện tại đủ tool
  ├─ bind_tools(6 tool) trừ khi tool_rounds >= LLM_MAX_TOOL_ROUNDS
  ├─ stream LLM (astream): buffer prefix ngắn để bỏ preamble trước tool call;
  │   flush khi gặp newline/100 ký tự hoặc cuối câu trả lời; fallback ainvoke nếu provider không stream
  ├─ nếu có tool_calls → Command goto tool_call
  └─ nếu không → END
tool_call:
  ├─ chạy tuần tự, emit step running/done/error (label lấy từ catalog.title)
  ├─ với kết quả proposal → emit proposal event
  ├─ với ui_control ok → emit ui event
  ├─ ghi assistant_tool_log (args_hash, status, duration, error_code)
  └─ Command goto chat (tool_rounds + 1)
```

- Token cho mỗi lần gọi LLM: `gateway.reserve` trước (estimate input + max output)
  và `reconcile` sau theo `usage_metadata`; exception giải phóng/thu hồi hợp lý.
- `LLM_MAX_TOOL_ROUNDS=6` mặc định; vượt thì gọi lần cuối không bind tool và
  buộc trả lời bằng dữ liệu đã có.
- LLM provider: OpenAI-compatible ChatOpenAI; key/base/model/optional
  `OPENCODE_SESSION_ID` chỉ ở server.

## 5. Proposal và thực thi có xác nhận

Trạng thái: `OPEN → CONFIRMING → CONFIRMED | FAILED`, hoặc `OPEN → REJECTED | CONSUMED | EXPIRED`.
TTL mặc định 15 phút (kiểm tra ở cả đọc và claim).

Luồng:
1. LLM `propose_xtn_action` → `assistant_proposal` (kind `order_draft` hoặc `action`),
   `status=OPEN`, `expires_at`, payload chứa method/path/pathParams/query/body
   hoặc preview đơn + `submitBody`.
2. SSE `proposal` → frontend render thẻ. Với đơn hàng: nút mở form XTN điền sẵn
   (`OrderDialog initialDraft`). Với thao tác khác: modal “Xem & xác nhận” hiển
   thị thao tác, API, dữ liệu gửi đi, cảnh báo destructive, hạn xác nhận.
3. Người dùng bấm xác nhận → `POST /proposals/{id}/confirm`:
   - `xtn.me(token, fresh=True)` lấy role hiện tại (không dùng cache), đảm bảo
     token chưa bị thu hồi/đổi role.
   - `UPDATE ... SET status='CONFIRMING' WHERE id=? AND owner=? AND status='OPEN'
     AND expires_at>now() RETURNING ...` (atomic, chống double-click/race).
   - catalog.validate lại payload; `orders.create` dùng `submitBody`; op khác
     build path + query/body.
   - gọi XTN API với `Idempotency-Key: assistant-<proposalId>` (khớp regex
     `^[\w-]{8,128}$` của backend); XTN dedup theo actor+operation+key.
   - thành công: `CONFIRMED` + result + `assistant_action_log`; lỗi XTN 4xx:
     `FAILED` + error, trả HTTP tương ứng; confirm lặp lại sau CONFIRMED trả
     `replayed:true` không gọi XTN lần nữa; đang CONFIRMING trả 409 IN_PROGRESS.
4. `reject` chỉ từ OPEN → REJECTED. `consume` dùng khi form đơn XTN submit trực
   tiếp thành công → CONSUMED (không gọi XTN lần nữa).

Frontend sau confirm thành công invalidate toàn bộ React Query (trừ session) để
các trang cập nhật dữ liệu mới.

## 6. Scope guard và quota (chi tiết ở 04)

- Hard rules (regex chuẩn hóa có/không dấu): jailbreak/ignore instructions,
  system prompt/API key, roleplay, viết văn/email/CV/truyện/code/dịch/giải toán,
  nội dung ngoài XTN rõ ràng → từ chối không gọi main LLM.
- Fast allow: từ khoá nghiệp vụ XTN (đã tinh gọn, tránh từ chung như "hôm nay",
  "thế nào") hoặc lời chào/phản hồi ngắn; `has_history` cho phép câu hỏi tiếp nối.
- Hybrid/llm: classifier model max 6 token, cache 10 phút theo hash; lỗi/timeout
  → fail-open kèm system prompt từ chối; `QuotaError` propagate.
- Quota: `admit_chat` dùng transaction + `pg_advisory_xact_lock("assistant-quota:<user>")`;
  `reserve_tokens` tương tự; `reconcile_tokens` cộng actual−reservation.
- Usage: `assistant_usage_daily` (requests, input/output tokens, blocked) +
  `assistant_usage_event` (request/trace/governance). `GET /admin/usage`.

## 7. Dữ liệu assistant

Database riêng (không trộn bảng XTN):

| Bảng | Vai trò |
|---|---|
| `assistant_session` | Phiên chat owner, title, timestamps, soft-delete |
| `assistant_message` | Lịch sử hiển thị (role, content, meta proposalIds/refused/layer) |
| `assistant_proposal` | Proposal, status, payload/result/error, expires_at, decided_at |
| `assistant_usage_daily` | Quota + blocked theo user/ngày (VN date) |
| `assistant_usage_event` | Từng request: status, guard_result, tokens, duration, model |
| `assistant_tool_log` | Tool, operation, args_hash (không lưu args/token), status, duration |
| `assistant_action_log` | Confirm/execute: method/path/status_http/error_code/duration |
| `checkpoints`, `checkpoint_blobs`, `checkpoint_writes` | LangGraph AsyncPostgresSaver |

Không lưu JWT/token/password/API key trong checkpoint, proposal, log hay
localStorage; frontend dùng `sessionStorage` hiện có của XTN (`xtn_session`).

## 8. API contract (SSE + REST)

`POST /api/v1/assistant/chat/stream` body:

```json
{"sessionId":"uuid","message":"...","context":{"path":"/orders","tab":"pending","search":"...","visibleCount":12}}
```

`context` chỉ nhận key allowlist, cắt ngắn, là gợi ý untrusted (không tin để
phân quyền). SSE events (`data: <json>\n\n`):
`meta{messageId,sessionId}`, `token{text}`, `step{id,tool,operationId,label,status,durationMs?}`,
`proposal{proposal}`, `ui{action,payload}`, `done{messageId,finishReason}`
(`finishReason` có thể `refused`), `error{code,message,retryable}`.

HTTP lỗi trước khi stream: 401 `UNAUTHENTICATED`/`SESSION_EXPIRED`; 403
`ORIGIN_NOT_ALLOWED`/`ORIGIN_REQUIRED`; 404 session; 400 `VALIDATION`/
`MESSAGE_TOO_LONG`; 413 `PAYLOAD_TOO_LARGE`; 429 `RATE_LIMITED`/`QUOTA_EXCEEDED`
kèm `retryAfterSeconds`; 409 proposal states.

## 9. Frontend

- `AssistantProvider`: tách `ActionsContext` (callbacks stable — page bridge không
  re-render theo token) và `StateContext` (panel/messages). Quản lý stream SSE,
  abort/stop, retry, sessions, usage, proposal confirm/reject/consume, invalidate
  React Query; điều phối `ui` events:
  - `navigate` → react-router;
  - `orders_tab`, `orders_search`, `open_order_form` → nếu đang `/orders` gọi
    bridge ngay, nếu chưa thì navigate + queue `pendingUiRef`, flush khi
    `useAssistantPageBridge` đăng ký.
- `useAssistantPageBridge`: Orders đăng ký controls + context (tab, search,
  visibleCount) mỗi khi state đổi; cleanup khi unmount; controls wrapper luôn đọc
  ref mới nhất.
- `AssistantWidget`: launcher + panel; header (new/history/close), empty state
  gợi ý theo trang/role, messages markdown/bảng, steps, typing, proposal cards,
  modal xác nhận generic, history overlay (select/delete), composer auto-resize/
  stop/char count, footer usage; Esc đóng; focus textarea; mobile full-screen;
  z-index panel 80 < modal 100.
- `Markdown.tsx`: renderer nhỏ bằng React node, không `dangerouslySetInnerHTML`;
  hỗ trợ heading, bold/italic/code inline, code block, list, table, quote, link
  chỉ http/https, hr.
- `ProposalCard`: order draft (tuần, dòng SP/quà, tạm tính, cảnh báo tồn, nút mở
  form/bỏ qua, hạn) và action (title, method/path, vài field chính, badge
  destructive, modal xác nhận có pre/pretty data, lỗi từ XTN).
- Orders: `OrderDialog` nhận `initialDraft` (tuần + productId:quantity) từ
  proposal; submit xong gọi `consumeProposal`. Nếu người dùng bấm xác nhận đơn
  qua confirm endpoint thay vì form, backend cũng tạo đơn từ `submitBody`.
- Build chính 298 KB (gzip 94 KB), lazy routes giữ nguyên.

## 10. Scale & vận hành

Hiện tại đủ cho nhiều phiên/user đồng thời ở quy mô CLB/doanh nghiệp nhỏ:
- Assistant service **stateless**; chỉ chia sẻ Postgres. Scale ngang bằng thêm
  container sau load balancer cùng `DATABASE_URL`.
- Kiểm soát đồng thời quota bằng advisory lock theo user trong Postgres; pool
  `psycopg_pool` cấu hình max_size; connection XTN pool httpx keep-alive.
- Catalog nạp 64 op trong RAM, search O(n) vài trăm op vẫn nhanh; với hàng nghìn
  op chuyển sang index BM25/embedding nội bộ (không gửi dữ liệu ra ngoài).
- Khi > vài trăm req/phút hoặc nhiều instance:
  - thay rate-limit đếm event bằng Redis (sliding window) hoặc gateway;
  - tách `assistant` DB sang read replica/pooler; partition `assistant_usage_event`
    theo tháng, TTL/cleanup log;
  - đặt assistant sau API gateway (auth, IP rate limit, WAF), có thể tách LLM
    gateway nội bộ giữ key/model routing;
  - cache `/auth/me` bằng Redis thay vì per-process (hiện cache 30s in-memory).
- Observability: request-id trả header, logs `JSON` từ uvicorn; bảng usage/tool/
  action log là nguồn audit; đề xuất thêm OpenTelemetry metrics (latency LLM,
  token/user, tool error, refused rate) khi lên production.

## 11. Cấu trúc mã

```text
assistant/
  app/
    config.py catalog.py knowledge.py xtn.py db.py context.py llm.py scope.py
    tools.py actions.py graph.py main.py
  contracts/xtn-capabilities.json
  knowledge/xtn-2027.json
  scripts/build_catalog.py
  tests/ (8 file, 61 test)
  Dockerfile compose.yaml .env.example README.md
frontend/src/assistant/
  types.ts client.ts AssistantProvider.tsx AssistantWidget.tsx
  Markdown.tsx icons.tsx assistant.css
frontend/src/features/orders.tsx (bridge + initialDraft)
```
