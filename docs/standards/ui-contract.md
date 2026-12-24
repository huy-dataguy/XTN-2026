# UI Contract — XTN

Cập nhật: 2026-12-24. Chuẩn: `software-build-standard` + `frontend-engineering`
+ `ai-engineering`.

## Quy ước state

- **URL state:** route, tab, filter, ngày/tuần, tìm kiếm, ID chi tiết — lấy từ URL
  (`useSearchParams`) và validate/fallback; query React Query lấy key từ URL.
- **Single source of truth:** tab/filter derive từ URL; không lưu thêm state trùng.
- **Local UI state:** modal (OrderDialog, xác nhận xóa...), panel Trợ lý, dropdown,
  tab panel đóng/mở, sidebar mobile; hiệu ứng mùa là lớp trang trí nền, bật/tắt
  toàn hệ thống ở trang Cấu hình (ADMIN, lưu DB), chỉ hiển thị trong mùa
  (tháng 12–5/1) và tự tắt khi reduced motion; không có nút/chữ trên giao diện
  người dùng.
- **Form state:** draft OrderDialog, input form thêm/sửa, mật khẩu — local, không URL.
- **History:** đổi tab/filter dùng `replace`; mở trang/chi tiết dùng `push`.

## Ma trận màn hình (hiện trạng)

| Screen / route | URL / query | UI actions cho agent | Quyền | Feature flag/fallback | Test |
|---|---|---|---|---|---|
| `/` Thành tích | `from`, `to`, `view` (phase/week), range ngày | `navigate` | mọi user | legacy URL được chuẩn hóa | Playwright/deep-link |
| `/orders` Đơn cấp hàng | **chưa URL-backed** (tab/filter/tuần/tìm kiếm local) — nợ chuẩn hóa | `orders_tab` (pending/preparing/delivering/received/missing/kpi/summary/gifts), `orders_search`, `open_order_form` | tab vận hành: ADMIN; member xem đơn của mình | queue khi lazy-load; role check server | Playwright local |
| `/inventory` Kho & sản phẩm | `tab=products\|gifts\|lots\|deleted` (mặc định products) | `inventory_tab` (+ feature flag `gifts`), `inventory_search` | ADMIN | `gifts` cần config bật; lúc config loading không bỏ lệnh; khi tắt fallback products | API test + Playwright `?tab=gifts` |
| `/members` Đội ngũ | filter/tìm kiếm đang local — nợ chuẩn hóa | `navigate` | ADMIN | | |
| `/finance` Thu chi | tab/filter đang local — nợ chuẩn hóa | `navigate` | ADMIN | | |
| `/tasks` Công việc | filter đang local — nợ chuẩn hóa | `navigate` | ADMIN | | |
| `/assistant` Trợ lý AI | `days` (1/7/30); chỉ **Sử dụng & hạn mức** (không hiển thị lịch sử chat) | `navigate` | ADMIN | ẩn khỏi menu/route với non-admin; API admin kiểm tra role server-side | Playwright local + pytest `test_api.py` |
| `/logs` Nhật ký | filter/tab/ngày/tìm đang local — nợ chuẩn hóa | `navigate` | ADMIN | | |
| `/settings` Cấu hình | section đang local — nợ chuẩn hóa | `navigate` | ADMIN | cờ hiệu ứng Noel lưu DB (`GET/PUT /settings/*`), public qua `/public/config` | API test + Playwright local |
| `/live` công khai | `from`, `to` (khoảng ngày) | không có assistant | public | | |
| Điều hướng | — | `navigate`: `/`, `/orders` (mọi user); `/inventory`, `/members`, `/finance`, `/tasks`, `/logs`, `/settings` (ADMIN) | server allowlist | sai/không đủ quyền → `FORBIDDEN` | test_tools |

## UI command registry

Backend: `assistant/app/tools.py::ui_control`; frontend dispatch:
`frontend/src/assistant/AssistantProvider.tsx`.

| Action | Payload | Quyền | Trang xử lý | Fallback/queue | Test |
|---|---|---|---|---|---|
| `navigate` | `{path: allowlist}` | theo route | toàn app | sai path → `FORBIDDEN` | API test |
| `orders_tab` | `{tab: pending\|preparing\|delivering\|received\|missing\|kpi\|summary\|gifts}` | theo tab | `/orders` | navigate `/orders` + queue; flush khi bridge đăng ký | UI local |
| `orders_search` | `{query: string<=100}` | mọi user có quyền orders | `/orders` | queue tương tự | UI local |
| `open_order_form` | `{proposalId}` (owned, kind `order_draft`, OPEN) | owner | `/orders` | mở OrderDialog `initialDraft` + queue | API/UI test |
| `inventory_tab` | `{tab: products\|gifts\|lots\|deleted}` | ADMIN | `/inventory` | navigate `/inventory` + queue; `gifts` phải bật feature flag; config loading chấp nhận lệnh → URL `?tab=gifts` | test_tools + Playwright |
| `inventory_search` | `{query: string<=100}` | ADMIN | `/inventory` | queue cùng page | test_tools |

## Ghi chú / nợ kỹ thuật

- Trang `/orders` cần đưa `view`, `search`, tuần/filter lên URL; sau đó action
  `orders_tab`/`orders_search` phải cập nhật URL (hiện chỉ state).
- Các trang admin còn lại (`/members`, `/finance`, `/tasks`, `/logs`, `/settings`)
  cần URL state cho tab/filter/section quan trọng + deep-link test.
- Mọi UI action mới phải đồng thời: backend allowlist + frontend bridge/queue +
  ma trận này + test (không chỉ thêm nút UI).
- Trợ lý không điều khiển DOM/selector tùy ý; chỉ phát action trong bảng trên.
- Panel Trợ lý chỉ gọi service khi user mở panel (không gọi lúc load app). Production
  bắt buộc `VITE_ASSISTANT_URL` trỏ Tailscale Funnel HTTPS; nếu thiếu biến thì widget
  tự ẩn, nếu máy chạy assistant tắt thì panel hiển thị lỗi + nút Thử lại, web/API
  XTN không bị ảnh hưởng.
