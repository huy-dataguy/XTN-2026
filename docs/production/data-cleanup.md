# Dọn dữ liệu trước một mốc ngày

Công cụ: `backend/scripts/cleanup-before.js`. Mặc định chỉ đọc (dry-run), không
xóa gì. Không chạy trên production khi chưa có backup/branch Neon và chưa đối
soát số liệu.

## Trước khi chạy

1. Tạo branch/backup Neon cho database production và kiểm tra có thể restore.
2. Ghi lại số đơn, báo cáo, tồn kho, reserved và số dư quỹ hiện tại.
3. Chạy dry-run, lưu output vào evidence (không chứa secret).
4. Không commit file backup hoặc URI database.

```bash
cd backend
export DATABASE_URL='postgresql://...'
npm run cleanup:before -- --before=2026-12-01 --scope=operational
```

`--before` dùng ngày Việt Nam; mốc là `00:00:00+07:00` của ngày đó, nên dữ liệu
trước ngày 1/12/2026 là các bản ghi có `created_at < 2026-12-01T00:00:00+07:00`.

## Hai phạm vi

### `--scope=operational` (an toàn)

Chỉ xóa sổ quỹ, công việc, audit và command trước mốc:

`statements`, `tasks`, `audit_events`, `commands`.

Không đụng đơn, báo cáo, tồn kho, tài khoản hay sản phẩm.

### `--scope=ledger` (cần đối soát)

Xóa thêm đơn, biên nhận, bản ghi hoàn tác biên nhận, báo cáo, biến động kho,
kỳ, member-period và lịch sử KPI trước mốc. Trước khi xóa, công cụ:

- trả lại `reserved` cho các đơn chưa nhận đủ bị xóa;
- chặn nếu còn bất kỳ đơn/biên nhận/báo cáo/biến động/kỳ nào từ mốc trở đi,
  vì xóa lịch sử trước mốc có thể làm lệch tồn và số liệu hiện tại;
- chỉ chạy tiếp khi có `--force` sau khi đã đối soát, hoặc khi toàn bộ dữ liệu
  sổ kho đều trước mốc (trường hợp reset sạch).

## Ghi dữ liệu

Khi dùng `--apply`, phải chỉ định nơi lưu backup JSON hoặc chấp nhận rõ ràng
không backup:

```bash
npm run cleanup:before -- \
  --before=2026-12-01 \
  --scope=operational \
  --apply \
  --backup=/tmp/xtn-cleanup-2026-12-01.json
```

File backup chứa dữ liệu nghiệp vụ trước mốc; phải bảo vệ và xóa theo chính
sách lưu trữ. Chạy lại cùng tham số là idempotent: chỉ còn bản ghi trước mốc
chưa bị xóa.

## Tài khoản và sản phẩm

Script không xóa `users` và `products` để tránh mất danh mục đang dùng và làm
sai tham chiếu lịch sử. Xóa tài khoản dùng nút Xóa trong trang Đội ngũ (admin):

- tài khoản chưa có đơn/báo cáo/kho: xóa hẳn;
- tài khoản đã có lịch sử: tombstone, không đăng nhập, ẩn khỏi danh sách, giữ
  mã tham chiếu cho thống kê.

Nếu cần xóa cả tài khoản cũ trước mốc, phải xử lý riêng sau khi đối soát; không
đưa vào script tự động để tránh xóa nhầm quản trị viên đang dùng.
