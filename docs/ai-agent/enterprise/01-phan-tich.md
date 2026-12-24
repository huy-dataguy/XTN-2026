# 01 — Phân tích dự án XTN và yêu cầu AI assistant

Cập nhật 2026-12-24.

## 1. XTN là gì (bức tranh nghiệp vụ)

XTN là hệ thống quản lý hoạt động gây quỹ của CLB: thành viên đặt hàng theo
**tuần đặt hàng cấu hình**, quản trị duyệt/đóng gói/xác nhận nhận hàng (nhận đủ,
nhận một phần, nhận thiếu), kho có snapshot giá bán/giá vốn, quà tặng kèm, KPI
theo tuần/giai đoạn, thi đua theo ban/cá nhân, thu chi, công việc nội bộ và audit.

Đặc điểm kỹ thuật:

- **Backend**: Express 5 + Node 24 + PostgreSQL (Neon), kiến trúc
  domain/application/http/infrastructure. Mọi ghi đi qua `command()` có
  `Idempotency-Key` (`^[\w-]{8,128}$`), transaction + advisory lock, optimistic
  version, audit, revision/fence; đọc qua `snapshot()`. JWT XTN có `role`
  (`ADMIN` / `DISTRIBUTOR`) và `tokenVersion` kiểm tra theo DB.
- **API**: prefix `/api/v1`; khoảng **65 route** trong router nghiệp vụ (chưa kể
  auth/public). Quyền quyết định cuối ở backend; API tự ẩn `contribution`,
  `grossProfit`, `cogs`, `damageCost`, `giftCost` với non-admin.
- **Frontend**: React 19 + TypeScript + Vite + TanStack Query (lazy-loaded
  pages). Màn hình: Thành tích (`/`), Đơn cấp hàng (`/orders`, 9 tab quản trị),
  Kho & sản phẩm (`/inventory`), Đội ngũ (`/members`), Thu chi (`/finance`),
  Công việc (`/tasks`), Cấu hình (`/settings`), `/live` công khai.
- **Nguyên tắc bất biến**: XTN API + PostgreSQL nghiệp vụ là **source of truth**;
  AI không được đọc/ghi trực tiếp DB nghiệp vụ; mọi thay đổi phải qua UI người
  dùng xác nhận và gọi API XTN bằng JWT chính người dùng; backend quyết định
  quyền cuối cùng.

## 2. Bản thử nghiệm trước (đã bỏ khỏi repo) và hạn chế

Hai hướng thử nghiệm trước đây từng chạy end-to-end:

- **A — repo-only**: FastAPI + LangGraph + SSE riêng + assistant-ui.
- **B — repo + CopilotKit v2**: AG-UI + Copilot Runtime Node + CopilotKit, bundle
  chính ~2.96 MB.

Những gì dùng lại được: domain invariant (JWT forward, không ghi DB XTN, proposal
+ form xác nhận, checkpointer DB riêng), contextvar `ToolContext`, hệ thống
proposal `assistant_proposal`.

Hạn chế so với yêu cầu hiện tại:

1. **Tool-per-endpoint**: mỗi nghiệp vụ một `@tool` viết tay (`get_order_weeks`,
   `get_products`, ...). Phủ 10 endpoint đã ~400 dòng; danh mục 65 route sẽ phải
   viết hàng chục tool/handler/schema trùng lặp — nổ khi dự án lớn, lệch contract
   nhanh, model bị quá tải tool.
2. **Bao phủ chưa đủ**: chưa có thao tác ghi nào ngoài `propose_order_draft`;
   chưa có cách đề xuất duyệt đơn, khóa tuần, KPI, sản phẩm, kho, thu chi, đội
   ngũ, công việc...; thiếu context UI điều hướng.
3. **Không có kiểm soát model free**: không quota token/ngày, không rate limit
   per-user, không scope guard; ai có JWT cũng chat vô hạn ngoài phạm vi XTN.
4. **Auth/abuse**: CORS mở nhưng không kiểm tra Origin chủ động; không giới hạn
   body/message; không có audit sử dụng/governance.
5. **UI/UX**: CopilotKit nặng, proposal chỉ render card đơn hàng; chưa có lịch sử
   phiên hoàn chỉnh, modal xác nhận cho thao tác ghi nói chung, hạn mức, trạng
   thái lỗi/retry, trải nghiệm mobile tinh chỉnh.
6. **Chi phí ngữ cảnh**: tool output lớn được nhồi lại trong lịch sử mỗi lượt →
   token tăng nhanh (đo thực tế một user hết ~294k token sau 6 lượt nặng trong lab
   trước khi có cắt context).
7. **Không có test hợp đồng catalog**, không có bộ test cho quota/scope/confirm.

## 3. Yêu cầu của bản rebuild

- Bao phủ **tất cả chức năng** hiện có của XTN (đọc, đề xuất ghi, điều hướng UI,
  mở form điền sẵn) mà không viết tool cho từng endpoint.
- **Scale**: thêm/sửa API XTN chỉ là cập nhật contract dữ liệu; số tool LLM thấy
  không đổi; service stateless, DB riêng, chịu được nhiều instance.
- **Chống lạm dụng model free DeepSeek**: chỉ người dùng XTN đã đăng nhập và chỉ
  trong phạm vi nghiệp vụ XTN; quota token/ngày + request/phút; scope guard; key
  model chỉ ở server; không lộ prompt/key; không web search; giới hạn output.
- **An toàn nghiệp vụ**: không tool ghi trực tiếp; proposal do người dùng xác
  nhận; XTN re-check quyền/version; idempotency; RBAC hai lớp; chống IDOR/cross-user.
- **UI/UX thật tốt**: panel chat custom nhẹ, streaming, markdown/bảng, bước tra
  cứu, thẻ đề xuất, modal xác nhận, lịch sử phiên, hạn mức, mobile, a11y.
- **Chuẩn vận hành doanh nghiệp**: contract versioned, test, governance log, tài
  liệu kiến trúc/bảo mật/deploy.

## 4. Quyết định kiến trúc cốt lõi

1. **Capability catalog** là single source of truth cho AI (`contracts/xtn-capabilities.json`),
   sinh từ script review được và có **test drift** so với route Express thật.
   Catalog gồm 64 operation: 25 read + 39 write; loại trừ rõ 11 route nhạy cảm
   (auth, tạo tài khoản/k mật khẩu, impersonate, public duplicate, health).
2. **6 tool cố định**: `search_capabilities`, `describe_capability`, `read_xtn`,
   `propose_xtn_action`, `ui_control`, `search_xtn_handbook`. Mọi endpoint read đi qua `read_xtn`
   (allowlist GET + JSON Schema + role + build path từ template). Mọi endpoint
   ghi đi qua `propose_xtn_action` (chỉ tạo proposal, không gọi API ghi).
   `search_xtn_handbook` tra cứu kho tri thức tĩnh chiến dịch XTN 2027
   (`assistant/knowledge/xtn-2027.json`, có nguồn/ưu tiên/ghi chú mâu thuẫn), không gọi mạng.
3. **HITL tách khỏi LLM**: endpoint `POST /proposals/{id}/confirm` do frontend
   gọi sau khi người dùng bấm xác nhận; service re-verify `/auth/me` tươi, claim
   proposal atomic `OPEN → CONFIRMING`, gọi XTN với `Idempotency-Key` ổn định
   `assistant-<proposalId>`; replay trả kết quả cũ, lỗi XTN 4xx đánh dấu FAILED.
4. **Governai**: scope guard 2 lớp (rules + classifier LLM có cache), quota
   reserve-and-reconcile theo advisory lock/row lock, rate limit phút, usage event
   + tool/action log, endpoint admin xem usage.
5. **Frontend custom**: bỏ CopilotKit để kiểm soát bundle/UX/quyền; panel gọi SSE
   API trực tiếp; context UI + frontend bridge chỉ để điều hướng/mở form.
6. **Tách DB**: `assistant_*` + checkpoint LangGraph nằm ở database riêng; không
   join/chạm bảng XTN.

## 5. Rủi ro còn lại (không che giấu)

- Scope classifier là xác suất, không phải tuyệt đối; nếu provider lỗi/timeout,
  hybrid đang fail-open kèm system prompt từ chối — giảm rủi ro nhưng không bằng
  0. Có thể đổi `SCOPE_GUARD_MODE=llm` + fail-closed hoặc thêm classifier model
  rẻ/local nếu cần chặt hơn.
- Quota token hiện tính theo ước lượng + usage metadata provider; chat streaming
  một partial generation có thể dùng gần max token trước khi reconcile.
- Confirm proposal không tự backfill version mới: nếu bản ghi XTN đổi, XTN trả
  409 và UI báo thất bại; người dùng hỏi lại để tạo proposal mới (đúng nguyên tắc
  optimistic version của XTN).
- Chưa có load test nhiều instance/Redis; thiết kế đã nêu lộ trình scale trong
  `03-kien-truc.md`.
