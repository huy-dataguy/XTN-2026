# Trạng thái và bàn giao XTN

Cập nhật 2026-12-26 (sửa doanh thu tuần theo tuần đặt hàng + bấm ban xem thành
viên đóng góp): phát hiện `weeklyOrderRevenue` vẫn gom doanh thu theo **tuần
duyệt đơn** (`approved_at`) trong khi tuần cấu hình, KPI, thống kê đơn và nhãn
tuần trên trang Thành tích dùng **tuần đặt hàng đã chọn** (`order_week_start`).
Trên production, các đơn đặt Chủ nhật cho Tuần 3 nhưng duyệt trong Tuần 2 bị
cộng nhầm sang Tuần 2 (tổng toàn kỳ không đổi): trước sửa Tuần 1/2/3 =
4.800.000 / 10.509.000 / 7.279.000đ; sau sửa = 4.830.000 / 9.107.000 /
8.651.000đ (tổng 22.588.000đ), đúng theo tuần đặt của 136 đơn hiện có. Sửa
`repository.weeklyOrderRevenue` ưu tiên `orders.order_week_start` (mọi đơn
production đã có snapshot), chỉ fallback tuần duyệt cho đơn cũ không có snapshot
để giữ tương thích. Bổ sung `orderCount` và `weeks[].members` (doanh thu, số
đơn, sản phẩm, lãi nếu quyền ADMIN) vào API `/analytics/fundraising` và
`/public/fundraising` (vẫn ẩn lãi với không phải ADMIN), không đổi
`contracts/requests.v1.json`. Trang Thành tích không thêm panel riêng: trong
mục **Thi đua tập thể / Xếp hạng ban**, bấm vào từng ban (kể cả top 3) sẽ xổ
bảng thành viên đóng góp doanh thu của ban đó kèm số đơn, sản phẩm, lãi (chỉ
ADMIN) và dòng **Tổng cộng** khớp doanh thu ban; bấm lại để thu gọn. Trong bảng
thành viên của ban, bấm trực tiếp vào dòng thành viên (không cần nút Xem đơn,
không lặp lại dòng tổng/hướng dẫn ở đầu chi tiết) để mở popup đơn của thành viên
đó; nút **Xem tất cả đơn của ban** (ADMIN) mở popup danh sách đơn đã nhận của cả
ban (lọc đúng các tuần thành viên thuộc ban), dòng thiếu tô vàng, tổng popup
khớp đúng doanh thu/số đơn/sản phẩm của ban. Đã bỏ
bảng **Kết quả từng tuần**; chip lọc chỉ còn **Toàn bộ tuần** + **Tuần 1..N**
theo đúng số tuần cấu hình, vẫn cho chọn khoảng ngày tùy ý trong phạm vi cấu
hình. Trong **Thi đua cá nhân**, bấm vào từng thành viên mở popup **Chi tiết đơn**
(gọi `GET /api/v1/analytics/fundraising/member-orders`, chỉ ADMIN xem mọi người,
thành viên chỉ xem đơn của chính mình) liệt kê đơn đã nhận theo tuần đặt, sản
phẩm thực nhận × giá, tổng doanh thu/số đơn/sản phẩm khớp hạng thành viên.
Dòng sản phẩm thực nhận thiếu so với số đặt (kể cả nhận 0) được tô nền vàng
kèm nhãn **Thiếu N** để dễ đối soát. Trang Đơn cấp hàng: bộ lọc ban + tìm kiếm
được gom vào header từng panel thống kê (cùng dòng tiêu đề), bỏ các đoạn mô tả
dài dư thừa ở các tab Đã nhận/Chưa đặt/Chưa đạt KPI/Quà tặng kèm; thanh lọc
tuần + chọn tuần + lọc + nút xuất CSV nằm chung một dòng với tiêu đề panel
(xuống dòng gọn ở màn nhỏ, giữ 1 dòng từ 1280px); thanh lọc tuần + tìm khách
hàng của tab vận hành nằm cùng một dòng. Kiểm
chứng: backend unit 9 pass (1 skip do thiếu TEST_DATABASE_URL); 41/41
test tích hợp PostgreSQL trên database `xtn_test_codex` tạm (thêm kiểm tra doanh
thu đơn duyệt Tuần 1 nhưng đặt Tuần 2 vào đúng Tuần 2, có `week.members` và
`orderCount`; đã xóa database test sau khi chạy); frontend typecheck/lint/build
pass; Playwright local với dữ liệu mẫu 1440px/390px xác nhận không còn panel
Nguồn doanh thu, bấm ban trong Xếp hạng ban xổ bảng thành viên/tổng cộng đúng
và thu gọn lại được, không tràn ngang, không lỗi console. Đã restart API local
`:5000` và Vite `:5173` bằng code mới. Để kiểm tra
bằng dữ liệu thật, đã kéo nguyên trạng 25 bảng / 3.772 dòng từ Neon production
vào PostgreSQL local `xtn_local` (đối chiếu count từng bảng khớp; không ghi
ngược production; backup `xtn_local` cũ ở
`/tmp/opencode/xtn_local_backup_before_prod_import.dump`); gọi local API xác
nhận tổng 22.588.000đ và Tuần 1/2/3 = 4.830.000 / 9.107.000 / 8.651.000đ, public
vẫn không có `contribution`; Playwright local với tài khoản admin production
xác nhận không còn panel Nguồn doanh thu, chip lọc chỉ còn Toàn bộ tuần/Tuần
1..7, Tuần 2 bấm ban **Sự Kiện** xổ đúng thành viên/tổng cộng và bấm
**Truyền Thông** xổ đúng Vũ Lê Thi Phúc; bấm từng thành viên mở popup chi tiết
đơn (Hạnh Nhân tổng 3.166.000đ, Vũ Lê Thi Phúc Tuần 2 1.870.000đ/2 đơn); tài
khoản thành viên chỉ xem được đơn của mình (bấm người khác báo chặn); mobile
390px không tràn ngang, không lỗi console. Đã commit `74a8708` và push `main`;
deploy production ngày 2026-12-26: API
`https://xtn-api.vercel.app` (`dpl_4LUwNy15e8SRt4vKPbkNBnnyqLxA`, migration
`schema-ready` 25 bảng), web `https://volunteer-vovinam-hcmute.vercel.app`
(`dpl_3GpUitfYT6hebLzC4dmGbFLECA7k`). Smoke production: `/health/ready` ready;
`/public/fundraising` trả tổng 22.588.000đ, 88 đơn, 2.229 sản phẩm, Tuần
1/2/3 = 4.830.000 / 9.107.000 / 8.651.000đ, public không có `contribution`;
Playwright production với admin xác nhận trang chủ không còn Nguồn doanh thu /
Kết quả từng tuần, chip Toàn bộ tuần + Tuần 1..7, Tuần 2 = 9.107.000đ, bấm ban
Tài Chính mở 7 đơn/1.873.000đ, popup Hạnh Nhân 3 đơn, `/orders` tab Đã nhận có
week picker + nút Xuất CSV cùng header, mobile 390px không tràn ngang/không lỗi
console.

Cập nhật 2026-12-24 (deploy trợ lý AI + Noel): đã push `main` đến `0c9bc57`
(`7f53dc1` trang `/assistant` chỉ còn Sử dụng & hạn mức, `d04ddea` gọn nút hàng,
`fc24935`/`0c9bc57` giữ SSE và tự phục hồi câu trả lời khi stream rớt). Deploy
API `dpl_52VZ3yBUKmTmAvwhKUSQKkFYxSGz` (alias https://xtn-api.vercel.app, migration
`schema-ready` 25 bảng), web `dpl_DUYzkRKJKAucn4CdUGth2qhv6V9N` (alias
https://volunteer-vovinam-hcmute.vercel.app), restart `xtn-assistant.service`
active/ready. Smoke production: `/health/ready` ready, `/public/config` trả
`gifts:true, noel:true`, `/assistant/admin/overview` qua Funnel trả 401 khi chưa
đăng nhập, web `/`, `/settings`, `/orders`, `/live`, `/assistant` đều 200, bundle
chứa **Trợ lý AI** và hiệu ứng Noel.

Cập nhật 2026-12-24 (bật/tắt hiệu ứng Noel trong Cấu hình): thêm mục **Hiệu ứng
Giáng sinh (Noel)** ở đầu trang **Cấu hình** (`/settings`, chỉ ADMIN) với trạng
thái **Đang bật / Đang tắt** và nút **Tắt hiệu ứng / Bật hiệu ứng**. Cờ được lưu
bền trong bảng mới `app_settings` (`features.noel.enabled`, mặc định bật, có
`revision`/`updated_by`/`updated_at`), trả qua `GET /api/v1/public/config`
(`features.noel`) và quản trị qua `GET /api/v1/settings/features`,
`PUT /api/v1/settings/noel` (`{enabled, version}`, kiểm tra `VERSION_CONFLICT`,
chỉ ADMIN, ghi audit); frontend ẩn hoàn toàn hiệu ứng khi tắt và vẫn tự ẩn ngoài
mùa (tháng 12–5/1) hoặc khi `prefers-reduced-motion`. Đã cập nhật capability
catalog trợ lý (`settings.features`, `settings.noel.update`) và
`contracts/requests.v1.json`. Kiểm chứng: 41/41 test tích hợp PostgreSQL (thêm
test bật/tắt, phân quyền, version conflict, public config), backend unit test,
frontend typecheck/lint/build pass; Playwright local với API thật xác nhận tuyết
tắt ngay khi bấm **Tắt hiệu ứng**, bật lại hiển thị lại, public config đổi theo,
mobile 390px không tràn ngang.

Cập nhật 2026-12-24 (trang quản trị Trợ lý AI — chỉ Sử dụng & hạn mức): trang
`/assistant` (menu **Trợ lý AI**, chỉ ADMIN) chỉ còn phần **Sử dụng & hạn mức**:
tổng quan yêu cầu/token hôm nay và theo 1/7/30 ngày, bảng từng thành viên với
tiến độ hạn mức yêu cầu/token, số phiên/tin nhắn, hoạt động cuối; sửa hạn mức
riêng từng người hoặc về mặc định; đặt lại bộ đếm hôm nay. Đã bỏ tab/filter
**Lịch sử chat** theo yêu cầu (không còn UI lẫn API ADMIN
`/admin/sessions*`; dữ liệu chat của thành viên vẫn ở panel trợ lý của họ).
Assistant service thêm bảng `assistant_user_quota` (ghi đè hạn mức theo user, áp
dụng ngay trong `admit_chat`/`reserve_tokens` và `/usage`) và API ADMIN:
`GET /admin/overview`, `PUT /admin/members/{userId}/quota`,
`POST /admin/members/{userId}/reset-usage` (kiểm tra role ADMIN phía server, CORS
thêm PUT). URL state chỉ còn `days`; route ẩn với non-admin. Kiểm chứng:
assistant pytest 65/65 pass (quyền admin, hạn mức riêng, reset), frontend
typecheck/lint/build pass; Playwright local với tài khoản `preview`: xem tổng
quan, sửa rồi trả hạn mức về mặc định, mobile 390px không tràn ngang, không lỗi
console. Lưu ý local: instance trợ lý local chạy riêng cổng 8301 trỏ API local
(`XTN_API_BASE=http://127.0.0.1:5000`, DB `assistant_local`) và
`frontend/.env.local` trỏ `VITE_ASSISTANT_URL=http://127.0.0.1:8301`; không đổi
assistant production trên 8300.

Cập nhật 2026-12-24 (sửa lỗi bật/tắt Noel local): backend local chưa chạy
migration `app_settings` và còn tiến trình cũ nên `/public/config` không trả
`features.noel`, khiến hiệu ứng bị ẩn và mục Cấu hình báo lỗi. Đã chạy
`npm run migrate` trên `xtn_local` (tạo `app_settings`, seed
`features.noel.enabled=true`) và khởi động lại API local `:5000`; xác nhận
`/public/config` trả `{gifts:true,noel:true}`, tuyết/garland hiển thị lại và
toggle trong Cấu hình hoạt động.

Cập nhật 2026-12-24 (hiệu ứng Giáng sinh theo mùa): thêm lớp trang trí mùa
`frontend/src/shared/winter.tsx` (CSS trong `index.css`) gồm tuyết rơi trên một
canvas duy nhất (~100 bông desktop, tối đa 120, tối thiểu 28 bông trên mobile;
khoảng 60% là bông tuyết ngôi sao 6 cánh / tinh thể có nhánh với kích thước và
góc quay khác nhau, xen bông tròn; dừng khi ẩn tab), dây đèn garland uốn cong
võng xuống thành 4 nhịp (2 nhịp trên mobile) thay vì đường thẳng. Đã bỏ nhãn
**Mùa Giáng sinh** và nút bật/tắt để giao diện chỉ còn hiệu ứng nền. Chỉ tự bật
trong mùa (tháng 12 và 1–5/1), toàn bộ lớp phủ `pointer-events: none` và nằm dưới
trợ lý/hộp thoại nên không chặn thao tác; tự tắt hoàn toàn khi
`prefers-reduced-motion: reduce`; không dùng âm thanh hay ảnh tải thêm. Đã kiểm
chứng typecheck/lint/build, Playwright local 1440/390px (không tràn ngang,
reduced-motion ẩn hiệu ứng, không lỗi console) và chạy local Vite 5173 + API
5000 + PostgreSQL `xtn-pg-local`/`xtn_local`.

Cập nhật 2026-12-24 (sửa lỗi đặt đơn kèm quà tặng kèm từ trợ lý): tái hiện lỗi
hỏi đặt 10 bánh tráng sate tỏi + 10 thạch dừa thì form chỉ có sản phẩm, không có
quà. Nguyên nhân: backend assistant tạo proposal đúng (`payload.gifts` có
`giftItemId`/`giftName`/`quantity`) nhưng frontend `draftSeedFromProposal` bỏ
`gifts` khỏi `OrderDraftSeed`, và `OrderDialog` chỉ khởi tạo quà từ `editing`.
Đã sửa (commit `af128e6`): `OrderDraftSeed` thêm `gifts`; `draftSeedFromProposal`
+ fallback `runPageUi` giữ quà; `OrderDialog` khởi tạo `giftQuantities`/quà tự
tạo từ `initialDraft.gifts`, gom trùng số lượng, gồm quà không còn trong danh
mục, và key remount có cả quà; catalog `orders.create` bỏ `minItems:1` của `items`
+ ghi chú `gifts.list`/`giftItemId` (đơn chỉ gồm quà `items:[]`); prompt +
docstring `propose_xtn_action` yêu cầu đọc `gifts.list`, truyền `gifts`, không
bỏ quà. Kiểm chứng: pytest assistant 62/62; frontend typecheck/lint/build pass;
Playwright thật (Vite 5173 + XTN API local 5000 + assistant 8301 + LLM thật,
member `lab_member`): hỏi đặt 10 bánh tráng sate tỏi + 10 thạch dừa → form điền
sẵn 10/10, POST `/api/v1/orders` gửi `gifts:[{giftItemId thạch dừa, quantity:10}]`,
đơn tạo trên clone local có đủ `[('Bánh tráng sate tỏi', 10)]` + `[('thạch dừa', 10)]`,
không lỗi console; đơn chỉ gồm 10 mì trẻ em → proposal `items:[]`, `gifts` mì trẻ
em ×10. Deploy web production: Vercel `dpl_9kKbUTsgkNUxGSXhFCEf51kjhPMX`, alias
https://volunteer-vovinam-hcmute.vercel.app (bundle production chứa
`datalab.tailcba9a1.ts.net:10000`, `/` và `/orders` 200); restart local
`xtn-assistant.service` active, `/health/ready` local + Tailscale ready, thiếu/sai
Origin bị 403, E2E handbook qua Funnel ổn. Web/API Vercel: web đã deploy lại,
API không đổi.

Cập nhật 2026-12-24 (ẩn bước tra cứu + tự retry mạng cho assistant): panel Trợ lý
không hiển thị các bước tra cứu mặc định; mỗi tin nhắn có mục gập **Chi tiết tra
cứu (N bước)**, chỉ bấm mới mở. Frontend tự retry các request GET của assistant
tối đa 3 lần (chờ 600ms/1400ms, timeout 7s/lần) và SSE thử lại 1 lần sau 700ms
khi lỗi kết nối nhanh hoặc gateway 502/503/504 (không replay nếu đã chờ lâu để
tránh trùng tin nhắn); chỉ hiện lỗi sau khi hết retry. Kiểm chứng: frontend
typecheck/lint/build pass, assistant pytest pass.

Cập nhật 2026-12-24 (trợ lý hỏi đáp chiến dịch Xuân Tình Nguyện 2027): thêm kho
tri thức tĩnh `assistant/knowledge/xtn-2027.json` biên tập từ 2 Google Docs (biên
bản “HỌP CHIẾN SĨ XTN 2027 LẦN 2” + ghi chú nháp 5 tuần) và bài đăng tuyển chiến
sĩ (đăng ký, 80 chiến sĩ, form, liên hệ BCH); mỗi mục có nguồn/URL/priority và
`conflict` khi tài liệu mâu thuẫn (KPI tuần 1, mốc đặt hàng Thứ 7/CN — ưu tiên
priority 1 là biên bản lần 2). Thêm module `assistant/app/knowledge.py` (retrieval
token + bigram tiếng Việt không dấu, không embeddings, không gọi mạng) và tool cố
định thứ 6 `search_xtn_handbook` (index/entry/search, gắn nguồn + chính sách ưu
tiên, hint “không được bịa” khi không có dữ liệu). Cập nhật system prompt (tra
handbook cho quy định chiến dịch, phân biệt với dữ liệu vận hành thời gian thực
qua `read_xtn`, trích nguồn, nêu mâu thuẫn), scope guard (từ khóa chiến dịch,
REFUSAL_MESSAGE, classifier prompt) và nhãn bước SSE. Kiểm chứng: 61/61 test
assistant (`assistant/tests`, thêm `test_knowledge.py` 10 test) pass trên
PostgreSQL `assistant_test`; restart service local `xtn-assistant.service` active,
`/health/ready` ready; E2E thật qua HTTP + LLM thật (JWT production, Origin
production): hỏi KPI tuần 1/2 + ưu đãi mua 3 bánh tráng trả đúng số liệu biên bản
lần 2 kèm cảnh báo mâu thuẫn bản nháp, hạn đóng quỹ 17:00 CN + cú pháp
`[họ tên]_TUAN_[số tuần]` kèm nguồn, nhận bánh 15:00–17:00 Thứ 2 tại sân tập lái
khu E + đổi tối đa 5 sản phẩm/tuần, link đăng ký + số BCH; câu ngoài phạm vi
(thời tiết) bị từ chối không gọi main model. Tài liệu cập nhật: `assistant/README.md`,
`docs/ai-agent/enterprise/01,02,03,04,05,07,README`, `docs/standards/adoption.md`.

Cập nhật 2026-12-24 (tối ưu hiệu suất assistant cho web mượt hơn): thêm
`GET /api/v1/assistant/bootstrap` trả gộp usage + sessions (1 round-trip thay vì
2 khi mở panel); `POST /chat/stream` tự tạo session khi `sessionId` trống nên tin
nhắn đầu tiên không còn phải gọi tạo session trước (bớt 1 round-trip qua
Tailscale); frontend gom token stream theo nhịp ~50ms, memo hóa `MessageBubble`
và `Markdown`, preconnect DNS/TLS tới assistant khi hover/focus/bấm nút launcher,
thêm `Cache-Control: no-transform` cho SSE; vẫn giữ lazy-connect (không gọi
assistant khi load web). Kiểm chứng: 53/53 pytest assistant, frontend
typecheck/lint/build pass; service local restart và `/bootstrap` trả 401 khi
chưa đăng nhập, CORS production origin đúng.

Cập nhật 2026-12-24 (giảm báo network error oan cho assistant): frontend tăng
timeout request thường lên 12s và timeout mở kết nối SSE lên 30s (do lần đầu
mở phiên có thể phải chờ classifier + auth + qua Tailscale Funnel), đổi thông báo
lỗi thành “máy chạy trợ lý có thể đang tắt hoặc kết nối chậm”. Assistant local
vẫn chạy systemd, DB container `xtn-assistant-pg`, Tailscale Funnel `:10000`;
khi laptop tắt hẳn thì vẫn báo lỗi này là đúng, còn web/API XTN không bị ảnh
hưởng.

Cập nhật 2026-12-24 (deploy production Nhật ký + AI assistant local qua Tailscale):
đã commit `647a34f` trên nhánh `feat/copilot-xtn`, push và merge fast-forward vào
`main`, push `origin/main`. Deploy API production:
`dpl_D5yGqYB8KafMJJZaGH4TNoahFnTy` (`https://xtn-api.vercel.app`, migration
`schema-ready` 24 bảng, additive); deploy web production:
`https://vvnspkt-xtn2026-8kayge9sz-dataguys-projects-119d2f07.vercel.app` alias
`https://volunteer-vovinam-hcmute.vercel.app`, với Vercel Production env
`VITE_ASSISTANT_URL=https://datalab.tailcba9a1.ts.net:10000` (Tailscale Funnel
laptop; funnel cũ 443/8443 giữ nguyên). Smoke production: API `/health/live` ok,
`/health/ready` ready; `/public/config`, `/public/order-weeks`, `/public/fundraising`
200 và public fundraising vẫn không có `contribution`; `/order-weeks/logs`,
`/orders/receipt-logs` trả 401 khi chưa đăng nhập; web `/`, `/orders`, `/logs`,
`/settings`, `/live` đều 200; bundle production chứa URL Tailscale và panel
`Trợ lý XTN`; assistant local systemd `active` + DB container
`xtn-assistant-pg` running, HTTPS Tailscale `/health/ready` 200 đúng CORS origin
production, thiếu/sai Origin bị 403, thiếu token 401. Frontend chỉ gọi assistant
khi mở panel nên laptop tắt không ảnh hưởng web/API XTN.

Cập nhật 2026-12-24 (tách Nhật ký khỏi Cấu hình): giao diện log được tách khỏi
trang **Cấu hình** và tab **Lịch sử sửa xác nhận** của trang Đơn cấp hàng, gom
vào trang riêng `/logs` (**Nhật ký**, chỉ quản trị, menu Management). Trang có 2
tab: **Khóa/mở tuần & thay đổi đơn** và **Sửa xác nhận nhận hàng**; bộ lọc theo
tuần, loại thao tác, khoảng ngày và tìm kiếm (người thực hiện/khách/lý do/sản
phẩm/mã đơn), phân trang rõ tổng, thẻ log tóm tắt trạng thái/giá trị thay đổi và
mở chi tiết diff từng sản phẩm/quà. API `GET /order-weeks/logs` và
`GET /orders/receipt-logs` nhận thêm `action`, `search`, `fromDate`/`toDate`
(đi cặp) và `weekId` (receipt logs lọc qua đơn). Đã kiểm chứng typecheck, lint,
build frontend; chạy mock Playwright ở 1440/768/390/320px không lỗi/không tràn
ngang, lọc/tìm kiếm/xem chi tiết hoạt động, log không còn trong Cấu hình; backend
unit test + syntax check đạt và 40/40 test tích hợp PostgreSQL đạt. 

Cập nhật 2026-12-24 (rebuild AI assistant theo mô hình enterprise): thêm dịch vụ
`assistant/` (FastAPI + LangGraph + PostgreSQL riêng) với **capability catalog**
`contracts/xtn-capabilities.json` (64 operation: 25 read, 39 write; 11 route nhạy
cảm loại trừ có chủ đích), **5 tool cố định** (`search_capabilities`,
`describe_capability`, `read_xtn`, `propose_xtn_action`, `ui_control`) thay cho
tool-per-endpoint; test drift đối chiếu router Express thật. Thêm scope guard 2
lớp (rules + LLM classifier có cache), quota per-user (rate limit/phút, daily
request, daily token reserve-reconcile qua advisory lock), usage/tool/action
audit, `GET /assistant/admin/usage`; proposal HITL tách khỏi LLM:
`POST /proposals/{id}/confirm` re-check `/auth/me` tươi, claim atomic, gọi XTN API
bằng JWT người dùng với `Idempotency-Key: assistant-<proposalId>`; không có tool
ghi dữ liệu. Bao phủ đủ đọc/đề xuất ghi/điều hướng cho toàn bộ màn hình XTN
(orders, weeks, products/inventory, analytics/KPI/periods, gifts, team/tasks/tags/
groups, finance, audit; loại trừ auth/user-password/impersonate). Frontend dùng
panel custom `frontend/src/assistant/` (SSE, markdown an toàn, steps, thẻ
proposal, modal xác nhận generic, lịch sử phiên, hạn mức, responsive mobile,
a11y); `Orders` dùng `useAssistantPageBridge` + `OrderDialog initialDraft`,
consume proposal sau khi gửi đơn. Bundle chính 298 kB / gzip 94 kB. Kiểm chứng:
51/51 test backend assistant (`assistant/tests`, PostgreSQL riêng `assistant_test`,
gồm catalog drift/RBAC/scope/quota/proposal idempotent/cross-user/origin/SSE);
`frontend` typecheck/lint/build pass; chạy thật local với clone production
(`xtn-lab-pg`, XTN API local 5000, assistant 8300, Vite 5180) + LLM thật: scope
từ chối off-topic, đọc sản phẩm/đơn, tạo task/đơn qua proposal + confirm, member
không vượt quyền admin; Playwright desktop/mobile xác nhận panel, refusal, câu
trả lời bảng, modal xác nhận, form đơn điền sẵn số lượng 2, không lỗi console.
Tài liệu: `docs/ai-agent/enterprise/`; evidence local (không commit, chứa dữ liệu
clone): `.local/assistant-evidence/`. Chưa deploy production, chưa commit. Lỗi đã
gặp & sửa trong kiểm chứng: Idempotency-Key chứa `:` bị XTN từ chối → đổi dấu `-`;
preamble tiếng Anh trước tool call → buffer prefix trong graph + siết prompt;
token phình do gửi lại tool trace cũ → cắt history cũ khỏi prompt. Chưa build thử
Docker image/load test nhiều instance (xem `07-bang-chung.md`).

Cập nhật 2026-12-24 (assistant local qua Tailscale + tự chạy khi mở laptop):
assistant chạy trên laptop tại `127.0.0.1:8300`, expose public HTTPS qua
**Tailscale Funnel** cổng `10000` (`https://datalab.tailcba9a1.ts.net:10000`),
không đụng mapping funnel hiện có (443, 8443). Laptop dùng PostgreSQL riêng
trong Docker `xtn-assistant-pg` (`127.0.0.1:55444`, `restart=unless-stopped`,
volume `xtn-assistant-pg-data`), env production riêng ở
`.local/assistant/production.env` (không commit), `XTN_API_BASE` trỏ
`https://xtn-api.vercel.app`, `REQUIRE_ORIGIN=true`, origin gồm web production.
Autostart bằng systemd user unit `xtn-assistant.service` (enabled, `Restart=always`,
`ExecStartPre` khởi động DB container; user có `Linger=yes`). Frontend chỉ gọi
assistant khi user mở panel, có timeout 8s, báo “Trợ lý tạm thời không khả dụng”
và nút Thử lại; production build thiếu `VITE_ASSISTANT_URL` sẽ tự ẩn widget thay
vì fallback localhost. Web/API production không phụ thuộc assistant: tắt laptop
thì web vẫn bình thường. Đã kiểm chứng local: systemd service active/health
ready, Tailscale HTTPS `/health/ready` 200, CORS preflight đúng origin production,
thiếu Origin bị 403, sai Origin bị 403, thiếu token bị 401; frontend
typecheck/lint/build pass.

Cập nhật 2026-12-22 (ẩn lợi nhuận khỏi live công khai và thành viên): API
`GET /api/v1/public/fundraising` và `GET /api/v1/analytics/fundraising` cho tài
khoản không phải quản trị không còn trả trường `contribution` (lãi đóng góp) ở
`totals`, `weeks[].totals`, `weeks[].groups`, `groups` và `members`; quản trị
vẫn thấy đầy đủ. Tương tự `GET /api/v1/analytics/weekly` với thành viên đã bỏ
`contribution`, `grossProfit`, `cogs`, `damageCost`, `giftCost` khỏi từng dòng và
tổng. Trang **Thành tích thi đua** (`/`) với thành viên và trang công khai
`/live` chỉ hiển thị **Doanh thu** (bỏ thẻ **Lãi đóng góp**, cột **Lãi đóng góp**
trong bảng tuần và dòng **Lãi** trên bảng xếp hạng); quản trị vẫn thấy lãi. Đã
kiểm chứng unit test backend, 40/40 test tích hợp (bổ sung kiểm tra API công khai
và thành viên không có trường lãi, quản trị vẫn có), typecheck/lint/build
frontend. Đã deploy production ngày 2026-12-22: API
https://xtn-api.vercel.app (`dpl_7MHe3o7QodcCvzCmrPSWFx6mrzpw`) và web
https://volunteer-vovinam-hcmute.vercel.app
(`dpl_5AunVF1osn5kGGEEPjkyqfLv73sF`); smoke production xác nhận public
fundraising không còn khóa `contribution`, quản trị vẫn thấy lãi, `/` và `/live`
trả 200 với bundle `fundraising-Hdqr2pCJ.js`. Bằng chứng chi tiết:
`docs/redesign/evidence/hide-profit/deployment-2026-12-22.md`.

Cập nhật 2026-12-22 (cho phép mở lại tuần cũ + lưu lịch sử khóa/mở và thay đổi đơn):
tuần đã kết thúc vẫn tự động khóa, nhưng quản trị giờ có thể **mở lại** tuần cũ
bằng `POST /api/v1/order-weeks/:id/lock` (`{locked:false, version, reason}`) thay
vì bị chặn `ORDER_WEEK_ENDED`; trạng thái `reopened=true` giữ tuần mở cho tới khi
quản trị khóa lại (`locked=true` xóa `reopened`). Khi có tuần được mở lại, hộp
thoại tạo/sửa đơn của thành viên hiển thị danh sách chọn gồm tuần đang mở gần
nhất và các tuần đã mở lại (kèm nhãn **Mở lại**), mặc định vẫn là tuần đang mở gần
nhất; nếu không có tuần mở lại thì giao diện giữ nguyên chỉ hiển thị tuần đang mở
gần nhất. Bảng mới `order_week_logs` lưu từng lần **khóa/mở lại** (người thực
hiện, tên, lý do, trạng thái trước/sau) và mọi thay đổi đơn hàng trong tuần (tạo,
sửa, đổi trạng thái, đóng gói, xác nhận nhận hàng, sửa xác nhận, chốt nhận thiếu,
hoàn tác đợt nhận, ẩn/khôi phục đơn) kèm người thực hiện, khách hàng, trạng thái
và số liệu trước/sau; quản trị xem tại `GET /api/v1/order-weeks/logs`
(`weekId`, `limit`, `offset`) và mục **Lịch sử khóa/mở tuần & thay đổi** trong
trang Cấu hình (có lọc theo tuần). Trang Cấu hình hiển thị nhãn **Tự động khóa /
Đã khóa / Đã mở lại / Đang mở**, nút **Mở lại / Mở khóa / Khóa tuần** kèm lý do.
Schema thêm cột `order_weeks.reopened*` và bảng `order_week_logs`. Đã kiểm chứng
migration PostgreSQL local, unit test backend, 40/40 test tích hợp (gồm mở lại
tuần cũ, chặn đặt lại sau khi khóa lại, log người khóa/mở và thay đổi đơn), và
typecheck/lint/build frontend. Đã deploy production ngày 2026-12-22: API
https://xtn-api.vercel.app (`dpl_HvcZJb8DCa3aTne9rfxD34tK5TKC`, migration chạy
trong build `schema-ready` 24 bảng) và web
https://volunteer-vovinam-hcmute.vercel.app
(`dpl_EWx5gXKEHusL6guQD1P8JJB8eQ2j`); smoke production xác nhận `/health/ready`
`ready`, `/order-weeks` trả 7 tuần kèm `reopened`, `/order-weeks/logs` trả 200,
các trang web 200 và bundle có nút **Mở lại** cùng mục **Lịch sử khóa/mở tuần &
thay đổi**. Bằng chứng chi tiết:
`docs/redesign/evidence/order-week-reopen/deployment-2026-12-22.md`.

Cập nhật 2026-12-20 (xác nhận nhận thiếu/chốt thiếu, KPI thực nhận, log sửa xác nhận):
thêm trạng thái đơn `RECEIVED_SHORT` (Đã chốt nhận thiếu) cho đơn nhận thiếu
và không nhận bù; thao tác **Chốt nhận thiếu** (`POST /api/v1/orders/:id/short-close`,
có lý do/version) giải phóng phần hàng giữ chỗ còn thiếu và đưa đơn ra khỏi
danh sách chờ nhận. Đơn `PARTIALLY_RECEIVED` vẫn nhận bù thêm bằng xác nhận
nhận hàng; có thể chốt nhận thiếu bất cứ lúc nào. Bổ sung **Sửa xác nhận nhận
hàng** (`POST /api/v1/orders/:id/receipts/adjustments`) cho phép sửa số lượng
thực nhận lũy kế từng sản phẩm trên đơn đã nhận đủ/đang nhận thiếu/đã chốt
thiếu (kể cả bấm nhầm xác nhận đủ), chọn giữ chờ nhận bù hay chốt nhận thiếu;
hệ thống điều chỉnh tồn kho, giữ chỗ, bút toán điều chỉnh và tạo đợt nhận mới
khi tăng số lượng. Mọi lần sửa xác nhận, chốt nhận thiếu và hoàn tác đợt nhận
được ghi vào bảng `order_receipt_logs` (người sửa, thời gian, lý do, trạng thái
và số liệu trước/sau) và hiển thị ở tab riêng **Lịch sử sửa xác nhận** cho
quản trị (API `GET /api/v1/orders/receipt-logs`). Doanh thu chỉ tính khi đơn
đã chốt (`RECEIVED` hoặc `RECEIVED_SHORT`) và tính theo số lượng thực nhận ×
giá đơn; KPI thành viên và KPI tuần tính theo giá trị thực nhận
(`receivedQuantity × price`) của đơn đã duyệt, nên đơn nhận một phần đã tính
phần đã nhận và đơn chưa nhận tính 0. API đơn trả thêm `orderedQuantity`,
`receivedQuantity`, `receivedAmount` để xem lại đơn cũ thấy rõ đặt so với thực
nhận; giao diện hiển thị các số này và trạng thái chốt nhận thiếu. Schema thêm
bảng `order_receipt_logs` và giá trị trạng thái `RECEIVED_SHORT`; đã xuất lại
`contracts/requests.v1.json`. Đã kiểm chứng: chạy migration PostgreSQL tạm,
40/40 test tích hợp (thêm test nhận thiếu/chốt thiếu/nhận bù/sửa xác nhận bấm
nhầm/log diễn viên và doanh thu–KPI theo thực nhận), unit test backend,
typecheck/lint/build frontend. Đã deploy production ngày 2026-12-20: API
https://xtn-api.vercel.app (`dpl_5tyeJoznZdNdM3URPYFfSr3gqLbf`, migration chạy
trong build tạo bảng `order_receipt_logs`, 2 index, ràng buộc trạng thái có
`RECEIVED_SHORT`), web https://volunteer-vovinam-hcmute.vercel.app
(`dpl_HNnXZ2bmbnzHq4q8XugipVH5r5WW`). So sánh trước/sau deploy: 22/22 bảng
Neon trùng count + MD5 từng dòng (0 khác biệt; 113 đơn, 425 đợt nhận, 967
movement, 569 audit… giữ nguyên); chỉ thêm bảng/index/ràng buộc mới, không sửa
dòng dữ liệu nào. Bằng chứng chi tiết:
`docs/redesign/evidence/receipt-short-close/deployment-2026-12-20.md`.

Cập nhật 2026-12-20 (tự động khóa tuần cũ + chỉ hiện tuần đang mở gần nhất):
tuần đặt hàng đã kết thúc (ngày kết thúc trước ngày hôm nay theo giờ Việt Nam)
được xem là **đã khóa tự động** ngay cả khi quản trị chưa bấm khóa; API
`GET /api/v1/order-weeks` trả `locked=true`, `autoLocked=true` cho các tuần này.
Tuần cũ không thể đặt hoặc sửa đơn (`409 ORDER_WEEK_LOCKED`) và không thể mở
khóa lại (`409 ORDER_WEEK_ENDED`); quản trị vẫn khóa/mở khóa thủ công được các
tuần đang mở hoặc sắp tới. Trong hộp thoại tạo/sửa yêu cầu cấp hàng, thành viên
không còn thấy danh sách chọn tuần mà chỉ thấy đúng **tuần đang mở gần nhất**
(tuần hiện tại nếu mở, nếu không thì tuần mở kế tiếp), hệ thống tự gán tuần đó
nên không thể quên chọn hoặc chọn nhầm tuần cũ. Khi sửa đơn đang thuộc tuần đã
khóa, giao diện báo rõ và chuyển đơn sang tuần đang mở khi lưu. Trang Cấu hình
hiển thị nhãn **Tự động khóa** cho tuần đã kết thúc và ẩn nút mở khóa. Không đổi
schema hay công thức thống kê/KPI/doanh thu. Đã kiểm chứng typecheck/lint/build
frontend, unit test backend và test tích hợp mới (tuần cũ tự khóa, chặn tạo đơn,
chặn mở khóa) trên PostgreSQL tạm; 2 test tích hợp cũ vẫn lỗi y baseline mục
tiêu KPI/ngày tháng.

Cập nhật 2026-12-18 (quà tặng kèm trong đơn + tổng kết tuần + bật/tắt config):
thêm tính năng **quà tặng kèm** cho đơn hàng, bật/tắt bằng biến môi trường
`FEATURE_GIFTS_ENABLED` (mặc định tắt; backend trả cờ qua
`GET /api/v1/public/config`, web tự ẩn toàn bộ mục quà khi tắt và API quà trả
`403 FEATURE_DISABLED`). Quản trị quản lý danh mục quà riêng (không phải sản
phẩm, không ảnh hưởng tồn kho/giá trị đơn/KPI/doanh thu) trong tab **Quà tặng
kèm** của trang Kho & sản phẩm: thêm, sửa tên, ngừng/mở, xóa mềm và khôi phục.
Nhân viên cũng tạo được quà trong danh mục qua API (`POST /gift-items`), đồng
thời khi tạo/sửa đơn có mục **Quà tặng kèm** ở cuối đơn để chọn số lượng quà
trong danh mục hoặc thêm quà riêng bằng tên mà không cần sản phẩm; đơn được
phép **chỉ gồm quà tặng kèm** (không cần sản phẩm) khi tính năng bật, và quản
trị xác nhận đã giao quà để đơn chuyển `RECEIVED` không cần đợt nhận sản phẩm.
Đơn lưu snapshot `orders.gifts` (`giftItemId`, `giftName`, `quantity`); sửa đơn đang
chờ duyệt cập nhật được quà; quà đã ngừng/xóa vẫn giữ trên đơn cũ. Thống kê
đơn có thêm tab **Quà tặng kèm** tổng kết riêng từng tuần đặt hàng (tổng số
lượng, số loại quà, số thành viên, số đơn có quà; chi tiết từng quà và từng
thành viên; xuất CSV). `GET /api/v1/orders/statistics` trả thêm
`weeks[].gifts/giftOrders/giftMembers/giftQuantity` và `totals.gift*`, tính
đơn chưa hủy/từ chối và chưa ẩn (gồm cả đơn chờ duyệt), tôn trọng
`createdFrom/createdTo`. Schema mới: bảng `gift_items` và cột
`orders.gifts jsonb`; API `GET/POST /api/v1/gift-items`,
`PUT/DELETE /api/v1/gift-items/:id`, `POST /api/v1/gift-items/:id/restore`.
Đã kiểm chứng migration, typecheck/lint/build frontend, test cấu hình cờ, test
tích hợp mới cho danh mục/tạo quà nhân viên/đơn có quà/đơn chỉ có quà/ tổng kết
tuần/bật-tắt cờ (pass; 2 test tích hợp cũ vẫn lỗi y baseline mục tiêu KPI/ngày
tháng), và chạy local có seed kiểm tra UI admin + nhân viên ở chế độ bật, tạo
và xác nhận giao đơn chỉ có quà, cùng kiểm tra ẩn tab/mục quà khi tắt cờ. Bản local chạy tại `127.0.0.1:5173` (API
`127.0.0.1:5000`, PostgreSQL local `xtn-pg-local` cổng `55433`, DB
`xtn_local`, `FEATURE_GIFTS_ENABLED=true` trong `backend/.env` không commit).

Cập nhật 2026-12-16 (nhân viên xem lại đơn theo tuần + khóa tuần đặt hàng): trang
**Đơn cấp hàng** của thành viên giờ hiển thị đầy đủ **các đơn đã đặt** (gồm cả
đơn đã nhận đủ `RECEIVED`) theo bộ lọc tuần; API `GET /api/v1/orders` nhận thêm
`includeReceived=true` (chỉ mở rộng lịch sử, vẫn giữ phạm vi thành viên và loại
đơn đã ẩn). Quản trị có nút **Khóa tuần/Mở khóa** trong **Cấu hình thứ tự tuần**;
tuần bị khóa không thể chọn khi tạo đơn mới hoặc sửa đơn (`409
ORDER_WEEK_LOCKED`), vẫn giữ nguyên trong thống kê/lịch sử. API mới
`POST /api/v1/order-weeks/:id/lock` (`{locked, version}`) chỉ quản trị dùng, có
version/audit. Đã kiểm chứng typecheck/lint/build, test tích hợp mới (khóa tuần
chặn tạo đơn, mở khóa tạo/nhận đủ, thành viên thấy đơn đã nhận với
`includeReceived=true`), và deploy production 2026-12-16: API `ready`,
`/order-weeks` trả `locked=false` cho Tuần 1–7, web `/`, `/orders`, `/settings`
trả 200 với bundle có **Khóa tuần**, trạng thái **Đã khóa** và
`includeReceived`.

Cập nhật 2026-12-16 (sửa lại nhóm tuần cho đơn cũ cuối tuần): đơn cũ trước khi
có tính năng chọn tuần được đặt thứ Bảy/Chủ nhật (12–13/12) để kịp giao Tuần 2
nhưng bị backfill theo lịch thường vào Tuần 1, làm Tuần 2 báo sai "chưa đặt
hàng" và "chưa đạt KPI" (chia nhỏ nhiều đơn không cộng đủ). Migration giờ nhận
diện đơn có chọn tuần tường minh (`orders.order_week_selected`, xác định từ audit
`order.create` có `orderWeekId`) và giữ nguyên lựa chọn đó; mọi đơn cũ không chọn
tuần được tính lại theo đúng quy tắc cũ thứ Bảy trước → thứ Sáu: đặt thứ
Bảy/Chủ nhật thuộc tuần bắt đầu thứ Hai kế tiếp (12–13/12 → Tuần 2). API tạo đơn
mới luôn đánh dấu `orderWeekSelected=true`; đơn legacy chỉ gửi `intendedPeriodId`
vẫn dùng cách nhóm cũ để tương thích. Đã kiểm chứng migration trên PostgreSQL
tạm (đơn thứ Bảy/Chủ nhật cũ → Tuần 2; đơn mới chọn Tuần 1 giữ Tuần 1), test tích
hợp backend, và kiểm chứng production: Tuần 2 không còn báo chưa đặt với thành
viên đã đặt cuối tuần trước; Vũ Lê Thi Phúc có 2 đơn Tuần 2 cộng 1.870.000đ đạt
KPI thay vì báo chưa đạt; Trần Lê Bảo Ngọc cộng 2 đơn 264.000đ vẫn đúng chưa đạt
KPI 300.000đ. Đã deploy API production ngày 2026-12-16.

Cập nhật 2026-12-16 (sửa giai đoạn bảng thi đua theo tuần cấu hình): trang
**Thành tích thi đua** và `/live` giờ lấy biên giai đoạn theo các tuần đặt hàng
đã cấu hình thay vì suy từ coverage cũ (trước đây "Toàn bộ dữ liệu" bị kéo về
16/11 do movement cũ, hiển thị "Giai đoạn 16-11 – 20-12"). Mặc định **7 tuần**
lấy 7 tuần cấu hình gần nhất (hiện là Tuần 1–7: 07/12/2026–24/01/2027), **Toàn
bộ dữ liệu** lấy toàn bộ tuần cấu hình; khoảng URL cũ vượt ra ngoài tuần cấu
hình được kẹp vào biên cấu hình nên link cũ `16-11 – 20-12` hiển thị đúng
`Giai đoạn Tuần 1 – Tuần 2 · 07-12 – 20-12`. Thêm
`GET /api/v1/public/order-weeks` (chỉ đọc, cache ngắn) để trang công khai tải
cấu hình tuần trước khi truy vấn; nhãn giai đoạn hiển thị kèm số tuần cấu hình.
Đã kiểm chứng typecheck/lint/build frontend và Playwright production: `/live`
mặc định hiển thị `7 tuần · Tuần 1 – Tuần 7 · 07-12 – 24-01`, link cũ
`from=2026-11-16&to=2026-12-20` hiển thị `Giai đoạn Tuần 1 – Tuần 2 ·
07-12 – 20-12`, nút **Toàn bộ dữ liệu** đặt URL `from=2026-12-07&
to=2027-01-24`; đã deploy API/web production ngày 2026-12-16.

Cập nhật 2026-12-16 (cấu hình thứ tự tuần + chọn tuần đặt khi tạo đơn): thêm
bảng/bộ API `order_weeks` và mục **Cấu hình thứ tự tuần** trong trang Cấu hình
(chỉ quản trị được thêm/sửa/xóa). Mặc định migration tạo sẵn 7 tuần: Tuần 1
07/12–13/12/2026, Tuần 2 14/12–20/12, Tuần 3 21/12–27/12, Tuần 4 28/12/2026–
03/01/2027, Tuần 5 04/01–10/01/2027, Tuần 6 11/01–17/01, Tuần 7 18/01–24/01;
mỗi tuần bắt đầu thứ Hai, dài đúng 7 ngày, số tuần tăng dần theo thời gian và
không chồng lấn. Khi bấm **Tạo yêu cầu**, thành viên bắt buộc chọn **Tuần đặt**
từ cấu hình; đơn lưu snapshot `orderWeekId/orderWeekNumber/orderWeekStart/
orderWeekEnd` (đồng thời `intendedPeriodId` theo ngày bắt đầu tuần) nên thứ Bảy
đặt hàng không còn bị suy đoán theo cửa sổ thứ Bảy–thứ Sáu. Đơn cũ được backfill
vào tuần cấu hình chứa ngày tạo (giờ Việt Nam); đơn ngoài mọi tuần cấu hình giữ
cách nhóm cũ để tương thích. Toàn bộ danh sách đơn, 7 tab thống kê (tổng hợp,
chưa đặt, chưa nhận, đã nhận, KPI), KPI tuần/khoảng, `/analytics/weekly` và bảng
thi đua `/analytics/fundraising` + `/public/fundraising` giờ nhóm theo **tuần
đặt** đã chọn (bộ lọc trang Đơn hàng chọn theo tuần cấu hình; API `GET /orders`
nhận thêm `orderWeekFrom/orderWeekTo`, `GET /orders/statistics` trả thêm
`weekNumber/weekStartDate/weekEndDate`). Trang Cấu hình, Đơn hàng và Thi đua hiển
thị số tuần + khoảng ngày theo cấu hình; bảng thi đua có chip chọn nhanh từng
tuần. `GET/POST/PATCH/DELETE /api/v1/order-weeks` (quản trị cho ghi/xóa, mọi tài
khoản đã đăng nhập được đọc); không xóa được tuần đã có đơn. Không đổi công thức
doanh thu (đơn nhận đủ, tuần duyệt) hay nghiệp vụ duyệt/nhận/tồn kho. Đã kiểm
chứng migration (seed 7 tuần + backfill đơn thứ Bảy vào tuần chứa ngày tạo),
typecheck/lint/build frontend, unit test backend, và test tích hợp mới trên
PostgreSQL tạm xác nhận tạo/sửa/xóa tuần, validation thứ tự/chồng lấn, chọn tuần
khi tạo/sửa đơn, lọc đơn theo tuần, thống kê/KPI/thi đua theo tuần đã chọn; 2
test tích hợp cũ vẫn lỗi y baseline (mục tiêu KPI/ngày tháng, không liên quan).
`contracts/requests.v1.json` đã xuất lại. Đã deploy production ngày 2026-12-16:
API https://xtn-api.vercel.app (`/health/live` ok, `/health/ready` `ready`,
migration chạy trong Vercel build tạo đủ 7 tuần cấu hình; `/api/v1/order-weeks`
trả đủ Tuần 1–7 khi đăng nhập quản trị, `/orders/statistics` tuần 2 trả
`weekNumber=2` và `weekStartDate/weekEndDate`, đơn tuần 2 đều có
`orderWeekNumber=2`); web https://volunteer-vovinam-hcmute.vercel.app (`/`,
`/orders`, `/settings`, `/live` đều trả 200; bundle production có cấu hình thứ tự
tuần, chọn tuần đặt hàng và chip tuần ở bảng thi đua).

Cập nhật 2026-12-16 (mặc định 7 tuần + lọc khoảng ngày): trang **Thành tích thi
đua** mặc định lấy tổng thành tích **7 tuần tính lên từ tuần 1** (tuần 1 là
07/12–13/12/2026; mặc định 26/10–13/12/2026) thay vì mặc định theo tuần. Bộ lọc
**Từ ngày/Đến ngày** nhận khoảng ngày bất kỳ (tính trọn ngày đến); chọn nhanh
**7 tuần**, **Tuần này**, **Toàn bộ dữ liệu** và các giai đoạn KPI. API
`/analytics/fundraising` và `/public/fundraising` nhận thêm cặp
`fromDate`/`toDate` (YYYY-MM-DD, bắt buộc đi cùng nhau) cùng `from`/`to` là tuần
thứ Hai bao phủ khoảng; doanh thu/lãi đóng góp lọc theo ngày duyệt đơn đã nhận
đủ, KPI lọc theo ngày tạo đơn đã duyệt, trong khi vẫn giữ nhóm ban theo tuần và
giới hạn 52 tuần. Link công khai giữ đúng khoảng ngày đang xem. Không đổi nghiệp
vụ duyệt/nhận hàng hay công thức xếp hạng.

Cập nhật 2026-12-14 (bỏ Tổng quan): trang **Tổng quan** đã bỏ; mục đầu tiên và
trang chủ `/` giờ là **Thành tích thi đua**. Menu chỉ còn **Thành tích**,
**Orders** và các mục quản trị; `/fundraising` chuyển hướng về `/`. Bảng thi đua
đầy đủ (tuần/giai đoạn, ban, cá nhân) nằm duy nhất ở trang này; phần spotlight
và dashboard cũ đã xóa. Các thông tin vận hành còn lại nằm ở Đơn hàng, Đội ngũ,
Cấu hình. Không đổi API/nghiệp vụ. Đã kiểm chứng typecheck, lint, build;
Playwright mock 1440/390px thấy trang chủ là **Thành tích thi đua**, menu không
còn Tổng quan/Thi đua trùng, không lỗi/không tràn ngang. Đã deploy web production
ngày 2026-12-14: https://volunteer-vovinam-hcmute.vercel.app (`/` và
`/fundraising` trả 200; `/` là trang Thành tích).

Cập nhật 2026-12-14 (gộp thi đua): bỏ khối **Thi đua gây quỹ** bị lặp ở trang
Tổng quan; toàn bộ bảng xếp hạng chỉ còn ở trang **Thi đua**. Tổng quan thêm nút
**Xem bảng thi đua** giữ nguyên khoảng tuần đang xem; component spotlight cũ đã
xóa. Không đổi API/nghiệp vụ. Đã kiểm chứng typecheck, lint, build; Playwright
mock 1440/390px thấy nút mới, không còn khối trùng, không lỗi/không tràn ngang.
Đã deploy web production ngày 2026-12-14: https://volunteer-vovinam-hcmute.vercel.app
(`/` và `/fundraising` trả 200; bundle có nút **Xem bảng thi đua**).

Cập nhật 2026-12-14 (KPI chỉ tính đơn đã duyệt): tab **Chưa đạt KPI** chỉ cộng
các đơn **đã duyệt** (`APPROVED`, `PARTIALLY_RECEIVED`, `RECEIVED`); đơn
`PENDING` chỉ hiện số lượng chờ duyệt và **chưa được tính** cho tới khi quản trị
duyệt. Vì vậy đặt đơn nhưng chưa duyệt, hoặc tổng đơn đã duyệt chưa đủ, vẫn là
**Chưa đạt**. KPI trên Tổng quan/Thi đua cũng chuyển sang **giá trị đơn đã
duyệt** trên tuần đặt hàng; doanh thu/lãi đóng góp vẫn tính riêng theo đơn **đã
nhận đủ** (tuần duyệt). Thứ hạng Thi đua vẫn theo doanh thu đã giao. Dòng KPI
hiển thị đơn đã duyệt và số chờ duyệt; breakdown chỉ gồm đơn đã duyệt để tổng
khớp. Đã kiểm chứng typecheck, lint, build; test tích hợp mới xác nhận 2 đơn
60k chờ duyệt → KPI 0/chưa đạt, duyệt 1 đơn → 60k/chưa đạt, duyệt đủ 2 đơn →
120k/đạt; 2 test cũ còn lỗi y baseline (mục tiêu KPI/ngày tháng, không liên
quan). Đã deploy production ngày 2026-12-14: API https://xtn-api.vercel.app
(`/health/ready` `ready`), web https://volunteer-vovinam-hcmute.vercel.app
(`/orders` trả 200; bundle có **Chỉ tính đơn đã duyệt**).

Cập nhật 2026-12-14 (đồng bộ tuần đặt hàng): toàn bộ tab thống kê đơn
(**Tổng hợp đơn**, **Chưa đặt**, **Đã nhận**, **Chưa nhận**) giờ nhóm theo
**tuần đặt hàng** — cửa sổ thứ Bảy trước tuần đến hết thứ Sáu — giống KPI, thay
vì theo `intendedPeriodId`. Vì vậy đơn đặt thứ Bảy 12/12 (dù chọn tuần dự kiến
07/12) được tính vào tuần đặt 14/12 ở mọi tab: Trần Lê Bảo Ngọc và Đào Thanh
Nguyên không còn nằm trong **Chưa đặt** tuần 14/12, còn **Tổng hợp đơn** tuần
14/12 gồm các đơn thứ Bảy đó. Thẻ tuần hiển thị **Tuần đặt** và khoảng ngày
12–18/12; CSV đổi tiêu đề thành “Tuần đặt hàng”. `intendedPeriodId` vẫn được lưu
và hiển thị trên từng thẻ đơn khi đặt hàng, nhưng không còn dùng để nhóm thống
kê/KPI. Không đổi công thức doanh thu (đơn nhận đủ, tuần duyệt) và không đổi
nghiệp vụ duyệt/nhận. Đã kiểm chứng typecheck, lint, build; test tích hợp mới
xác nhận đơn thứ Bảy vào đúng tuần đặt ở KPI, Tổng hợp đơn và Chưa đặt; 2 test
cũ còn lỗi y như baseline (mục tiêu KPI/ngày tháng, không liên quan). Đã deploy
production ngày 2026-12-14: API https://xtn-api.vercel.app (`/health/ready`
`ready`), web https://volunteer-vovinam-hcmute.vercel.app (`/orders` trả 200;
bundle hiển thị **Tuần đặt** và khoảng ngày đặt).

Cập nhật 2026-12-14 (KPI theo tổng khoảng): tab **Chưa đạt KPI** giờ cộng dồn
**tất cả đơn** của mỗi thành viên trong **khoảng ngày đã chọn** rồi mới so KPI,
không xét lẻ từng tuần/từng đơn. Đơn được nhóm theo **tuần đặt** (cửa sổ thứ
Bảy–thứ Sáu), không theo tuần dự kiến của đơn: đơn đặt thứ Bảy 12/12 dù chọn
tuần dự kiến 07/12 vẫn thuộc KPI tuần 14/12, nên Vũ Lê Thi Phúc có 2 đơn
(12/12 và 14/12) tổng 1.870.000đ, đạt KPI 250.000đ thay vì bị báo chưa đạt.
KPI của khoảng nhiều tuần là tổng KPI các tuần; một tuần lẻ có thể chưa đạt
nhưng tổng khoảng đạt thì thành viên hiển thị **Đạt**. Dòng KPI có **Tổng**, số
đơn và mở **Cộng N đơn · xem từng đơn** (kèm tuần từng đơn). API
`GET /api/v1/orders/statistics` trả thêm `kpiRangeChecks`; dữ liệu `kpiChecks`
theo tuần vẫn giữ để đối soát. Không đổi nghiệp vụ đơn/tồn kho. Đã kiểm chứng
typecheck, lint, build; Playwright mock 1440/390px xác nhận tổng khoảng
120k/KPI 120k hiển thị Đạt dù một tuần 30k chưa đạt, mở được 2 đơn, không lỗi
trang; test tích hợp mới cho cộng dồn khoảng, đơn thứ Bảy vào tuần kế tiếp và
KPI nhiều đơn chạy pass trên PostgreSQL tạm; 2 test cũ còn lỗi y như baseline
(không liên quan). Đã deploy production ngày 2026-12-14: API
https://xtn-api.vercel.app (`/health/ready` `ready`), web
https://volunteer-vovinam-hcmute.vercel.app (`/orders` trả 200; bundle có
**KPI cả khoảng** và đọc `kpiRangeChecks`). API đã deploy kèm cách nhóm đơn theo
tuần đặt; ví dụ Vũ Lê Thi Phúc tuần 14/12 có 2 đơn (12/12 và 14/12) tổng
1.870.000đ nên hiển thị **Đạt** KPI 250.000đ.

Cập nhật 2026-12-14 (bỏ báo cáo, doanh thu tự động theo đơn): đã loại bỏ tính
năng báo cáo của thành viên (trang, API, duyệt/sửa báo cáo, chốt tuần và gia hạn
báo cáo). Doanh thu giờ là projection sống từ **đơn hàng**: một đơn chỉ được tính
khi **đã nhận đủ (`RECEIVED`)**, lấy **toàn bộ giá trị đơn** và gán vào **tuần
duyệt đơn** (`approved_at`). Vì vậy đơn duyệt tuần 1 nhưng tuần 2 mới xác nhận
nhận hàng vẫn cộng doanh thu vào tuần 1, không chờ cuối tuần và không cần job.
Đơn chờ duyệt, đã duyệt nhưng chưa nhận đủ, nhận một phần, hủy/từ chối hoặc đã
ẩn không tính. Đã thêm cột `orders.approved_at`, ghi khi duyệt và backfill từ
audit event (fallback `created_at`). Giá vốn/ lãi đóng góp lấy từ `unitCost`
snapshot của đơn; đơn thiếu cost thì lãi để trống. Kho thành viên, bán/hư/tặng
và tồn cuối của thành viên không còn theo dõi; trang Reports và mục Reports đã
bỏ, Inventory chỉ còn cho quản trị. Đóng kỳ chỉ chốt KPI, không còn yêu cầu
thành viên hoàn tất hay chặn báo cáo. Dữ liệu báo cáo cũ và movement
`DECLARATION`/`REVERSAL` sẽ bị xóa bằng script `npm run cleanup:reports` (đã
chọn xóa hẳn). Đã kiểm chứng typecheck, lint, build; test tích hợp mới cho doanh
thu đơn nhận đủ, xác nhận muộn vẫn về tuần duyệt, báo cáo trả 404/410 và đóng kỳ
không cần completion chạy pass trên PostgreSQL tạm; 2 test cũ còn lỗi y như
baseline (mục tiêu KPI/ngày tháng, không liên quan thay đổi này). Đã deploy
production ngày 2026-12-14: API https://xtn-api.vercel.app
(`/health/ready` `ready`), web https://volunteer-vovinam-hcmute.vercel.app
(`/orders` trả 200, không còn mục Reports). Migration đã backfill `approved_at`
cho toàn bộ 70 đơn hiện có; script dọn báo cáo đã chạy: xóa 1 báo cáo cũ và 0
movement `DECLARATION`/`REVERSAL`.

Cập nhật 2026-12-14 (bộ lọc ngày toàn bộ tab): bộ lọc **Từ ngày/Đến ngày** giờ
áp dụng cho **cả 7 tab** của trang Đơn cấp hàng. Các tab thống kê gửi thêm
`createdFrom`/`createdTo` để lọc đơn theo **ngày tạo** trước khi nhóm theo tuần
dự kiến, nên chọn `10/12–15/12` là đúng khoảng đó, không bị nới thành trọn tuần.
Nhãn bộ lọc và tiêu đề panel hiển thị đúng khoảng ngày đã chọn; tuần dự kiến vẫn
hiện trong từng thẻ tuần. API `GET /api/v1/orders/statistics` nhận thêm cặp
`createdFrom`/`createdTo` (ngày bất kỳ, bắt buộc đi cùng nhau). Không đổi nghiệp
vụ duyệt đơn, tồn kho hay tài chính. Đã kiểm chứng typecheck, lint, build;
Playwright mock 1440/390px xác nhận cả tab thống kê nhận đúng
`createdFrom`/`createdTo`, nhãn hiển thị đúng khoảng ngày, không tràn ngang,
không lỗi trang; test tích hợp mới lọc KPI theo đúng một ngày trong tuần (một
đơn được tính, đơn khác bị loại) chạy pass trên PostgreSQL tạm; 8 test cũ vẫn lỗi
y như baseline trước thay đổi (môi trường/ngày tháng, không liên quan đơn hàng).
Đã deploy production ngày 2026-12-14: API https://xtn-api.vercel.app
(`/health/ready` `ready`), web https://volunteer-vovinam-hcmute.vercel.app
(`/orders` trả 200; bundle gửi `createdFrom`/`createdTo` cho các tab thống kê).

Cập nhật 2026-12-14 (KPI đơn + tìm kiếm): tab **Chưa đạt KPI** tính **tổng tất cả
đơn** của mỗi thành viên trong tuần dự kiến, gồm cả đơn chờ duyệt và bỏ qua đơn
đã hủy/từ chối; một người có nhiều đơn nhỏ vẫn được tính theo tổng nên có thể
đạt KPI dù từng đơn riêng lẻ chưa đạt. Dòng KPI hiển thị **Tổng** và mở được
**Cộng N đơn · xem từng đơn** để đối soát từng đơn. Các tab vận hành **Chưa
duyệt**, **Đang chuẩn bị hàng**, **Đang giao** có thêm ô **tìm tên khách hàng**
(lọc phía server); các tab thống kê vẫn giữ ô lọc tên/ban. API
`GET /api/v1/orders` nhận thêm `search` và trả `orderBreakdown` trong KPI checks.
Không đổi nghiệp vụ duyệt đơn, tồn kho hay tài chính. Đã kiểm chứng typecheck,
lint, build; Playwright mock 1440/390px xác nhận ô tìm gửi `search` đúng, KPI
hiển thị tổng và mở được chi tiết đơn, không tràn ngang, không lỗi trang; test
tích hợp mới cho tổng KPI nhiều đơn (2 đơn 60k, KPI 100k → đạt 120%) và tìm theo
tên chạy pass trên PostgreSQL tạm; 8 test cũ vẫn lỗi y như baseline trước thay
đổi (môi trường/ngày tháng, không liên quan đơn hàng). Đã deploy production ngày
2026-12-14: API https://xtn-api.vercel.app (`/health/ready` `ready`), web
https://volunteer-vovinam-hcmute.vercel.app (`/orders` trả 200; bundle có ô tìm
tên khách, nhãn **Tổng** và **Cộng N đơn · xem từng đơn**).

Cập nhật 2026-12-14 (đơn hàng — tab vận hành): trang **Đơn cấp hàng** có 7 tab
đúng thứ tự **Chưa duyệt**, **Đang chuẩn bị hàng**, **Đang giao**, **Đã nhận**,
**Chưa đặt**, **Chưa đạt KPI**, **Tổng hợp đơn**; tab mặc định là **Chưa duyệt**.
Mọi tab mặc định theo **tuần hiện tại**; muốn xem khoảng khác phải bấm **Bộ
lọc**. Bộ lọc cho chọn **khoảng ngày tùy ý**; mặc định là cửa sổ tuần đơn từ thứ
Bảy trước tuần đến hết thứ Sáu (Chủ nhật thuộc tuần kế tiếp; riêng Chủ nhật trang
chuyển sang tuần mới bắt đầu thứ Hai hôm sau). Các tab
vận hành chia theo trạng thái: chưa duyệt = `PENDING`; đang chuẩn bị hàng =
`APPROVED` chưa đóng gói; đang giao = đã đóng gói hoặc `PARTIALLY_RECEIVED`; đã
nhận = `RECEIVED` (đơn đã nhận đủ không còn trong danh sách đang xử lý). Tab
**Đã nhận** cho xem lại và **Sửa xác nhận nhận hàng**. Ba tab còn lại dùng thống
kê theo tuần dự kiến. API `GET /api/v1/orders` nhận thêm
`stage=pending|preparing|delivering` cùng cặp `from`/`to` là **ngày bất kỳ**
(YYYY-MM-DD, bắt buộc đi cùng nhau, tính trọn ngày đến) và lọc theo thời điểm tạo
đơn. Không đổi nghiệp
vụ duyệt đơn, tồn kho hay tài chính. Đã kiểm chứng typecheck, lint, build;
Playwright mock ở 1440/390px xác nhận đúng thứ tự 7 tab, mỗi tab đúng danh sách
và trạng thái, bộ lọc mặc định tuần hiện tại, chọn được khoảng ngày tùy ý (ví dụ
10/12–15/12), không tràn ngang, không lỗi trang; test tích hợp mới cho lọc khoảng
ngày tùy ý (kể cả ngày cuối) và chuyển stage duyệt → đóng gói →
nhận một phần → nhận đủ chạy pass trên PostgreSQL tạm; 8 test cũ vẫn lỗi y như
baseline trước thay đổi (môi trường/ngày tháng, không liên quan đơn hàng). Đã
deploy production ngày 2026-12-14 (sau khi bổ sung khoảng ngày tùy ý): API
https://xtn-api.vercel.app (`/health/ready` `ready`), web
https://volunteer-vovinam-hcmute.vercel.app (`/orders` trả 200; bundle mới có đủ
7 tab, nút **Bộ lọc** và ô **Từ ngày/Đến ngày**).

Cập nhật 2026-12-14 (đơn hàng): danh sách **Đơn cấp hàng** có bộ lọc tuần giống
các tab thống kê bên trong. Quản trị mở trang mặc định ở **tuần đơn hiện tại**;
tuần đơn mở từ **thứ Bảy trước tuần** đến hết **thứ Sáu**, nên Chủ nhật thuộc
tuần kế tiếp và các tuần order gối nhau; riêng Chủ nhật trang mặc định chuyển
sang tuần mới bắt đầu thứ Hai hôm sau. Có nút **Tất cả đơn** để bỏ lọc; thành
viên mặc định xem tất cả đơn của mình. Đơn đã nhận đủ (`RECEIVED`) rời danh sách
đơn đang xử lý; quản trị xem lại và **Sửa xác nhận nhận hàng** ngay trong tab
**Đã nhận hàng** của phần thống kê. API `GET /api/v1/orders` nhận thêm cặp
`from`/`to` (khóa tuần bắt đầu thứ Hai, bắt buộc đi cùng nhau) và lọc theo thời
điểm tạo đơn trong cửa sổ thứ Bảy–thứ Sáu tương ứng, vẫn giữ phân trang, sắp xếp
theo tên khách và phạm vi thành viên.
Không đổi nghiệp vụ duyệt đơn, tồn kho hay tài chính. Đã kiểm chứng typecheck,
lint, build frontend; Playwright với API mock ở 1440/820/390px cho thấy mặc định
chỉ hiện đơn trong tuần, nút **Tất cả đơn** hiện thêm đơn cũ, không tràn ngang,
không lỗi trang. Test tích hợp mới cho lọc tuần (biên Chủ nhật, thứ Sáu 23:00
và thứ Bảy sang tuần mới) chạy pass trên PostgreSQL tạm;
8 test tích hợp còn lại vẫn lỗi y như baseline trước thay đổi (môi trường/ngày
tháng, không liên quan lọc tuần) và cần chạy lại trên database `xtn_test*` chuẩn
khi có `TEST_DATABASE_URL`. Đã deploy production ngày 2026-12-14: API
https://xtn-api.vercel.app (`/health/live` ok, `/health/ready` `ready`) và web
https://volunteer-vovinam-hcmute.vercel.app (`/orders` trả 200, bundle mới có bộ
lọc tuần và nhãn ẩn đơn đã nhận đủ).

Cập nhật 2026-12-10 (đơn hàng): danh sách **Đơn cấp hàng** sắp theo tên khách
để nhiều đơn của cùng một người nằm cạnh nhau (mới nhất trước trong từng khách).
Quản trị có nút **Đóng gói xong** / **Bỏ đóng gói** trên đơn đã duyệt; dấu
`packedAt/packedBy` chỉ là trạng thái vận hành, có version/audit, không đổi
trạng thái đơn, tồn kho, nhận hàng hay doanh thu. Nút xác nhận nhận hàng đã bỏ
khỏi danh sách đơn bên ngoài, chỉ còn trong tab **Chưa nhận hàng**; mỗi đơn mở
đúng chi tiết qua `GET /api/v1/orders/:id` trước khi ghi nhận. Không đổi nghiệp
vụ tài chính. Đã kiểm chứng typecheck, lint, build và 26 test tích hợp
PostgreSQL (gồm thứ tự nhóm đơn, quyền đọc một đơn, đóng gói/bỏ đóng gói và
chặn đóng gói đơn chưa duyệt); `contracts/requests.v1.json` đã xuất lại.
Sửa lỗi hộp thoại xác nhận nhận hàng không mở khi bấm từ tab **Chưa nhận
hàng** (hộp thoại từng nằm trong nhánh chỉ render tab Đơn hàng). Đã deploy
production ngày 2026-12-10: API https://xtn-api.vercel.app (health/ready
`ready`, route đơn mới trả 401 khi chưa đăng nhập) và web
https://volunteer-vovinam-hcmute.vercel.app (`/orders` trả 200).

Cập nhật 2026-12-10: tách cấu hình kỳ/KPI khỏi trang Tổng quan sang trang
**Cấu hình** (`/settings`, chỉ quản trị) ở cuối nhóm Management trên navbar.
Trang này giữ thao tác khóa/mở lại kỳ kèm lý do và cấu hình KPI doanh thu theo
giai đoạn. Tổng quan thay danh sách “Hiệu quả theo thành viên” bằng bảng thi đua
gây quỹ (ban dẫn đầu và cá nhân dẫn đầu, có vị trí của thành viên đang xem) và
liên kết sang bảng đầy đủ. Component bảng xếp hạng dùng chung được tách sang
`frontend/src/shared/leaderboard.tsx`. Không thay đổi API, schema hay nghiệp vụ
tài chính. Đã kiểm chứng typecheck, lint, build và Playwright với API mock ở
1440/390px: không tràn ngang, không lỗi trang; hộp thoại thêm KPI mặc định đúng
tuần đang chọn, hộp thoại mở lại kỳ bật nút xác nhận khi có lý do. Trang Đơn
hàng → Thống kê có thêm tab **Đã nhận hàng** theo tuần dự kiến. Đã deploy
production ngày 2026-12-10: API health/ready `ready`; web `/` và `/settings` trả
200.

Cập nhật 2026-12-09: đã deploy lên production thống kê đơn đã duyệt theo tuần,
sửa tên sản phẩm trong kho, xóa/khôi phục sản phẩm có lịch sử phiên bản,
sửa/xóa tài khoản, tách tài khoản chủ cửa hàng khỏi ban/nhóm và công cụ dọn dữ
liệu trước mốc. Không có màn hình sửa đơn của khách. Migration additive đã chạy
trong Vercel build; API health/ready và các endpoint mới đã kiểm chứng trên
production. Không xóa dữ liệu cũ trong lần này.

Cập nhật 2026-11-14: backend đã chuyển sang **PostgreSQL (Neon)** và **đang chạy
thật** trên Vercel: API https://xtn-api.vercel.app, web
https://volunteer-vovinam-hcmute.vercel.app. Không còn dùng MongoDB/Mongoose.
Xem [PostgreSQL (Neon) + Vercel](production/postgres-neon.md). Phần lịch sử
Mongo bên dưới giữ làm bằng chứng của snapshot trước khi chuyển đổi.

Cập nhật 2026-10-10. Nhánh chuẩn **main**. Người dùng yêu cầu dọn laptop, xóa dữ
liệu XTN và lưu source để sau này clone lại. Dự án hiện **không chạy**; không còn
DB local, volume/chứng chỉ, backup, secrets, admin credential hoặc lịch backup/
health của dự án. Giữ source và bằng chứng đã commit. Xem [cleanup.json](production/cleanup.json).

## Đã hoàn thiện và kiểm chứng

- Backend domain/application/persistence/HTTP; Express `/api/v1`, PostgreSQL
  transaction + advisory write lock, Zod; frontend React 19/TypeScript/TanStack
  Query/Vite.
- Đặt/đổi/hủy đơn giữ hàng nguyên tử; nhận một phần/nhiều đợt; lô snapshot
  giá bán/giá vốn. Bán, hư, tặng hàng tốt/hư; kiểm tra sở hữu/lịch sử chặn tồn âm.
- Nhiều báo cáo delta mỗi tuần, duyệt và correction đảo/thay thế; audit,
  optimistic version/idempotency. Tuần Việt Nam theo hoạt động, tách deadline/
  gia hạn/ngày nộp; chốt/mở lại. Guard/revision chống write skew đã kiểm chứng.
- Doanh thu/lãi đóng góp tuần và nhiều tuần; KPI có trọng số theo tổng mục tiêu,
  thiếu dữ liệu trả chưa xác định. Thu/chi độc lập, nhãn/lọc/hủy giao dịch;
  thành viên/mục tiêu/task. Auth theo account/version DB; thu hồi phiên khi
  reset/disable/logout, tách rate limit login khỏi refresh phiên.
- 23 index query bằng migration rõ ràng, không autoIndex startup. Tối ưu query
  nhóm/phân trang, giữ tổng tổ chức độc lập trang chi tiết.
- Responsive 320–1920px, vùng cuộn bảng/focus bàn phím, form/nút mobile và
  sidebar/kanban linh hoạt. 231 lượt trang/viewport trên Chromium/Firefox/WebKit,
  cho quản trị/thành viên; browser thật với viewport mô phỏng.
- Kit Docker một máy: Mongo xác thực, API nonroot/read-only, Caddy, secrets
  riêng, backup dừng writer, restore thay DB ứng dụng, release/rollback image.
  Laptop HTTP loopback; VPS có cấu hình HTTPS/domain riêng.

Baseline nghiệp vụ/responsive đã kiểm chứng ở `84749e9`; cấu hình laptop thủ công
ở `bd35afe`. [CI xanh](https://github.com/huy-dataguy/XTN-2026/actions/runs/38041473953)
gồm 22 backend tests, 4 luồng nghiệp vụ + responsive Chromium, cross-browser và
container HTTPS/giao dịch/backup/restore/restart/release/rollback trên runner sạch.
Evidence: [full-check](redesign/evidence/full-check/verification.json),
[responsive](production/responsive/verification.json), [production](production/README.md).

Benchmark local: 1.000 thành viên, 52.100 báo cáo, 104.400 biến động lịch sử tổng
hợp + giao dịch HTTP/Chromium thực; xem [scale-verification.md](redesign/scale-verification.md).
Không suy rộng thành SLO cloud/mọi tải. Chưa thử mất điện vật lý/OS reboot.

## Bổ sung 2026-12-09

- Thống kê đơn đặt theo tuần cho quản trị: `GET /api/v1/orders/statistics?from=YYYY-MM-DD&to=YYYY-MM-DD`.
  Chỉ tính đơn `APPROVED`/`PARTIALLY_RECEIVED` và trừ phần đã nhận; nhóm theo
  tuần dự kiến, sản phẩm và khách hàng. Có xuất CSV để lên đơn nhà máy.
  Mỗi tuần trả thêm `eligibleMembers`, `orderedMembers` và `notOrderedMembers`
  (thành viên đang hoạt động chưa có đơn trong tuần, không tính đơn đã hủy/từ
  chối) để quản trị lọc và nhắc thành viên chưa đặt hàng. Trả thêm
  `unreceivedOrders`, `unreceivedMembers`, `unreceivedQuantity` cho các đơn đã
  duyệt nhưng chưa nhận đủ, kèm tab “Chưa nhận hàng” và CSV đơn chưa nhận.
- Mỗi tuần trả thêm `kpiChecks`: cộng giá trị tất cả đơn chưa hủy/bị từ chối của
  từng thành viên trong tuần (gồm đơn chờ duyệt) rồi so với KPI chung hoặc mục
  tiêu riêng; trang Đơn hàng → Thống kê đặt hàng có tab “Chưa đạt KPI” để lọc
  thành viên chưa đạt. Sửa lỗi hộp thoại KPI bị mất focus sau mỗi ký tự do focus
  lại modal khi form render.
- Sửa xác nhận nhận hàng: `GET /api/v1/orders/:id/receipts` liệt kê các đợt nhận;
  `POST /api/v1/orders/:id/receipts/corrections` hoàn tác đợt đã bấm nhầm (bắt
  buộc lý do, version, có audit). Hệ thống đảo bút toán kho, trả hàng về kho trung
  tâm, khôi phục reservation, giảm số đã nhận và tính lại trạng thái đơn. Chặn
  hoàn tác nếu đợt hàng đang được dùng trong báo cáo `PENDING`/`APPROVED` hoặc kỳ
  sau đã khóa; lô đã hoàn tác không còn xuất hiện để lập báo cáo.
- Đơn đã hủy hoặc bị từ chối: trang Đơn cấp hàng hiện nút **Xóa** chỉ với hai
  trạng thái này. `DELETE /api/v1/orders/:id` bắt buộc lý do, chỉ quản trị được
  dùng và **ẩn đơn** thay vì xóa cứng: đợt nhận hàng, bút toán kho vẫn giữ; đơn
  chuyển sang tab “Đã ẩn” và có thể khôi phục. Audit lưu lý do và snapshot đơn.
  Đã deploy 2026-12-09; đã kiểm chứng 25 nhóm tích hợp (ẩn đơn có đợt nhận, khôi
  phục, chặn đơn đã duyệt) và kiểm tra production chỉ đọc.
- Quản trị sửa tên sản phẩm trong trang Kho & sản phẩm; tên mới tự cập nhật
  trên các đơn chưa nhận đủ để khách thấy đúng tên. Không có chức năng sửa đơn
  của khách sau khi đặt.
- Sửa tên tài khoản trong trang Đội ngũ. Xóa tài khoản qua
  `DELETE /api/v1/users/:id`: tài khoản chưa có giao dịch được xóa hẳn; tài khoản
  đã có đơn/báo cáo/kho được lưu dạng tombstone (không đăng nhập, ẩn khỏi đội
  ngũ, giữ mã tham chiếu để thống kê không sai). Không cho tự xóa hoặc xóa quản
  trị viên hoạt động cuối cùng.
- Trang Đội ngũ có bộ lọc tài khoản theo ban (nhóm), kết hợp với vai trò và tìm
  kiếm. Danh sách ban lấy từ cấu hình nhóm và ban đang gán cho tài khoản.
- Schema thêm `users.deleted_at`, bảng `receipt_voids` (hoàn tác đợt nhận,
  unique theo đợt) và index tra cứu đơn theo tuần. Chạy `npm run migrate` trước
  khi deploy API mới.
- Công việc hỗ trợ phân công một hoặc nhiều chủ cửa hàng phụ trách. API nhận
  `assigneeIds` khi tạo/sửa task, trả `assignees` gồm `id`/`name`; chỉ tài khoản
  `ADMIN` đang hoạt động được gán. Schema thêm bảng `task_assignees`; migration
  chuyển `tasks.assignee_id` cũ sang bảng mới rồi xóa giá trị cột cũ để lần chạy
  sau không gán lại người đã bỏ. Giao diện có chọn nhiều chủ cửa hàng khi tạo và
  nút **Phân công** trên từng thẻ công việc. Đã deploy 2026-12-09; đã kiểm chứng
  22 nhóm tích hợp trên PostgreSQL tạm (gồm phân công nhiều người, xóa người
  phụ trách vẫn giữ lịch sử) và smoke production cho `/live`, tab KPI đặt hàng
  và phân công công việc.
- Công cụ dọn dữ liệu trước mốc ngày: `scripts/cleanup-before.js`, mặc định
  dry-run, bắt buộc backup khi ghi, có guard chặn xóa sổ kho nếu còn dữ liệu sau
  mốc. Xem [data-cleanup.md](production/data-cleanup.md).

### Tài khoản chủ cửa hàng không thuộc ban (đã deploy 2026-12-09)

- Tài khoản `ADMIN` là chủ cửa hàng, chỉ quản lý vận hành/đơn hàng và không mua
  sản phẩm; tài khoản này không còn thuộc ban/nhóm thành viên. Form **Cấp tài
  khoản** ẩn trường Nhóm khi chọn vai trò Chủ cửa hàng; form **Sửa tài khoản**
  không hiển thị Nhóm cho tài khoản chủ cửa hàng; danh sách đội ngũ không hiển
  thị nhóm của chủ cửa hàng và bộ lọc ban chỉ áp dụng cho nhân viên.
- API chuẩn hóa `group` về chuỗi rỗng khi tạo hoặc cập nhật tài khoản `ADMIN`.
  Migration xóa `users.group_name` cũ của mọi `ADMIN` và ghi một sự kiện audit
  `user.group-clear` cho mỗi tài khoản bị xóa nhóm, giữ `previousGroup` trong
  `after`; migration đã chạy trong Vercel build.
- `GET /audit` vẫn là nơi tra cứu lịch sử thay đổi tài khoản; các lần sửa tên,
  khóa/mở, đổi mật khẩu và chuẩn hóa nhóm đều có audit trong cùng transaction.
- Đã kiểm chứng unit test, 18 test tích hợp trên PostgreSQL tạm (gồm chuẩn hóa
  nhóm khi tạo/sửa admin và xóa nhóm cũ khi cập nhật), build/lint frontend và
  migration xóa nhóm admin legacy kèm audit `previousGroup`. API/web đã deploy;
  health/ready production trả `ok`/`ready`.

### Xóa và khôi phục sản phẩm (đã deploy 2026-12-09)

- Trang Kho & sản phẩm có nút **Xóa sản phẩm** trong hộp thoại Quản lý, kèm lý do
  và kiểm tra phiên bản. Sản phẩm còn tồn nhưng chưa từng có đợt nhận hàng có thể
  chọn **xuất hủy toàn bộ tồn còn lại rồi xóa**; hệ thống ghi bút toán kho, chi
  phí hủy và vẫn cho khôi phục. Sản phẩm đang giữ cho đơn hoặc đã có đợt nhận hàng
  phải xử lý đơn/giữ lại bằng “Ngừng cấp”. Sản phẩm bị xóa nằm trong tab
  “Đã xóa”, có thể **Khôi phục** về trạng thái trước khi xóa.
- Mỗi thay đổi sản phẩm (tạo, sửa, điều chỉnh tồn, ghi hư/tặng, xóa, khôi phục)
  tạo một dòng bất biến trong `product_revisions` với revision, người thực hiện,
  lý do và snapshot số liệu. API: `DELETE /api/v1/products/:id`,
  `POST /api/v1/products/:id/restore`, `GET /api/v1/products/deleted`,
  `GET /api/v1/products/:id/history` (chỉ quản trị).
- Schema thêm `products.revision`, `products.deleted_at/deleted_by/delete_reason`
  và bảng `product_revisions`; migration đã chạy trong Vercel build.
- Đã kiểm chứng unit test/17 nhóm tích hợp trên PostgreSQL tạm, build/lint frontend,
  Chromium cho tạo/xóa/lịch sử/khôi phục và smoke test production. API/web đã
  deploy; đã kiểm chứng login, tab “Đã xóa” và hộp thoại lịch sử trên dữ liệu thật.

### Thi đua gây quỹ (đã deploy 2026-12-09)

- `GET /api/v1/analytics/fundraising?from=YYYY-MM-DD&to=YYYY-MM-DD` cho mọi tài
  khoản đã đăng nhập: tổng hợp toàn giai đoạn, từng tuần và bảng xếp hạng ban
  lẫn cá nhân. Chỉ tính báo cáo `APPROVED` hiện hành; lãi đóng góp trả `null`
  nếu thiếu giá vốn. Ban lấy theo snapshot nhóm của từng tuần (thành viên đổi
  ban được tính đúng lịch sử). Xếp hạng theo doanh thu, đồng hạng khi bằng
  nhau; doanh thu 0 không xếp hạng. Tối đa 52 tuần mỗi lần.
- Trang web `/fundraising` ("Thi đua") cho cả quản trị và thành viên: xem theo
  tuần hoặc toàn giai đoạn, chọn giai đoạn KPI, lọc theo ban, tìm cá nhân, làm
  nổi ban và vị trí của mình. Không trả tồn kho, giá vốn lô, đơn hay dữ liệu
  khách hàng.
- Trang công khai chỉ đọc `/live` cho người có liên kết, không cần đăng nhập:
  cùng dữ liệu tổng hợp/xếp hạng, không hiện thông tin cá nhân của người xem.
  API riêng `GET /api/v1/public/fundraising?from=YYYY-MM-DD&to=YYYY-MM-DD`,
  rate limit theo IP, cache ngắn và giới hạn 52 tuần. Nút "Link công khai" trong
  trang `/fundraising` sao chép liên kết kèm tuần/giai đoạn đang xem.
- Đã kiểm chứng unit test tổng hợp/xếp hạng, build/lint frontend, test tích hợp
  trên PostgreSQL tạm (16 nhóm, gồm bảng thi đua và thống kê chưa nhận hàng) và
  Chromium với dữ liệu mock ở desktop/mobile. API/web đã deploy production; đã
  kiểm chứng login, thống kê đơn, tab "Chưa nhận hàng" và bảng thi đua trên dữ
  liệu thật.

### Thu / chi: mã tự sinh và quản lý nhãn (đã deploy 2026-12-09)

- Form **Ghi giao dịch** không còn bắt nhập mã giao dịch. API `POST /api/v1/statements`
  sinh mã duy nhất dạng `GD-YYYYMMDD-XXXXXXXX` trong cùng transaction; request cũ
  có gửi `reference` vẫn được chấp nhận và chống trùng như trước.
- Ô **Số tiền (đ)** là ô nhập số trực tiếp (có phân cách hàng nghìn), không còn
  nút tăng/giảm của `input[type=number]`.
- Nút **Nhãn** mở màn hình cấu hình: tạo nhãn, đổi tên, xóa (ẩn) và khôi phục.
  Nhãn xóa mềm vẫn giữ trên giao dịch cũ nhưng không còn trong bộ lọc/form giao
  dịch. `GET /api/v1/tags?includeInactive=true` trả cả nhãn đã ẩn cho màn hình
  quản lý.
- Đã kiểm chứng bằng typecheck/build/lint frontend, test tích hợp PostgreSQL thật
  (19 nhóm, gồm mã tự sinh và vòng đời nhãn), kiểm tra cú pháp backend và
  Chromium với API thật cho nhập tiền, mã tự sinh, tạo/sửa/xóa/khôi phục nhãn ở
  desktop/mobile.

### Gọn tiêu đề thống kê đặt hàng (đã deploy 2026-12-09)

- Bỏ các dòng mô tả dưới tiêu đề từng tab thống kê; đưa khoảng tuần và thời điểm
  cập nhật lên ngay dưới tiêu đề tab.
- Căn lại bộ lọc thống kê: chế độ/bộ lọc bên trái, chọn ban và tìm kiếm cùng một
  hàng bên phải; trên mobile xếp dọc toàn chiều rộng, nới ô tìm kiếm để không cắt
  placeholder.
- Đã kiểm chứng typecheck/lint/build frontend, unit test backend và ảnh chụp
  desktop/mobile với dữ liệu mock; web production đã deploy, API health/ready trả
  `ready`.

### Xem khách đã nhận hàng theo tuần (đã deploy 2026-12-10)

- `GET /api/v1/orders/statistics` trả thêm `receivedOrders`, `receivedMembers`,
  `receivedQuantity` cho từng tuần dự kiến: đơn có ít nhất một đợt nhận (không
  tính đợt đã hoàn tác), kèm số đã đặt/đã nhận/còn lại, số đợt, lần nhận gần nhất
  và các tuần thực nhận. `totals` cộng theo đơn và khách duy nhất.
- Trang Đơn hàng → Thống kê đặt hàng có thêm tab “Đã nhận hàng” cạnh “Chưa nhận
  hàng”, lọc theo ban/tên khách/sản phẩm và xuất CSV đơn đã nhận.
- Đã kiểm chứng 32/32 test backend trên PostgreSQL tạm; typecheck, lint và build
  frontend đạt; API health/ready và web production trả 200 sau deploy.

## Giới hạn và việc tiếp theo

Lãi đóng góp chưa trừ hoa hồng, chi phí vận hành và thuế. Chưa có quy trình trả
hàng/hoàn tiền, thuế và vận chuyển bán lẻ đầy đủ. Dữ liệu legacy chưa chuyển đổi;
cleanup xóa cả backup local nên không có dữ liệu đó để tự phục hồi. Mặc định hạn
nộp thứ Hai 23:59, KPI doanh thu; quản trị có thể gia hạn. Đổi chính sách cần sửa
hợp đồng và kiểm chứng số liệu, không sửa rải rác UI.

Cloud hiện tại: PostgreSQL Neon + API/web Vercel, schema và admin đã khởi tạo.
Việc tiếp theo là backup/restore cloud thật, theo dõi lỗi serverless, kiểm chứng
tải trên Neon và nhập dữ liệu cũ nếu cần (chưa chuyển tự động). Xem
[PostgreSQL (Neon) + Vercel](production/postgres-neon.md). Không dùng
[Kế hoạch MongoDB Cloud](production/mongodb-cloud.md) đã lỗi thời.

## Clone và tái dựng

```bash
git clone https://github.com/huy-dataguy/XTN-2026.git
cd XTN-2026
git switch main
# Node 24 (.nvmrc), Docker Compose v2, Python 3.
npm ci --prefix backend
npm ci --prefix frontend
```

Bản laptop cũ (Mongo) chỉ còn là lịch sử, không dùng nữa. Dựng lại cloud:

```bash
cd backend && npm ci
DATABASE_URL=... npm run migrate
BOOTSTRAP_ADMIN=true ADMIN_USERNAME=... ADMIN_PASSWORD=... npm run bootstrap:admin
vercel --prod --yes   # API
cd .. && vercel --prod --yes   # web (Root Directory = frontend)
```

Xem [PostgreSQL (Neon) + Vercel](production/postgres-neon.md) cho biến môi trường
và lệnh test. Không commit secret/URI có credential; không dùng fixture/evidence
làm dữ liệu thật.

Kiểm chứng hiện tại:

```bash
cd backend
npm test
TEST_DATABASE_URL=postgresql://.../xtn_test?sslmode=require npm run test:integration
cd ../frontend && npm run build
```

Test tích hợp Postgres chạy trên database tên `xtn_test*`, truncate bảng trước
mỗi lần và đã pass 15 nhóm (auth, idempotency, tồn kho đồng thời, nhận hàng, báo
cáo/sửa, thống kê đơn đã duyệt, hoàn tác nhận, sửa tên, xóa tài khoản, chốt/mở
kỳ, KPI, thi đua gây quỹ, thu chi, dry-run dọn dữ liệu, tên đăng nhập/migration).
Các script `verify-*.py` và Mongo local là lịch sử, không còn dùng.

Các hướng dẫn runtime cũ mô tả lần chạy trước. laptop-operations.json,
laptop-autostart.json, credential links và ảnh chụp là lịch sử; ưu tiên trạng thái
ở tài liệu này và cleanup.json. Các file/runtime private đã xóa, không clone về được.
