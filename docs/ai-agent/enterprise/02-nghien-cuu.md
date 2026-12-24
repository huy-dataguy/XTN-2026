# 02 — Research mô hình doanh nghiệp & quyết định áp dụng

Cập nhật 2026-12-24. Nguồn tham khảo chính (truy cập trong phiên build):

1. **AWS Architecture Blog — Inside an enterprise AI agent: A governed, observable
   loop architecture** (12/11/2026)
   https://aws.amazon.com/blogs/architecture/inside-an-enterprise-ai-agent-a-governed-observable-loop-architecture
2. **OWASP Gen AI Security — LLM06:2025 Excessive Agency**
   https://genai.owasp.org/llmrisk/llm062025-excessive-agency/
3. **OWASP Top 10 for LLM Applications 2025** (LLM01 Prompt Injection, LLM10
   Unbounded Consumption)
   https://owasp.github.io/www-project-top-10-for-large-language-model-applications/assets/PDF/OWASP-Top-10-for-LLMs-v2025.pdf
4. **SecurityElites — LLM Rate Limiting: Design and Abuse Prevention Guide**
   https://securityelites.com/llm-security/llm-rate-limiting
5. **LangGraph Docs — Interrupts / Human-in-the-loop**
   https://docs.langchain.com/oss/python/langgraph/interrupts
6. **ToolRegistry: A Protocol-Agnostic Tool Management…** (arXiv 2507.10593)
   https://arxiv.org/html/2507.10593v2

## 1. Nguyên tắc doanh nghiệp rút ra

### 1.1 Governed, observable loop — không phải chatbot một lượt

AWS mô tả 5 lớp: API gateway (identity/policy), agent runtime 5 pha
(Understand → Plan → Retrieve → Reason → Act/Observe), knowledge/state tier,
platform services (models/tools), trust & control cross-cutting (governance,
observability, cost). Điểm cốt lõi cho XTN:

- Mọi bước (auth, model call, tool call, confirm action) đều để lại **log/audit
  metadata** và chịu policy/cost control.
- Tool/API catalog là registry có schema, permission, version — agent **plan**
  đọc registry rồi chọn thao tác, không nhúng cứng hành vi vào prompt.
- Cost control là hạng mục thiết kế, không phải việc làm sau.

**Áp dụng XTN**: capability contract versioned + generic executor; `assistant_tool_log`,
`assistant_action_log`, `assistant_usage_event`, `assistant_usage_daily`; quota
reserve/reconcile ngay trong runtime.

### 1.2 OWASP LLM06 Excessive Agency

Nguyên nhân: quá nhiều chức năng (excessive functionality), quá nhiều quyền
(excessive permissions), quá tự chủ (excessive autonomy). Biện pháp: giới hạn
extension/tool tối thiểu, chạy tool bằng quyền người dùng (least privilege), hạn
chế hành động rủi ro cao cần con người phê duyệt.

**Áp dụng XTN**:
- **Least functionality**: đúng 6 tool; credential/admin-impersonate bị loại khỏi
  catalog; write không có tool thực thi; tool tri thức chỉ đọc corpus tĩnh trong repo.
- **Least permissions**: tool forward JWT user; catalog lọc role lần 1; XTN API
  kiểm tra lần cuối; confirm re-check `/auth/me` tươi.
- **Least autonomy**: mọi ghi → proposal + con người xác nhận + idempotency.

### 1.3 Dynamic tool discovery / OpenAPI registry

ToolRegistry/OpenAPI agent pattern: mô tả API dưới dạng machine-readable schema;
runtime validate tham số, tự build request, transform kết quả; thêm API chỉ thêm
metadata. Xu hướng MCP/OpenAPI cho agent cũng tách "discovery" khỏi "execution".

**Áp dụng XTN**: `search_capabilities` + `describe_capability` cho discovery;
`read_xtn`/`propose_xtn_action` cho execution. Schema là JSON Schema thật;
`jsonschema` validate; path chỉ dựng từ template đã đăng ký.

### 1.4 LLM gateway chống lạm dụng & cost control

Rate limit request đơn thuần không chặn nổi chi phí vì 1 request có thể 10 hay
100k token. Cần: giới hạn input/output token, concurrency, spend/quota ngày,
**reserve-and-reconcile** trước khi gọi model, theo dõi abuse signal; key theo
tenant/user; shared counter store khi nhiều instance.

**Áp dụng XTN**:
- Chỉ backend assistant giữ key; browser không bao giờ thấy endpoint/key provider.
- `admit_chat`: advisory lock theo user → rate limit phút (đếm
  `assistant_usage_event`) + daily request limit.
- `reserve_tokens`: trừ trước `estimate(input) + max_output`; gọi model xong
  `reconcile` theo actual usage; daily token limit chặn trước khi gọi.
- `max_tokens` bound, timeout, max tool rounds, max message chars, body size,
  cắt output tool và cắt context tool cũ.
- `GET /assistant/admin/usage`: governance xem usage + blocked events.

### 1.5 Human-in-the-loop (LangGraph interrupts)

LangGraph hỗ trợ `interrupt()`/`Command(resume=...)` để dừng graph trước thao tác
cần duyệt. Với XTN, quyết định là **proposal + confirm endpoint ngoài graph**,
vì:
- UI cần thẻ proposal có thể render lại từ lịch sử, hết hạn, hủy, xác nhận ở
  request HTTP riêng (không giữ graph sống chờ người dùng).
- Confirm phải gọi XTN API bằng JWT user mới, re-check quyền; tách khỏi LLM
  hoàn toàn để prompt injection không thể tự "resume" duyệt.
- Graph state không chứa token/secret; chỉ message/proposalId.
Đây tương đương mô hình "server API human-in-the-loop" (không giữ interrupt
trong bộ nhớ), phù hợp scale ngang và audit.

### 1.6 Prompt injection & dữ liệu không đáng tin

OWASP LLM01: coi output tool/web là dữ liệu, không phải chỉ dẫn; giới hạn agency
để injection không gây hành động nguy hiểm. **Áp dụng**: system prompt nói rõ
tool result là untrusted; write cần confirm; không có tool web; tham số validate
schema; URL không do model chọn; `read_xtn` chỉ GET.

## 2. So sánh lựa chọn và kết luận

| Vấn đề | Cách phổ biến | Lựa chọn XTN |
|---|---|---|
| Tool surface | 1 tool / endpoint hoặc MCP server nhiều tool | 5 meta-tool + capability catalog |
| Ghi dữ liệu | Tool write trực tiếp | Proposal + confirm endpoint + idempotency |
| Auth | Service account cho agent | Forward JWT user; confirm re-check fresh `/auth/me` |
| Chống lạm dụng | Chỉ API key + rate limit request | Auth, scope guard 2 lớp, request/phút, token/ngày reserve-reconcile, max output/tool/context, origin, audit |
| UI | CopilotKit nặng, ít kiểm soát | Panel React custom nhẹ, SSE, modal xác nhận, a11y, mobile |
| Mở rộng API | Viết thêm tool/handler | Cập nhật contract JSON + regenerate; test drift route backend |

## 3. Điều chỉnh có ý thức so với khuyến nghị chung

- **Chưa tách API Gateway riêng**: assistant service đảm nhiệm auth + policy +
  quota; đủ cho quy mô hiện tại, có lộ trình tách API gateway/Redis khi nhiều
  instance (xem `03-kien-truc.md`).
- **Fail-open classifier**: ưu tiên availability; bù bằng rules chặn cứng +
  system prompt + quota. Có thể chuyển fail-closed nếu dùng model tốn phí.
- **Chưa dùng mem0/vector DB**: tránh gửi dữ liệu hội thoại sang embedding
  provider; history nằm ở Postgres riêng, đã kiểm soát context.
