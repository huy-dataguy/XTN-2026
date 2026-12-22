# Kiểm chứng deploy — ẩn lợi nhuận với live công khai và thành viên (2026-12-22)

- Commit: `fdedd86` — `Hide profit from public live and member fundraising views`.
- API production: `https://xtn-api.vercel.app` (`dpl_7MHe3o7QodcCvzCmrPSWFx6mrzpw`).
- Web production: `https://volunteer-vovinam-hcmute.vercel.app` (`dpl_5AunVF1osn5kGGEEPjkyqfLv73sF`).

## Thay đổi

- `GET /api/v1/public/fundraising`: bỏ hoàn toàn trường `contribution` khỏi
  `totals`, `weeks[].totals`, `weeks[].groups`, `groups`, `members`.
- `GET /api/v1/analytics/fundraising`: với tài khoản không phải `ADMIN` (thành
  viên/chiến sĩ) bỏ `contribution`; quản trị vẫn nhận đủ.
- `GET /api/v1/analytics/weekly`: với tài khoản không phải `ADMIN` bỏ
  `contribution`, `grossProfit`, `cogs`, `damageCost`, `giftCost` ở dòng, tổng
  thành viên và tổng kỳ.
- Web `/` (thành viên) và `/live` (công khai) ẩn thẻ **Lãi đóng góp**, cột
  **Lãi đóng góp** trong bảng tuần và dòng **Lãi** trên bảng xếp hạng; quản trị
  vẫn thấy.

## Smoke production

- `GET /health/ready` → `200 ready`.
- `GET /api/v1/public/fundraising?from=2026-12-07&to=2026-12-14` → `200`,
  `revenue=13907000`, không có bất kỳ khóa `contribution` nào trong toàn bộ JSON.
- Đăng nhập quản trị; `GET /api/v1/analytics/fundraising?from=2026-12-07&to=2026-12-14`
  → `200`, `revenue=13907000`, có `contribution=6520000`.
- Web `/`, `/live` → `200`; bundle `fundraising-Hdqr2pCJ.js` có logic `showProfit`.

## Kiểm chứng cục bộ

- Unit test backend: 8 pass, 1 skip (integration).
- Integration PostgreSQL: 40/40 pass, có assertion public/member không còn
  `contribution` (và member weekly không còn trường lãi/giá vốn), admin vẫn có.
- Frontend: typecheck, lint, build đạt.
