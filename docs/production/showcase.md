# Bản showcase cho nhà tuyển dụng

Môi trường production thứ 2, tách hoàn toàn khỏi production thật (2026-12-29).

- Web: https://xtn-demo-web.vercel.app (Vercel project `xtn-demo-web`)
- API: https://xtn-demo-api.vercel.app (Vercel project `xtn-demo-api`)
- DB: Neon project `xtn-demo` (`mute-tree-67062668`, `aws-ap-southeast-1`),
  database `neondb` riêng, không chứa dữ liệu production.
- Tài khoản demo: `demo-admin` (ADMIN) và `demo-member` (DISTRIBUTOR), mật khẩu
  `XtnShowcase2026!`; hiển thị ngay trên trang đăng nhập và bấm để đăng nhập
  nhanh (`VITE_DEMO_LOGIN=true`, chỉ bật trên bản demo). `DATABASE_URL`/`JWT_SECRET`
  lưu ở `.local/showcase/` (không commit).
- Dữ liệu demo là dữ liệu tổng hợp (10 sản phẩm, 4 quà tặng kèm, 8 thành viên,
  29 đơn ở tuần 1–4, KPI 300.000đ/tuần, 3 công việc, 4 giao dịch quỹ).
- Cô lập: `DATABASE_URL` và `JWT_SECRET` riêng; `CORS_ORIGINS` chỉ mở cho web demo;
  web build với `VITE_API_BASE_URL` trỏ API demo và `VITE_ASSISTANT_SUSPENDED=true`
  để hiện widget Trợ lý như bản gốc nhưng khóa chat và báo “Dịch vụ AI đang tạm
  ngưng” (không gọi laptop/LLM production, ẩn trang quản trị Trợ lý AI).
- Code riêng cho demo nằm ở nhánh `demo/showcase`, không merge vào `main`.
- `FEATURE_GIFTS_ENABLED=true`; mặc định không bật mã đăng ký công khai.

## Cập nhật bản demo sau này

Không sửa `.vercel/project.json` của repo (đang trỏ production thật). Deploy từ
bản sao tạm:

```bash
rsync -a --exclude node_modules --exclude .vercel --exclude .env --exclude test \
  backend/ /tmp/xtn-demo-api/ && vercel --prod --yes --cwd /tmp/xtn-demo-api
rsync -a --exclude node_modules --exclude .vercel --exclude '.env*' --exclude dist \
  frontend/ /tmp/xtn-demo-web/ && vercel --prod --yes --cwd /tmp/xtn-demo-web
```

Lần đầu cần `vercel link --yes --project xtn-demo-api --cwd /tmp/xtn-demo-api`
(tương tự cho web). API tự chạy migration additive trong `vercel-build`.
Mọi thay đổi dữ liệu trên bản demo chỉ tác động DB demo dùng chung cho mọi người
xem; muốn dữ liệu sạch thì tạo lại database demo rồi seed lại.
