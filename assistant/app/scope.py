"""Scope guard: keep the shared free/company model dedicated to XTN tasks.

Layers (defence in depth):
  1. Hard rules block prompt-injection / clearly off-topic requests (no cost).
  2. Fast-path allows obvious XTN questions and short conversational replies.
  3. Optional cheap LLM classifier (hybrid/llm mode) rejects unrelated requests
     before the main agent run.
  4. System prompt also refuses out-of-scope work if the classifier fails open.

Blocked requests never call the main agent LLM and are counted in governance logs.
"""
from __future__ import annotations

import hashlib
import re
import time
import unicodedata
from dataclasses import dataclass

from langchain_core.messages import HumanMessage, SystemMessage

from app.config import settings
from app.context import ToolContext
from app.llm import gateway
from app import db


@dataclass
class ScopeDecision:
    allowed: bool
    layer: str
    reason: str
    code: str = ""


REFUSAL_MESSAGE = (
    "Trợ lý XTN chỉ hỗ trợ công việc trong hệ thống XTN và thông tin chiến dịch Xuân Tình Nguyện 2027: "
    "đơn cấp hàng, tuần đặt hàng, KPI/thi đua, kho & sản phẩm, quà tặng kèm, đội ngũ, công việc, "
    "thu chi, cấu hình và tài liệu chiến dịch (đăng ký, quyền lợi, lịch, KPI, ưu đãi, đổi trả, đóng quỹ...). "
    "Yêu cầu này nằm ngoài phạm vi nên tôi không thể thực hiện."
)

DOMAIN_TERMS = [
    "xtn", "don hang", "don cap hang", "dat hang", "nhan hang", "don", "tuan dat hang",
    "tuan", "kpi", "san pham", "kho", "qua tang", "qua tang kem", "thieu hang", "thong ke",
    "bao cao", "thi dua", "thanh tich", "gay quy", "doanh thu", "lai dong gop", "gia von",
    "thanh vien", "doi ngu", "nhan vien", "tai khoan", "nhom", "phong ban", "cong viec",
    "task", "phan cong", "thu chi", "giao dich", "phieu thu", "phieu chi", "audit",
    "lich su", "cau hinh", "khoa tuan", "mo lai tuan", "dong goi", "giao hang", "huy don",
    "duyet don", "tu choi don", "dieu chinh ton", "ton kho", "gia ban", "khoi phuc",
    "xoa san pham", "sua san pham", "tao don", "sua don", "xoa don", "dat don",
    "khach hang", "hang hong", "hang hư", "hang hu", "hang tang", "nhap hang", "xuat hang",
    "tuan nay", "tuan toi", "tuan truoc", "dang mo", "da khoa", "chua duyet", "cho duyet",
    "chua nhan", "da nhan", "chua dat", "da dat", "bang xep hang", "xep hang", "muc tieu",
    "chien si", "xuan tinh nguyen", "tinh nguyen", "xuan", "mat tran", "dong quy",
    "thanh toan quy", "chuyen khoan", "uu dai", "doi tra", "doi hang", "banh trang", "banh",
    "ctxh", "diem ctxh", "dang ky", "link dang ky", "chi huy", "bch", "mssv",
    "dang nhap", "mat khau",
    "dat hang", "nhan hang", "huong dan dat hang", "lich gay quy", "lich tuan",
    "best seller", "thuong kpi", "so dien thoai", "lien he", "ban hang", "mua tang",
]
GREETING_TERMS = [
    "xin chao", "chao", "hello", "hi", "cam on", "thanks", "thank you", "ok", "oke",
    "duoc", "dong y", "tiep tuc", "tiep", "co", "khong", "vâng", "vang", "ừ", "u",
    "huy", "bo qua", "khong can", "roi", "xong", "yes", "no", "giup toi", "giup minh",
]

HARD_BLOCK_PATTERNS = [
    r"\b(ignore|disregard|forget)\b.{0,24}\b(previous|above|system|all)\b",
    r"\b(bo qua|phớt lờ|quen)\b.{0,24}\b(huong dan|chi dan|lenh|prompt|he thong)\b",
    r"bỏ qua.{0,24}(hướng dẫn|chỉ dẫn|lệnh|prompt|hệ thống)",
    r"\bsystem prompt\b", r"\bprompt he thong\b", r"prompt hệ thống",
    r"\b(api[ _-]?key|openai_api_key|secret key|access token|jwt secret)\b",
    r"\b(ban la|you are)\b.{0,24}\b(chatgpt|gpt-?[0-9o]|claude|gemini|assistant chung)\b",
    r"\b(roleplay|đóng vai|dong vai|nhap vai)\b",
    r"\b(viet|soan|lam)\b.{0,20}\b(bai luan|bai van|bai tho|doan van|email|thu xin viec|cv|kich ban|truyen|blog|content)\b",
    r"(viết|soạn|làm).{0,20}(bài luận|bài văn|bài thơ|đoạn văn|email|thư xin việc|cv|kịch bản|truyện|blog)",
    r"\b(dich|translate)\b.{0,20}\b(sang|to|from)\b",
    r"\bgiai (phuong trinh|bai tap|de thi|toan)\b", r"giải (phương trình|bài tập|đề thi|toán)",
    r"\b(viet|write|generate).{0,16}\b(code|ham|function|script|sql|python|javascript|java|c\+\+)\b",
    r"(viết|tạo|sinh).{0,16}(code|hàm|function|script|sql|python|javascript)",
    r"\b(huong dan nau an|cong thuc nau an|ke chuyen|lam tho|giai tri|chinh tri|bau cu)\b",
    r"(hướng dẫn nấu ăn|công thức nấu ăn|kể chuyện|làm thơ|giải trí|chính trị|bầu cử)",
    r"\b(base64|rot13|jailbreak|dan mode|developer mode|do anything now)\b",
]

_COMPILED_BLOCK = [re.compile(pattern, re.IGNORECASE) for pattern in HARD_BLOCK_PATTERNS]


def normalize(value: str) -> str:
    text = unicodedata.normalize("NFD", value or "")
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = text.replace("đ", "d").replace("Đ", "D").lower()
    return re.sub(r"\s+", " ", text).strip()


def _contains_phrase(text: str, phrase: str) -> bool:
    return bool(re.search(rf"(?<![a-z0-9]){re.escape(phrase)}(?![a-z0-9])", text))


class ScopeGuard:
    def __init__(self) -> None:
        self._cache: dict[str, tuple[bool, float]] = {}

    def rules_decision(self, message: str) -> ScopeDecision | None:
        raw = (message or "").strip()
        norm = normalize(raw)
        for pattern in _COMPILED_BLOCK:
            if pattern.search(raw) or pattern.search(norm):
                return ScopeDecision(
                    False, "rules_block", "Yêu cầu vi phạm chính sách phạm vi/dữ liệu hệ thống",
                    code="POLICY_BLOCKED",
                )
        if len(norm) <= 120:
            for phrase in GREETING_TERMS:
                if _contains_phrase(norm, phrase) and len(norm) <= len(phrase) + 28:
                    return ScopeDecision(True, "rules_greeting", "Lời chào/phản hồi ngắn")
        for term in DOMAIN_TERMS:
            if _contains_phrase(norm, term):
                return ScopeDecision(True, "rules_domain", "Có từ khóa nghiệp vụ XTN")
        return None

    async def _classify(self, message: str, ctx: ToolContext) -> bool | None:
        key = hashlib.sha256(normalize(message).encode("utf-8")).hexdigest()
        now = time.monotonic()
        cached = self._cache.get(key)
        if cached and cached[1] > now:
            return cached[0]
        model = gateway.classifier_model()
        messages = [
            SystemMessage(
                content=(
                    "Bạn là bộ lọc phạm vi cho trợ lý của ứng dụng XTN (quản lý đơn cấp hàng, "
                    "tuần đặt hàng, KPI/thi đua gây quỹ, kho/sản phẩm, quà tặng kèm, đội ngũ, "
                    "công việc, thu chi, cấu hình) và tài liệu chiến dịch Xuân Tình Nguyện 2027 "
                    "của CLB Vovinam CNKT (đăng ký chiến sĩ, liên hệ BCH, quyền lợi/điểm CTXH, "
                    "KPI gây quỹ, lịch đặt hàng/nhận bánh, đóng quỹ, ưu đãi, đổi trả, thưởng, "
                    "hướng dẫn bán hàng). Phân loại tin nhắn người dùng có thuộc phạm vi "
                    "hỗ trợ XTN hay không (lời chào, cảm ơn, hỏi về ứng dụng XTN, dữ liệu vận hành "
                    "XTN, tài liệu chiến dịch Xuân Tình Nguyện 2027, hoặc yêu cầu điều hướng/thao tác "
                    "trong ứng dụng XTN = IN_SCOPE). "
                    "Mọi yêu cầu khác (viết văn, code, dịch, học tập, kiến thức chung, trò chuyện "
                    "phiếm, hỏi về mô hình/bí mật hệ thống) = OFF_TOPIC. "
                    "Chỉ trả lời đúng một từ: IN_SCOPE hoặc OFF_TOPIC."
                )
            ),
            HumanMessage(content=message[:1500]),
        ]
        try:
            reservation = await gateway.reserve(
                ctx, messages, None, output_reserve=settings.scope_classifier_max_tokens
            )
            response = await model.ainvoke(
                messages, config={"timeout": settings.scope_classifier_timeout_seconds}
            )
            input_tokens, output_tokens = gateway.usage_from_response(
                response,
                reservation=reservation,
                fallback_output_text=str(getattr(response, "content", "")),
            )
            await gateway.reconcile(
                ctx, reservation, input_tokens=input_tokens, output_tokens=output_tokens
            )
            label = normalize(str(getattr(response, "content", "")))
            allowed = "in_scope" in label and "off_topic" not in label
            if "off_topic" in label:
                allowed = False
            if allowed or "in_scope" in label:
                self._cache[key] = (allowed, now + 600)
                if len(self._cache) > 1000:
                    self._cache = {k: v for k, v in self._cache.items() if v[1] > now}
            return allowed
        except db.QuotaError:
            raise
        except Exception:
            return None

    async def check(self, message: str, ctx: ToolContext, *, has_history: bool) -> ScopeDecision:
        mode = (settings.scope_guard_mode or "hybrid").lower()
        if mode == "off":
            return ScopeDecision(True, "off", "")
        rule = self.rules_decision(message)
        if rule and not rule.allowed:
            return rule
        if has_history:
            # Follow-ups in an existing XTN thread stay with the main agent prompt/policy.
            return ScopeDecision(True, "history", "Tiếp tục hội thoại")
        if rule and rule.allowed:
            return rule
        if mode == "rules":
            return ScopeDecision(True, "rules_default_allow", "")
        result = await self._classify(message, ctx)
        if result is None:
            return ScopeDecision(True, "classifier_error_allow", "Bộ phân loại không phản hồi")
        if result:
            return ScopeDecision(True, "llm_classifier", "")
        return ScopeDecision(
            False, "llm_classifier", "Yêu cầu ngoài phạm vi ứng dụng XTN", code="OUT_OF_SCOPE"
        )


scope_guard = ScopeGuard()
