# Kiểm chứng deploy — mở lại tuần & log khóa/mở (2026-12-22)

- Commit: `0cf3d0c` — `Allow reopening order weeks and log lock/unlock and order changes`.
- API production: `https://xtn-api.vercel.app` (`dpl_HvcZJb8DCa3aTne9rfxD34tK5TKC`).
- Web production: `https://volunteer-vovinam-hcmute.vercel.app` (`dpl_EWx5gXKEHusL6guQD1P8JJB8eQ2j`).
- API build chạy migration: `{"event":"schema-ready","schema":"public","tables":24}`.

## Thay đổi schema (additive, không sửa dòng dữ liệu cũ)

- `order_weeks` thêm cột `reopened`, `reopened_at`, `reopened_by`, `reopen_reason`.
- Bảng mới `order_week_logs` (khóa/mở tuần + thay đổi đơn hàng trong tuần) với 3 index.

## Smoke production

- `GET /health/live` → `200 {"status":"ok"}`; `GET /health/ready` → `200 {"status":"ready"}`.
- Đăng nhập quản trị thành công; `GET /api/v1/order-weeks` → `200`, 7 tuần, mỗi
  tuần có trường `reopened` (Tuần 3 đang mở; Tuần 1–2 đang khóa thủ công, có
  thể bấm **Mở khóa/Mở lại**).
- `GET /api/v1/order-weeks/logs?limit=5` → `200 {items:[], total:0, hasMore:false}`.
- `GET /api/v1/public/order-weeks` → `200`, 7 tuần.
- Web `/`, `/orders`, `/settings`, `/live` đều trả `200`; bundle
  `assets/settings-BDrEv0vM.js` có **Lịch sử khóa/mở tuần & thay đổi**,
  **Đã mở lại**, **Lý do mở khóa**, `order-weeks/logs`; bundle
  `assets/orders-CJEFoKK7.js` có lựa chọn tuần **Mở lại** và `reopened`.

## Kiểm chứng cục bộ trước deploy

- Migration PostgreSQL local trên `xtn_test` và `xtn_local`: `schema-ready`, 24 bảng.
- `npm test` backend: 8 pass, 1 skip (integration).
- `TEST_DATABASE_URL=...xtn_test npm run test:integration`: 40/40 pass, gồm test
  tuần cũ tự khóa → mở lại → tạo/sửa/duyệt đơn → ghi log người khóa/mở và thay
  đổi đơn → khóa lại chặn đặt đơn.
- Frontend: `npm run typecheck`, `npm run lint`, `npm run build` đều đạt.
