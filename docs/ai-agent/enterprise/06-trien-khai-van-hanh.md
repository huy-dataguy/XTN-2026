# 06 — Triển khai, vận hành, scale

Cập nhật 2026-12-24.

## 1. Thành phần cần chạy

| Thành phần | Vai trò | Ghi chú |
|---|---|---|
| XTN web (`frontend/`) | UI + assistant panel | Vercel như hiện tại; set `VITE_ASSISTANT_URL` trỏ assistant public HTTPS |
| XTN API (`backend/`) | Source of truth | Vercel + Neon hiện tại; không đổi |
| Assistant (`assistant/`) | FastAPI + LangGraph | Container/VM/Cloud Run; cổng 8300; **không** serverless Vercel |
| Assistant PostgreSQL | State/quota/audit/checkpoint | DB hoặc schema riêng; không dùng chung quyền DB XTN |

## 2. Cấu hình production

`.env` assistant (ví dụ, không commit):

```dotenv
APP_ENV=production
HOST=0.0.0.0
PORT=8300
ALLOWED_ORIGINS=https://volunteer-vovinam-hcmute.vercel.app
REQUIRE_ORIGIN=true
XTN_API_BASE=https://xtn-api.vercel.app
DATABASE_URL=<neon-assistant-db-url>
OPENAI_API_KEY=<secret-manager>
OPENAI_BASE_URL=<provider-base-url>
OPENAI_MODEL=opencode-go/deepseek-v4.1-flash
# OPENCODE_SESSION_ID nếu provider yêu cầu
LLM_MAX_TOKENS=1800
LLM_MAX_TOOL_ROUNDS=6
SCOPE_GUARD_MODE=hybrid
RATE_LIMIT_PER_MINUTE=12
DAILY_REQUEST_LIMIT=150
DAILY_TOKEN_LIMIT=1000000
MAX_MESSAGE_CHARS=2500
PROPOSAL_TTL_MINUTES=15
```

Frontend build env:

```dotenv
VITE_API_BASE_URL=https://xtn-api.vercel.app/api/v1
VITE_ASSISTANT_URL=https://<assistant-domain>
VITE_ASSISTANT_ENABLED=true
```

Lưu ý:
- Không đặt `OPENAI_API_KEY`/`OPENAI_BASE_URL` trong `VITE_*`.
- `ALLOWED_ORIGINS` không được `*`; middleware so khớp tuyệt đối.
- `DATABASE_URL` phải là DB/schema riêng; assistant tự tạo bảng `assistant_*`
  và checkpoint khi startup (`lifespan`).
- Bật HTTPS/reverse proxy; `TRUST_PROXY` nếu cần lấy IP thật cho log.

### Phương án local laptop + Tailscale Funnel (đang dùng)

Khi web/API XTN vẫn chạy production trên Vercel nhưng assistant chạy trên laptop:

```text
Browser (web Vercel HTTPS)
  └─ Bearer XTN JWT → https://<machine>.<tailnet>.ts.net:10000 (Tailscale Funnel)
                          └─ laptop uvicorn 127.0.0.1:8300
                               ├─ assistant DB riêng (Docker Postgres local)
                               └─ XTN API production (https://xtn-api.vercel.app)
```

- Tailscale Funnel chỉ mở HTTPS ở cổng **443 / 8443 / 10000**; dùng cổng **10000**
  để không đụng mapping khác trên máy. Cấu hình funnel lưu trong tailscaled, tự
  khôi phục sau reboot.
- Assistant trên laptop dùng `EnvironmentFile` riêng ngoài repo (`.local/assistant/production.env`,
  chmod 600, đã ignore) với `XTN_API_BASE=https://xtn-api.vercel.app`,
  `REQUIRE_ORIGIN=true`, `ALLOWED_ORIGINS` gồm domain web Vercel và local dev.
- Autostart dùng systemd user service `xtn-assistant.service` (`Restart=always`)
  + container PostgreSQL assistant `restart=unless-stopped`; user có `Linger=yes`
  nên tự chạy khi mở máy. Unit gọi `docker start` DB trước khi start uvicorn.
- Frontend production **không gọi assistant khi panel chưa mở**; nếu laptop tắt,
  web/API vẫn hoạt động bình thường, chỉ khi bấm mở Trợ lý mới báo không khả
  dụng kèm nút Thử lại. Production build phải đặt `VITE_ASSISTANT_URL` trỏ URL
  Tailscale; thiếu biến này thì widget tự ẩn (không fallback về localhost).
- Set `VITE_ASSISTANT_URL=https://<machine>.<tailnet>.ts.net:10000` trên Vercel
  trước khi deploy web; không đưa `OPENAI_API_KEY` vào Vercel/`VITE_*`.

## 3. Build & chạy container

```bash
cd assistant
docker build -t xtn-assistant:1.0.0 .
docker run --rm -p 127.0.0.1:8300:8300 --env-file .env xtn-assistant:1.0.0
# hoặc
docker compose -f compose.yaml up -d --build
```

Health: `GET /health/live` → `{"status":"ok"}`; `GET /health/ready` → kiểm tra
`SELECT 1` DB assistant. Startup tạo schema + checkpointer tables idempotent.

## 4. Migration / thay đổi contract

- Thêm/sửa API XTN: cập nhật `assistant/scripts/build_catalog.py` → chạy
  `python assistant/scripts/build_catalog.py` → review diff JSON → chạy test
  `test_catalog_covers_all_xtn_routes` (đọc Express router thật) → deploy.
- Không cần đổi tool/graph/frontend khi chỉ thêm operation vào catalog.
- Thay đổi schema DB assistant: `init_schema()` dùng `CREATE TABLE IF NOT EXISTS`;
  với thay đổi cột cần migration script riêng trước khi deploy (chưa có dữ liệu
  production ở bản này).

## 5. Quota & chi phí — tuning

| Biến | Mặc định | Gợi ý |
|---|---|---|
| `RATE_LIMIT_PER_MINUTE` | 12 | 6–12 cho CLB; giảm nếu abuse |
| `DAILY_REQUEST_LIMIT` | 150 | ~5–10/người/ngày thực tế; dùng governance để chỉnh |
| `DAILY_TOKEN_LIMIT` | 1000000 | Đo từ `admin/usage`; 1 câu hỏi đọc nặng có thể 10–30k token do tool; giảm về 300k nếu muốn tiết kiệm chặt |
| `LLM_MAX_TOKENS` | 1800 | 1200–2000 đủ câu trả lời; cao hơn tốn quota |
| `LLM_MAX_TOOL_ROUNDS` | 6 | 4–6; thấp hơn giảm chi phí |
| `TOOL_RESULT_MAX_BYTES/ITEMS` | 16000/30 | Giảm nếu output lớn thường gặp |
| `PROPOSAL_TTL_MINUTES` | 15 | 10–20 |

Theo dõi `assistant_usage_event`/`assistant_tool_log`/`assistant_action_log`;
`GET /api/v1/assistant/admin/usage?days=7` cho ADMIN. Cảnh báo khi blocked tăng
đột biến hoặc token/user tăng.

## 6. Scale roadmap

1. **Hiện tại (1–vài instance)**: Postgres advisory lock + usage event count
   chống double-spend quota, service stateless; thêm container sau LB cùng DB.
2. **Nhiều instance tải cao**: Redis sliding-window cho RPM; partition
   `assistant_usage_event` theo tháng; archive/delete chi tiết cũ (giữ daily);
   connection pooler (PgBouncer/Neon pooler); cache `/auth/me` bằng Redis.
3. **Gateway hóa**: đặt assistant sau API gateway (auth, IP rate limit, WAF);
   có thể tách LLM gateway nội bộ (chỉ service này giữ key, routing/fallback/
   spend cap); model classifier rẻ riêng.
4. **Tool registry lớn**: khi catalog hàng nghìn operation, thay search O(n)
   bằng BM25 index/embedding nội bộ; vẫn giữ 5 meta-tool; thêm versioning
   (`version` trong JSON, chọn theo thời điểm deploy XTN API).
5. **Observability**: OpenTelemetry metrics (LLM latency, token/user, tool error
   rate, refused rate, proposal confirm rate), trace request-id xuyên XTN API;
   alert quota/LLM error/DB.

## 7. Rollout & rollback

- Rollout: deploy assistant container + DB trước → smoke `/health/ready` →
  cấu hình `VITE_ASSISTANT_URL` trên web preview/domain → kiểm tra panel admin/
  member → bật chính thức.
- Rollback nhanh: đặt `VITE_ASSISTANT_ENABLED=false` redeploy web (ẩn panel) hoặc
  tắt container assistant; dữ liệu XTN không bị ảnh hưởng vì mọi ghi đi qua API
  XTN với kiểm tra riêng.
- Đổi key/revoke: cập nhật secret env, restart container; token XTN user vẫn chỉ
  có phiên của họ; confirm re-verify fresh.

## 8. Xử lý sự cố nhanh

| Triệu chứng | Kiểm tra |
|---|---|
| UI báo “Không kết nối được trợ lý” | `curl /health/ready`; container sống; `VITE_ASSISTANT_URL`; Origin có trong `ALLOWED_ORIGINS` |
| 401 `SESSION_EXPIRED` | JWT XTN hết hạn/đổi mật khẩu/disable; đăng nhập lại |
| 429 `QUOTA_EXCEEDED`/`RATE_LIMITED` | Xem `/assistant/usage`; tăng quota qua env nếu có yêu cầu mới; chờ reset ngày VN |
| 403 `ORIGIN_NOT_ALLOWED` | Kiểm tra domain web trong `ALLOWED_ORIGINS`, `REQUIRE_ORIGIN` |
| Nhiều `refused`/blocked | Xem `admin/usage`; có thể đang bị lạm dụng; giảm quota/tắt model key |
| Confirm 409 `STATE_CONFLICT`/`PROPOSAL_EXPIRED` | Dữ liệu XTN đã đổi/proposal hết hạn; tạo proposal mới; không replay |
| Confirm lỗi 400 `IDEMPOTENCY_REQUIRED` | Key phải khớp `^[\w-]{8,128}$`; hiện dùng `assistant-<uuid>` |
| LLM chậm/timeout | `LLM_TIMEOUT_SECONDS`; provider status; retry UI; fallback provider |
| Không có dữ liệu trên UI sau confirm | React Query invalidate sau confirm; hard reload; kiểm tra action log |

## 9. Backup & retention

- Backup DB assistant theo chính sách Neon/PG hiện có; không cần backup checkpoints
  nếu chấp nhận mất lịch sử hội thoại (messages vẫn lưu riêng).
- Dọn định kỳ `assistant_usage_event`/`assistant_tool_log`/`assistant_action_log`
  cũ (> 90/180 ngày tùy nhu cầu audit), xóa proposal hết hạn cũ; giữ bảng daily
  usage dài hạn cho báo cáo.
