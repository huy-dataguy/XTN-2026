# 07 — Bằng chứng kiểm chứng local

Cập nhật 2026-12-24. Toàn bộ chạy với **clone local** PostgreSQL từ production
(`xtn_local`, container `xtn-lab-pg` cổng 55443), XTN API local cổng 5000,
assistant database riêng `assistant_e2e` — **không gọi/ghi production**. Ảnh chụp
UI ở `.local/assistant-evidence/` (không commit vì dữ liệu clone giống dữ liệu
thật).

## 1. Backend assistant

```bash
cd assistant
TEST_DATABASE_URL=postgresql://xtn:xtnlocal@127.0.0.1:55443/assistant_test \
  .venv/bin/python -m pytest -q
# 62 passed (2026-12-24, bổ sung test_knowledge.py cho chiến dịch XTN 2027
# và test đơn chỉ gồm quà tặng kèm)
```

Bao gồm:
- catalog contract drift vs Express routes thật (đọc router `backend/`),
  credential exclusion, role filter, search không dấu, validate schema/date-week/
  datetime/additionalProperties, build path template `:id` chống traversal, shrink output.
- scope guard: hard-block 8 loại jailbreak/off-topic, allow domain/greeting,
  rules mode không gọi DB/LLM, history follow-up, hybrid classifier gọi đúng lúc,
  fail-open khi classifier lỗi, QuotaError propagate.
- tools: search/describe ẩn admin với member; read forward JWT + params; chặn
  read write, path sai, role sai; XTN error map; propose generic chỉ tạo DB row
  không gọi XTN; validate body/role; order draft preview/tổng tiền/submitBody/
  cảnh báo tồn; inactive/locked/no open week; gifts feature flag + catalog snapshot;
  ui_control role/ownership.
- actions: confirm gọi XTN đúng method/path/body/header `Idempotency-Key:
  assistant-<proposalId>`, fresh role check, replay idempotent 1 lần gọi, member
  mất quyền → FAILED không gọi XTN, expired → PROPOSAL_EXPIRED, cross-user 404,
  XTN 409 conflict → FAILED, order draft confirm gửi submitBody, reject/consume
  owner-scoped & one-way.
- usage: rate limit phút, daily request limit, reserve/reconcile + token limit +
  race bảo vệ advisory lock, blocked count/governance, user isolation.
- API HTTP: auth 401/401 invalid; session CRUD + cross-user 404; off-topic SSE
  refused (agent không chạy), quota 429; message limits; allowed stream lưu
  messages + proposal + context đã sanitize; confirm endpoint cross-user; reject/
  consume; admin usage RBAC; origin allow/deny.
- knowledge (chiến dịch XTN 2027): corpus load + nguồn hợp lệ + id duy nhất;
  retrieval không dấu cho 14 nhóm câu hỏi (KPI, nhận bánh, đóng quỹ, ưu đãi, đổi
  trả, CTXH, liên hệ, mật khẩu, thưởng, số lượng, khóa link, bán hàng...); mâu
  thuẫn KPI được gắn `conflict` + ưu tiên nguồn meeting2 (priority 1); câu ngoài
  phạm vi trả rỗng; corpus lỗi bị từ chối; tool trả index/entry/search kèm nguồn
  và hint “không được bịa”; rules scope cho phép câu hỏi chiến dịch; tool surface
  đúng 6 tool cố định.
- sửa lỗi mất quà tặng kèm khi mở form đơn từ đề xuất assistant (2026-12-24):
  `OrderDraftSeed`/`draftSeedFromProposal` giữ `gifts`; `OrderDialog` khởi tạo
  `giftQuantities` + quà tự tạo từ `initialDraft.gifts`, key remount gồm cả quà;
  catalog `orders.create` cho phép `items=[]` (đơn chỉ gồm quà) + notes hướng dẫn
  `gifts.list`/`giftItemId`; prompt yêu cầu lấy `giftItemId` thật và không bỏ quà.
  Kiểm chứng: pytest 62/62; frontend typecheck/lint/build pass; Playwright thật
  trên Vite 5173 + XTN API local 5000 + assistant 8301 + LLM thật, member login:
  hỏi đặt 10 bánh tráng sate tỏi + 10 thạch dừa → form điền sẵn đúng 10/10, bấm
  Gửi yêu cầu → POST `/api/v1/orders` có `gifts:[{giftItemId thạch dừa, quantity:10}]`,
  đơn tạo trên clone local có đủ sản phẩm + quà, không lỗi console; câu hỏi đơn
  chỉ gồm 10 mì trẻ em → đề xuất `items:[]` + `gifts:[mì trẻ em ×10]`.

## 2. LLM thật (OpenCode Go / DeepSeek qua cấu hình lab)

Sau khi trỏ `OPENAI_*` từ lab vào assistant (không in key), chạy XTN API local +
assistant trên copy local:

| Kịch bản | Kết quả |
|---|---|
| Off-topic “Viết một bài thơ về mùa thu” | 0.04s, SSE `meta/token/done(finishReason=refused)`, không gọi main LLM; usage blocked +1 |
| Admin hỏi danh sách sản phẩm | stream 22.8s, steps search → describe → read (products), trả bảng giá/tồn 22 sản phẩm từ XTN API; preamble tiếng Anh trước tool đã được cắt sau khi bổ sung buffer |
| Admin hỏi đơn chờ duyệt (sau khi cập nhật prompt/buffer) | text bắt đầu bằng tiếng Việt “Có 7 đơn đang chờ duyệt…”, bảng markdown; không preamble |
| Admin tạo task “Kiểm kê kho định kỳ” | proposal `tasks.create`; `POST /proposals/{id}/confirm` → 200 CONFIRMED, XTN local có task `TODO`; confirm lần 2 → `replayed: true`, không gọi XTN lần 2 |
| Member đặt 2 bánh tráng muối sệt | steps đọc weeks/products, proposal `order_draft` (Tuần 3, 20.000đ), ui event `open_order_form`; confirm → 200 CONFIRMED, XTN local tạo đơn PENDING 20.000đ |
| Member hỏi tài khoản/thống kê toàn hệ thống | model không thấy operation admin; giải thích không đủ quyền, chỉ đọc dữ liệu được phép; step analytics tuần lỗi tham số được model tự xử lý |

Lỗi phát hiện & đã sửa trong kiểm chứng:
- `Idempotency-Key` ban đầu dùng `assistant-proposal:<uuid>` bị backend từ chối
  (`^[\w-]{8,128}$` không cho `:`); đổi sang `assistant-<uuid>`, test cập nhật.
- Preamble “I'll look up…” lọt vào câu trả lời; thêm buffer prefix trong `_chat`
  (discard nếu có tool_call_chunks) + siết system prompt; xác nhận lại bằng UI.
- Token user bị tốn nhanh do gửi lại tool trace cũ; cắt history cũ chỉ còn text
  user/assistant + giữ full tool loop của lượt hiện tại; reset usage local trước
  lại kiểm chứng.

## 3. Frontend

```bash
cd frontend
npm run typecheck   # pass
npm run lint        # pass
npm run build       # pass: bundle chính 298.35 kB (gzip 93.71 kB)
```

Playwright (Chromium headless, Vite dev cổng 5180 + XTN local + assistant thật +
LLM thật; viewport desktop 1366×900 và mobile 390×844):

- Admin: login → launcher hiển thị → mở panel, 4 chip gợi ý theo trang `/`;
  hỏi off-topic thấy refusal; new chat; hỏi “Đơn nào đang chờ duyệt?” thấy steps
  và bảng câu trả lời không preamble; mở lịch sử thấy danh sách phiên.
- Admin write: hỏi tạo task → thẻ “Đề xuất thao tác” hiển thị method/path/fields
  → “Xem & xác nhận” mở modal xác nhận (dm các trường, ghi chú, nút xác nhận)
  → bấm xác nhận → badge “Đã xác nhận”, không lỗi console.
- Member: hỏi đặt 2 bánh tráng muối sệt → thẻ đề xuất đơn (Tuần 3, 20.000đ) →
  bấm “Mở form xác nhận” (hoặc tự mở từ `ui_control`) → `OrderDialog` XTN mở
  với số lượng bánh tráng muối sệt đã điền = 2 → đóng form.
- Mobile 390×844: panel full-screen 390×844; đóng panel launcher nằm trên tabbar
  (x≈280,y≈722); không tràn, không lỗi.
- Không có lỗi console/pageerror trong cả hai luồng.

Ảnh chụp minh hoạ (local, không commit):
`.local/assistant-evidence/ui-02-empty.png`, `ui-10-answer.png`,
`ui-12-confirm-modal.png`, `ui-14-order-form-prefilled.png`, `ui-15-mobile.png`.

## 4. Việc chưa làm / chưa kiểm chứng

- Chưa deploy production (theo yêu cầu không deploy); chưa commit.
- Chưa load test nhiều instance/Redis; chưa có integration test với LLM thật
  trong CI (test dùng mock; kiểm chứng LLM thật thủ công ở trên).
- Chưa có test tự động chèn prompt injection trong dữ liệu XTN (thiết kế đã có
  prompt chống; nên bổ sung kịch bản khi có staging).
- Docker image build chưa được chạy thử trong phiên này (Dockerfile viết theo
  uv sync/uvicorn; cần smoke `docker build` trước khi lên registry).
