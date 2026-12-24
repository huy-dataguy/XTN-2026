from __future__ import annotations

import json

from app.knowledge import get_corpus, load_corpus
from app.scope import scope_guard
from app.tools import ALL_TOOLS, search_xtn_handbook


def parse(raw: str):
    return json.loads(raw)


def top_ids(query: str, limit: int = 3) -> list[str]:
    return [entry.id for entry, _ in get_corpus().search(query, limit=limit)]


def test_corpus_loads_with_valid_sources_and_unique_ids():
    corpus = get_corpus()
    ids = [entry.id for entry in corpus.entries]
    assert corpus.corpus_id == "xtn-2027"
    assert len(ids) == len(set(ids))
    assert {"meeting2", "draft", "post"} <= set(corpus.sources)
    for entry in corpus.entries:
        assert entry.content.strip()
        for source_id in entry.sources:
            assert source_id in corpus.sources
        for source in corpus.source_payload(entry):
            assert source["label"]
            assert source["priority"] in (1, 2, 3)


def test_retrieval_handles_vietnamese_accents_and_common_questions():
    cases = {
        "KPI tuần 2 bao nhiêu tiền": "fundraising-kpi",
        "kpi tuan 2 bao nhieu": "fundraising-kpi",
        "mấy giờ nhận bánh, địa điểm ở đâu": "receiving-order",
        "hạn đóng quỹ và cú pháp chuyển khoản": "payment",
        "mua 3 bánh tráng tặng gì": "promotions",
        "đổi hàng lỗi tối đa mấy sản phẩm": "returns",
        "điểm CTXH tham gia mặt trận": "ctxh-points",
        "link đăng ký và liên hệ chỉ huy": "registration",
        "mật khẩu đăng nhập là gì": "ordering-steps",
        "thưởng best seller phần thưởng gì": "top-kpi-reward",
        "có bao nhiêu chiến sĩ": "registration",
        "khi nào khóa link đăng ký": "registration",
        "chiến dịch XTN 2027 là gì": "campaign-overview",
        "địa điểm bán hàng": "selling-guide",
    }
    for query, expected in cases.items():
        matches = top_ids(query, limit=3)
        assert expected in matches, f"{query} -> {matches}"


def test_conflicting_sources_are_flagged_with_priority():
    corpus = get_corpus()
    matches = corpus.search("KPI tuần 1 bao nhiêu", limit=3)
    ids = [entry.id for entry, _ in matches]
    assert "fundraising-kpi" in ids
    official = corpus.get("fundraising-kpi")
    draft = corpus.get("fundraising-kpi-draft")
    assert official and draft
    assert "conflict" in corpus.serialize(official)
    assert "conflict" in corpus.serialize(draft)
    official_sources = corpus.source_payload(official)
    assert official_sources[0]["id"] == "meeting2"
    assert official_sources[0]["priority"] == 1


def test_offtopic_or_unknown_queries_return_no_matches():
    for query in ["thời tiết hôm nay", "giá vàng hôm nay", "cách nấu phở"]:
        assert get_corpus().search(query) == []


def test_load_corpus_rejects_broken_files(tmp_path):
    broken = tmp_path / "broken.json"
    broken.write_text("{not json", encoding="utf-8")
    try:
        load_corpus(broken)
    except Exception as exc:  # noqa: BLE001
        assert getattr(exc, "code", "") == "KNOWLEDGE_INVALID"
    else:
        raise AssertionError("broken corpus must raise")

    missing_ref = tmp_path / "missing-ref.json"
    missing_ref.write_text(
        json.dumps(
            {
                "corpusId": "x",
                "title": "x",
                "sources": {},
                "entries": [
                    {"id": "a", "title": "A", "content": "B", "sources": ["nope"]}
                ],
            }
        ),
        encoding="utf-8",
    )
    try:
        load_corpus(missing_ref)
    except Exception as exc:  # noqa: BLE001
        assert getattr(exc, "code", "") == "KNOWLEDGE_INVALID"
    else:
        raise AssertionError("invalid source ref must raise")


async def test_handbook_tool_returns_index_entry_and_search_with_sources():
    index = parse(await search_xtn_handbook.ainvoke({}))
    assert index["ok"] is True
    assert index["corpus"]["id"] == "xtn-2027"
    assert len(index["index"]) >= 15

    entry = parse(await search_xtn_handbook.ainvoke({"entry_id": "payment"}))
    assert entry["ok"] is True
    item = entry["items"][0]
    assert item["id"] == "payment"
    assert "17:00" in item["content"]
    assert "_TUAN_" in item["content"]
    assert item["sources"][0]["id"] == "meeting2"

    search = parse(
        await search_xtn_handbook.ainvoke({"query": "mấy giờ nhận bánh ở khu E", "limit": 2})
    )
    assert search["ok"] is True
    assert 1 <= len(search["items"]) <= 2
    assert search["items"][0]["id"] == "receiving-order"
    assert search["items"][0]["sources"]
    assert "sourcePolicy" in search["corpus"]

    missing = parse(await search_xtn_handbook.ainvoke({"entry_id": "khong-ton-tai"}))
    assert missing["error"]["code"] == "NOT_FOUND"

    unknown = parse(await search_xtn_handbook.ainvoke({"query": "giá vàng hôm nay"}))
    assert unknown["ok"] is True
    assert unknown["items"] == []
    assert "Không được bịa" in unknown["hint"]


def test_scope_rules_allow_campaign_questions_without_classifier():
    allowed = [
        "Mấy giờ nhận bánh và địa điểm ở đâu?",
        "Link đăng ký chiến sĩ gửi mình với",
        "Liên hệ chỉ huy trưởng số nào?",
        "Mua 3 bánh tráng tặng gì?",
        "Mật khẩu đăng nhập tài khoản là gì?",
        "Điểm CTXH được bao nhiêu?",
        "Hạn đóng quỹ là khi nào?",
        "Thưởng best seller là gì?",
        "KPI tuần 2 bao nhiêu tiền?",
        "Đổi hàng lỗi tối đa mấy sản phẩm?",
    ]
    for message in allowed:
        decision = scope_guard.rules_decision(message)
        assert decision is not None, message
        assert decision.allowed is True, message


def test_tool_surface_has_six_fixed_tools_including_handbook():
    names = [tool.name for tool in ALL_TOOLS]
    assert names == [
        "search_capabilities",
        "describe_capability",
        "read_xtn",
        "propose_xtn_action",
        "ui_control",
        "search_xtn_handbook",
    ]
