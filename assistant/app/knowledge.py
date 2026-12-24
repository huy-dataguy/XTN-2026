"""Static handbook/knowledge base for the XTN 2027 campaign.

The campaign documents (meeting minutes, draft plan, recruitment post) are
human-curated into a versioned JSON corpus under ``assistant/knowledge/``.
Retrieval is deliberately local/deterministic (no embeddings, no web fetch):
accent-insensitive Vietnamese token scoring with field weights and keyword
phrases, returning source provenance so the agent can cite and resolve conflicts
by source priority.
"""
from __future__ import annotations

import json
import math
import re
import unicodedata
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from app.config import settings

STOPWORDS = {
    "la", "cua", "va", "co", "khong", "the", "nao", "khi", "o", "tai",
    "thi", "ma", "de", "cho", "duoc", "toi", "minh", "ban", "can", "hoi", "muon", "lam",
    "sao", "gi", "a", "nhe", "vay", "cac", "nhung", "mot", "voi", "trong", "ngoai", "tren",
    "duoi", "luc", "vao", "ra", "den", "tu", "hay", "hoac", "nhu", "nay", "kia", "do", "day",
    "roi", "nhi", "dc", "dum", "nha", "em", "anh", "chi", "cai", "chiec", "phai", "dung",
    "the nao", "duoc khong", "lam sao", "giup", "cho hoi",
}
FIELD_WEIGHTS = {"keywords": 5.0, "title": 3.0, "section": 2.0, "content": 1.0}
BIGRAM_BOOST = 1.6
PHRASE_BONUS = 3.0
MIN_SCORE = 10.0
MAX_TERM_FREQ = 3


def normalize(value: str) -> str:
    text = unicodedata.normalize("NFD", value or "")
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = text.replace("đ", "d").replace("Đ", "D").lower()
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def tokenize(value: str) -> list[str]:
    return [token for token in normalize(value).split() if token]


def query_tokens(value: str) -> list[str]:
    tokens = [token for token in tokenize(value) if token not in STOPWORDS]
    # Keep order but drop duplicates for scoring; also allow numeric tokens (kpi 200000).
    seen: set[str] = set()
    unique: list[str] = []
    for token in tokens:
        if token not in seen:
            seen.add(token)
            unique.append(token)
    return unique


class KnowledgeError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


@dataclass(frozen=True)
class KnowledgeEntry:
    id: str
    title: str
    section: str
    keywords: tuple[str, ...]
    content: str
    sources: tuple[str, ...]
    conflict: str
    _field_tokens: dict[str, dict[str, int]]
    _field_bigrams: dict[str, dict[str, int]]
    _keyword_phrases: tuple[str, ...]
    _title_norm: str
    _content_norm: str


@dataclass(frozen=True)
class KnowledgeCorpus:
    corpus_id: str
    title: str
    updated_at: str
    source_policy: str
    sources: dict[str, dict[str, Any]]
    entries: tuple[KnowledgeEntry, ...]
    _idf: dict[str, float]

    def get(self, entry_id: str) -> KnowledgeEntry | None:
        for entry in self.entries:
            if entry.id == entry_id:
                return entry
        return None

    def source_payload(self, entry: KnowledgeEntry) -> list[dict[str, Any]]:
        items = []
        for source_id in entry.sources:
            meta = self.sources.get(source_id) or {}
            items.append(
                {
                    "id": source_id,
                    "label": meta.get("label", source_id),
                    "url": meta.get("url"),
                    "priority": meta.get("priority", 99),
                    "note": meta.get("note", ""),
                }
            )
        return sorted(items, key=lambda item: item["priority"])

    def serialize(self, entry: KnowledgeEntry, score: float | None = None) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "id": entry.id,
            "title": entry.title,
            "section": entry.section,
            "content": entry.content,
            "sources": self.source_payload(entry),
        }
        if entry.conflict:
            payload["conflict"] = entry.conflict
        if score is not None:
            payload["score"] = round(score, 2)
        return payload

    def search(self, query: str, limit: int = 3) -> list[tuple[KnowledgeEntry, float]]:
        tokens = query_tokens(query)
        normalized_query = normalize(query)
        if not tokens or not normalized_query:
            return []
        bigrams = [f"{tokens[i]} {tokens[i + 1]}" for i in range(len(tokens) - 1)]
        bounded = max(1, min(int(limit or 3), 5))
        scored: list[tuple[KnowledgeEntry, float]] = []
        for entry in self.entries:
            score = 0.0
            for token in tokens:
                idf = self._idf.get(token, 0.0)
                if not idf:
                    continue
                for field, weights in FIELD_WEIGHTS.items():
                    count = entry._field_tokens[field].get(token, 0)
                    if count:
                        score += idf * weights * min(count, MAX_TERM_FREQ)
            # Adjacent-token bigrams strongly reduce syllable false positives
            # (e.g. "thời tiết" vs "thời gian" + "chi tiết").
            bigram_hit = False
            for bigram in bigrams:
                idf = self._idf.get(f"~{bigram}", 0.0)
                if not idf:
                    continue
                for field, weights in FIELD_WEIGHTS.items():
                    count = entry._field_bigrams[field].get(bigram, 0)
                    if count:
                        bigram_hit = True
                        score += idf * weights * BIGRAM_BOOST * min(count, MAX_TERM_FREQ)
            # Phrase bonus when a curated keyword phrase appears in the query or title.
            phrase_hit = False
            for phrase in entry._keyword_phrases:
                if len(phrase) < 4:
                    continue
                if phrase in normalized_query:
                    phrase_hit = True
                    score += PHRASE_BONUS + 0.5 * len(phrase.split())
                elif normalized_query and normalized_query in entry._title_norm:
                    phrase_hit = True
                    score += PHRASE_BONUS
            if score > 0 and normalized_query in entry._content_norm:
                score += PHRASE_BONUS
            # Gate: multi-word queries must match at least one adjacent-token bigram
            # or a curated keyword phrase; single-word queries must hit keyword/title.
            single_direct = False
            if len(tokens) == 1:
                token = tokens[0]
                single_direct = bool(
                    entry._field_tokens["keywords"].get(token) or entry._field_tokens["title"].get(token)
                )
            if len(tokens) > 1 and not (bigram_hit or phrase_hit):
                continue
            if len(tokens) == 1 and not single_direct:
                continue
            if score >= MIN_SCORE:
                scored.append((entry, score))
        scored.sort(key=lambda item: (-item[1], item[0].id))
        return scored[:bounded]


def _field_counts(text: str) -> dict[str, int]:
    counts: dict[str, int] = {}
    for token in tokenize(text):
        counts[token] = counts.get(token, 0) + 1
    return counts


def _bigram_counts(text: str) -> dict[str, int]:
    tokens = tokenize(text)
    counts: dict[str, int] = {}
    for index in range(len(tokens) - 1):
        bigram = f"{tokens[index]} {tokens[index + 1]}"
        counts[bigram] = counts.get(bigram, 0) + 1
    return counts


def load_corpus(path: str | Path) -> KnowledgeCorpus:
    file_path = Path(path)
    try:
        raw = json.loads(file_path.read_text(encoding="utf-8"))
    except FileNotFoundError as exc:
        raise KnowledgeError("KNOWLEDGE_UNAVAILABLE", "Chưa cấu hình kho tri thức XTN") from exc
    except (OSError, ValueError) as exc:
        raise KnowledgeError("KNOWLEDGE_INVALID", "Kho tri thức XTN không đọc được") from exc
    if not isinstance(raw, dict):
        raise KnowledgeError("KNOWLEDGE_INVALID", "Kho tri thức XTN sai định dạng")
    sources = raw.get("sources")
    raw_entries = raw.get("entries")
    if not isinstance(sources, dict) or not isinstance(raw_entries, list):
        raise KnowledgeError("KNOWLEDGE_INVALID", "Kho tri thức XTN thiếu nguồn hoặc mục")
    entries: list[KnowledgeEntry] = []
    seen_ids: set[str] = set()
    for item in raw_entries:
        if not isinstance(item, dict):
            raise KnowledgeError("KNOWLEDGE_INVALID", "Mục tri thức phải là object")
        entry_id = str(item.get("id") or "").strip()
        title = str(item.get("title") or "").strip()
        content = str(item.get("content") or "").strip()
        source_ids = item.get("sources")
        if not entry_id or not title or not content:
            raise KnowledgeError("KNOWLEDGE_INVALID", "Mục tri thức thiếu id/title/content")
        if entry_id in seen_ids:
            raise KnowledgeError("KNOWLEDGE_INVALID", f"Trùng id tri thức: {entry_id}")
        if not isinstance(source_ids, list) or not source_ids or any(str(s) not in sources for s in source_ids):
            raise KnowledgeError("KNOWLEDGE_INVALID", f"Mục {entry_id} tham chiếu nguồn không hợp lệ")
        seen_ids.add(entry_id)
        keywords = tuple(str(keyword) for keyword in (item.get("keywords") or []) if str(keyword).strip())
        section = str(item.get("section") or "").strip()
        field_tokens = {
            "keywords": _field_counts(" ".join(keywords)),
            "title": _field_counts(title),
            "section": _field_counts(section),
            "content": _field_counts(content),
        }
        field_bigrams = {
            "keywords": _bigram_counts(" ".join(keywords)),
            "title": _bigram_counts(title),
            "section": _bigram_counts(section),
            "content": _bigram_counts(content),
        }
        entries.append(
            KnowledgeEntry(
                id=entry_id,
                title=title,
                section=section,
                keywords=keywords,
                content=content,
                sources=tuple(str(source_id) for source_id in source_ids),
                conflict=str(item.get("conflict") or "").strip(),
                _field_tokens=field_tokens,
                _field_bigrams=field_bigrams,
                _keyword_phrases=tuple(normalize(keyword) for keyword in keywords if normalize(keyword)),
                _title_norm=normalize(title),
                _content_norm=normalize(content),
            )
        )
    if not entries:
        raise KnowledgeError("KNOWLEDGE_INVALID", "Kho tri thức XTN rỗng")
    document_count = len(entries)
    document_frequency: dict[str, int] = {}
    for entry in entries:
        tokens: set[str] = set()
        for field in entry._field_tokens.values():
            tokens.update(field.keys())
        for field in entry._field_bigrams.values():
            tokens.update(f"~{bigram}" for bigram in field.keys())
        for token in tokens:
            document_frequency[token] = document_frequency.get(token, 0) + 1
    idf = {
        token: math.log(1.0 + document_count / (1.0 + df))
        for token, df in document_frequency.items()
    }
    return KnowledgeCorpus(
        corpus_id=str(raw.get("corpusId") or "xtn"),
        title=str(raw.get("title") or "XTN"),
        updated_at=str(raw.get("updatedAt") or ""),
        source_policy=str(raw.get("sourcePolicy") or ""),
        sources={str(key): dict(value) for key, value in sources.items() if isinstance(value, dict)},
        entries=tuple(entries),
        _idf=idf,
    )


@lru_cache(maxsize=4)
def _cached_corpus(path: str, mtime_ns: int) -> KnowledgeCorpus:
    return load_corpus(path)


def get_corpus() -> KnowledgeCorpus:
    path = Path(settings.knowledge_path)
    try:
        mtime_ns = path.stat().st_mtime_ns
    except OSError:
        return _cached_corpus(str(path), 0)
    return _cached_corpus(str(path), mtime_ns)
