# Kiểm chứng deploy — chốt nhận thiếu & sửa xác nhận (2026-12-20)

- Commit: `769d2cc` — `Add short receipt closure, logged receipt corrections and actual-received KPI/revenue`.
- API production: `https://xtn-api.vercel.app` (`dpl_5tyeJoznZdNdM3URPYFfSr3gqLbf`).
- Web production: https://volunteer-vovinam-hcmute.vercel.app (`dpl_HNnXZ2bmbnzHq4q8XugipVH5r5WW`).
- API build chạy migration: `{"event":"schema-ready","schema":"public","tables":23}`.

## So sánh dữ liệu trước/sau deploy

Chụp toàn bộ 22 bảng hiện có trên Neon `xtn-vvnhcmute` (`neondb`, schema `public`)
trước khi deploy API và sau khi deploy xong API + web: `count(*)` và MD5 của toàn bộ
dòng (`row_to_json` sắp xếp xác định). Kết quả: **22/22 bảng trùng count và hash,
0 khác biệt**.

| Bảng | Trước | Sau |
| --- | ---: | ---: |
| users | 40 | 40 |
| products | 23 | 23 |
| product_revisions | 13 | 13 |
| gift_items | 4 | 4 |
| orders | 113 | 113 |
| receipts | 425 | 425 |
| receipt_voids | 45 | 45 |
| reports | 0 | 0 |
| movements | 967 | 967 |
| periods | 4 | 4 |
| member_periods | 44 | 44 |
| commands | 600 | 600 |
| audit_events | 569 | 569 |
| statements | 0 | 0 |
| tags | 3 | 3 |
| groups | 11 | 11 |
| tasks | 4 | 4 |
| task_assignees | 2 | 2 |
| system_guards | 2 | 2 |
| kpi_phases | 2 | 2 |
| kpi_snapshots | 1 | 1 |
| order_weeks | 7 | 7 |

Trạng thái đơn trước/sau: PENDING 15, APPROVED 13, PARTIALLY_RECEIVED 1, RECEIVED 62,
REJECTED 10, CANCELLED 12 (tổng 113). Không có đơn nào bị đổi trạng thái.

## Thay đổi schema (không đổi dữ liệu dòng)

- Bảng mới `order_receipt_logs`, 2 index mới; sau deploy có 0 dòng.
- Ràng buộc `orders_status_check` thêm `RECEIVED_SHORT`.
- Backfill `approved_at` của migration cũ được siết lại: không gán `approved_at`
  cho đơn `CANCELLED` chưa từng có audit duyệt, nhờ vậy 2 đơn hủy hiện có không bị
  thay đổi; đơn `APPROVED`/`PARTIALLY_RECEIVED`/`RECEIVED` vẫn backfill như cũ.

## Smoke production (chỉ đọc)

- `GET /health/ready` → `200 {"status":"ready"}`.
- `GET /api/v1/public/config` → `200 {"features":{"gifts":true}}`.
- Đăng nhập quản trị thành công; `GET /orders?stage=preparing` → `200`, đơn trả
  `orderedQuantity`, `receivedQuantity`, `receivedAmount`.
- `GET /orders/receipt-logs` → `200`, `total=0`.
- `GET /orders/statistics?from=2026-12-14&to=2026-12-14` → `200`.
- Web `/`, `/orders`, `/settings`, `/live` → `200`; chunk `orders-DXUNaH7V.js` chứa
  `Lịch sử sửa xác nhận`, `Chốt nhận thiếu`, `receipts/adjustments`.
