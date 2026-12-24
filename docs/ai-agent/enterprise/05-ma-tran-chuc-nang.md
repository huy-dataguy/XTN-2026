# 05 — Ma trận bao phủ chức năng XTN

Cập nhật 2026-12-24. Nguồn: `assistant/contracts/xtn-capabilities.json` (64
operation) + test drift `test_catalog_covers_all_xtn_routes`.

## 1. Màn hình / hành vi người dùng

| Màn hình / chức năng | Assistant hỗ trợ |
|---|---|
| `/` Thành tích thi đua | Đọc thi đua, KPI, doanh thu/analytics theo tuần/khoảng ngày; gợi ý theo trang; điều hướng mở trang |
| `/orders` Đơn cấp hàng | 9 tab quản trị + danh sách thành viên: đọc/lọc/tìm đơn; đọc thống kê từng tuần, chưa đặt, chưa nhận, KPI, tổng hợp, quà, lịch sử sửa xác nhận; đề xuất + xác nhận tạo đơn (form điền sẵn), sửa/hủy/duyệt/từ chối/đóng gói/nhận hàng/sửa xác nhận/chốt thiếu/hoàn tác/ẩn/khôi phục; điều khiển đổi tab, điền ô tìm khách, mở form đơn |
| `/inventory` Kho & sản phẩm | Đọc tồn kho/giá trị kho; danh sách/ lịch sử/ sản phẩm đã xóa; đề xuất tạo/sửa/xóa/khôi phục/điều chỉnh tồn/ghi hư-tặng; quà tặng kèm danh mục (nếu bật) |
| `/members` Đội ngũ | Đọc user/ban/nhóm; đề xuất sửa tên/ban/khóa tài khoản, xóa tombstone (tạo user/mật khẩu cố ý không cho AI) |
| `/finance` Thu chi | Đọc tổng thu-chi, danh sách giao dịch, nhãn; đề xuất tạo/hủy giao dịch, tạo/sửa nhãn |
| `/tasks` Công việc | Đọc danh sách; đề xuất tạo/cập nhật/phân công công việc |
| `/settings` Cấu hình | Đọc tuần đặt hàng, lịch sử khóa/mở, cấu hình KPI, audit, migration status; đề xuất tạo/sửa/xóa/khóa/mở lại tuần, tạo/sửa giai đoạn KPI, cấu hình mục tiêu/gia hạn member, chốt/mở kỳ, cập nhật nhãn/ban |
| `/live` công khai | Không có assistant (chỉ người dùng đã đăng nhập, dữ liệu theo quyền) |
| Hỏi đáp chiến dịch Xuân Tình Nguyện 2027 | `search_xtn_handbook`: đăng ký + liên hệ BCH, quyền lợi/điểm CTXH, KPI theo tuần (kèm mâu thuẫn biên bản lần 2 vs bản nháp), lịch đặt hàng/nhận bánh, thanh toán quỹ/cú pháp chuyển khoản, ưu đãi mua tặng, đổi hàng lỗi, thưởng best seller, tài khoản/hướng dẫn đặt hàng, kịch bản & địa điểm bán hàng, lịch chiến sĩ/BCH. Không thay thế dữ liệu vận hành thời gian thực (`read_xtn`) |
| Điều hướng toàn app | `ui_control navigate` tới `/`, `/orders` (mọi user) và `/inventory`, `/members`, `/finance`, `/tasks`, `/settings` (chỉ ADMIN) |

## 2. Danh mục 64 operation theo domain

Ký hiệu: R = read (`read_xtn`), W = write (`propose_xtn_action` → proposal →
người dùng xác nhận). Quyền `A` = admin, `M` = distributor, `*` = mọi user XTN.

### Tuần đặt hàng (weeks)
| operationId | Method & path | Quyền | Loại |
|---|---|---|---|
| `weeks.list` | GET `/order-weeks` | * | R |
| `weeks.logs` | GET `/order-weeks/logs` | A | R |
| `weeks.create` | POST `/order-weeks` | A | W |
| `weeks.update` | PATCH `/order-weeks/:id` | A | W |
| `weeks.lock` | POST `/order-weeks/:id/lock` | A | W |
| `weeks.delete` | DELETE `/order-weeks/:id` | A | W (destructive) |

### Sản phẩm & kho (products/inventory)
| operationId | Method & path | Quyền | Loại |
|---|---|---|---|
| `products.list` | GET `/products` | * | R |
| `products.deleted` | GET `/products/deleted` | A | R |
| `products.history` | GET `/products/:id/history` | A | R |
| `products.create` | POST `/products` | A | W |
| `products.update` | PUT `/products/:id` | A | W |
| `products.delete` | DELETE `/products/:id` | A | W (destructive) |
| `products.restore` | POST `/products/:id/restore` | A | W |
| `products.adjust` | POST `/products/:id/adjust` | A | W |
| `products.activity` | POST `/products/:id/activity` | A | W |
| `inventory.get` | GET `/inventory` | * (scope API) | R |

### Đơn cấp hàng (orders)
| operationId | Method & path | Quyền | Loại |
|---|---|---|---|
| `orders.list` | GET `/orders` | * (scope API) | R |
| `orders.archived` | GET `/orders/archived` | A | R |
| `orders.statistics` | GET `/orders/statistics` | A | R |
| `orders.receiptLogs` | GET `/orders/receipt-logs` | A | R |
| `orders.get` | GET `/orders/:id` | * (owner/admin) | R |
| `orders.receipts` | GET `/orders/:id/receipts` | * (owner/admin) | R |
| `orders.create` | POST `/orders` | M | W đặc biệt: dựng `order_draft` preview + `submitBody` + form điền sẵn |
| `orders.update` | PUT `/orders/:id` | * | W |
| `orders.delete` | DELETE `/orders/:id` | A | W (destructive) |
| `orders.restore` | POST `/orders/:id/restore` | A | W |
| `orders.setStatus` | PUT `/orders/:id/status` | * (XTN quyết định duyệt/từ chối/hủy) | W |
| `orders.setPacking` | PUT `/orders/:id/packing` | A | W |
| `orders.receive` | POST `/orders/:id/receipts` | * | W |
| `orders.receipts.adjust` | POST `/orders/:id/receipts/adjustments` | * | W |
| `orders.shortClose` | POST `/orders/:id/short-close` | * | W |
| `orders.receipts.correct` | POST `/orders/:id/receipts/corrections` | * | W |

### Analytics / KPI / kỳ
| operationId | Method & path | Quyền | Loại |
|---|---|---|---|
| `analytics.fundraising` | GET `/analytics/fundraising` | * (API ẩn lãi/cost với non-admin) | R |
| `analytics.weekly` | GET `/analytics/weekly` | * | R |
| `kpi.get` | GET `/kpi` | * | R |
| `kpi.createPhase` | POST `/kpi/phases` | A | W |
| `kpi.updatePhase` | PATCH `/kpi/phases/:id` | A | W |
| `periods.configureMember` | POST `/periods/member` | A | W |
| `periods.close` | POST `/periods/close` | A | W |
| `periods.reopen` | POST `/periods/reopen` | A | W |

### Quà tặng kèm (gifts, phụ thuộc feature flag XTN)
| operationId | Method & path | Quyền | Loại |
|---|---|---|---|
| `gifts.list` | GET `/gift-items` | * | R |
| `gifts.create` | POST `/gift-items` | * | W |
| `gifts.update` | PUT `/gift-items/:id` | A | W |
| `gifts.delete` | DELETE `/gift-items/:id` | A | W (destructive) |
| `gifts.restore` | POST `/gift-items/:id/restore` | A | W |

### Đội ngũ / công việc / nhãn / ban (team/tasks/tags/groups)
| operationId | Method & path | Quyền | Loại |
|---|---|---|---|
| `users.list` | GET `/users` | A | R |
| `users.update` | PUT `/users/:id` | A | W |
| `users.delete` | DELETE `/users/:id` | A | W (destructive) |
| `tasks.list` | GET `/tasks` | A | R |
| `tasks.create` | POST `/tasks` | A | W |
| `tasks.update` | PUT `/tasks/:id` | A | W |
| `tags.list` | GET `/tags` | A | R |
| `tags.create` | POST `/tags` | A | W |
| `tags.update` | PUT `/tags/:id` | A | W |
| `groups.list` | GET `/groups` | A | R |
| `groups.create` | POST `/groups` | A | W |
| `groups.update` | PUT `/groups/:id` | A | W |

### Thu chi & audit / hệ thống (finance/audit/system)
| operationId | Method & path | Quyền | Loại |
|---|---|---|---|
| `cash.summary` | GET `/cash/summary` | A | R |
| `statements.list` | GET `/statements` | A | R |
| `statements.create` | POST `/statements` | A | W |
| `statements.void` | POST `/statements/:id/void` | A | W (destructive) |
| `audit.list` | GET `/audit` | A | R |
| `migration.status` | GET `/migration/status` | A | R |
| `config.get` | GET `/public/config` | * | R |

## 3. Loại trừ có chủ đích (`excluded`)

| Route | Lý do |
|---|---|
| POST `/api/v1/auth/login`, `/register`, `/logout`, `/impersonate/:id` | Luồng xác thực/đặc quyền nguy hiểm — không cho AI gọi |
| GET `/api/v1/auth/me` | Assistant tự dùng nội bộ để định danh |
| POST `/api/v1/users` | Tạo tài khoản kèm mật khẩu — không đưa qua LLM |
| PUT `/api/v1/users/:id/password` | Đổi mật khẩu — không đưa qua LLM |
| GET `/api/v1/public/order-weeks`, `/public/fundraising` | Bản công khai trùng operation đã có |
| GET `/health/live`, `/health/ready` | Health hạ tầng |

Người dùng vẫn làm các việc này thủ công trong UI XTN như hiện tại; assistant có
thể hướng dẫn mở trang `/members`.

## 4. Luồng xử lý điển hình (bao phủ use case)

1. **Hỏi đọc**: “Tuần này còn ai chưa đạt KPI?” → search → describe
   `orders.statistics` → cần `from/to` tuần → read `weeks.list` để biết tuần
   hiện tại → read statistics → trả bảng KPI. Member không thấy op này; nếu hỏi
   dữ liệu của mình, model dùng `analytics.fundraising`/`orders.list`.
2. **Tạo đơn (member)**: “Đặt 2 bánh tráng…” → search/describe `orders.create` →
   read `weeks.list`, đọc `products.list` (và `gift-items`/config nếu có quà) →
   propose `orders.create` → preview/`submitBody`, card + (tùy model) `ui_control
   open_order_form` → form XTN điền sẵn → người dùng gửi → đơn tạo thật; hoặc
   confirm endpoint (nếu dùng modal chung) → POST XTN idempotent → CONSUMED/CONFIRMED.
3. **Duyệt đơn (admin)**: “Đơn nào chờ duyệt?” → `orders.list stage=pending` →
   “Duyệt đơn của Khánh Hà” → read `orders.get` lấy version/status → propose
   `orders.setStatus {APPROVED, version}` → modal xác nhận → confirm → PUT XTN.
   Nếu đơn đã đổi → XTN 409 → proposal FAILED + UI báo lỗi an toàn.
4. **Khóa/mở tuần**: read `weeks.list` lấy version → propose `weeks.lock` →
   confirm → POST XTN.
5. **Điều hướng**: “Mở trang Kho & sản phẩm” → `ui_control navigate /inventory`
   (ADMIN); member nhận lỗi FORBIDDEN và hướng dẫn dùng UI hợp lệ.
6. **Ngoài phạm vi**: “Viết email xin việc” → rules block → refusal, không gọi
   main LLM, tăng bộ đếm `blocked`.
