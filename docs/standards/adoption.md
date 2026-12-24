# Adoption — Software Build Standard suite

- Suite version: `2.1.0` (`~/.agents/skills/software-build-standard`)
- Cập nhật: 2026-12-24
- Người cập nhật: coding agent theo yêu cầu chủ dự án

## Trạng thái skill

| Skill | Version | Trạng thái | Ghi chú / phạm vi |
|---|---|---|---|
| `software-build-standard` | 2.1.0 | adopted | Quy trình chung, contract/ADR, DoD, evidence, security nền tảng, governance. |
| `frontend-engineering` | 1.1.0 | adopted một phần | `/inventory?tab=products\|gifts\|lots\|deleted` + bridge `inventory_tab`/`inventory_search`; `/` dùng `from/to`; UI contract ghi ở `docs/standards/ui-contract.md`. Còn nợ URL state: `/orders`, `/members`, `/finance`, `/tasks`, `/logs`, `/settings`. |
| `backend-engineering` | 1.1.0 | adopted | JWT user forward, DB assistant riêng, RBAC/ownership server, `Idempotency-Key` đúng contract, transaction/atomic claim, scope/quota/origin tests. |
| `data-modeling` | 1.1.0 | adopted | Mô hình OLTP hiện có của XTN giữ nguyên; áp dụng checklist khi thay đổi schema/migration/additive/đối soát. Chưa có OLAP store riêng. |
| `ai-engineering` | 1.0.0 | adopted | `assistant/`: catalog 64 operation + 6 tool cố định (5 nghiệp vụ + `search_xtn_handbook` corpus tĩnh chiến dịch XTN 2027 có nguồn/ưu tiên), HITL confirm, scope guard, quota reserve/reconcile, audit, eval/UX; chi tiết `docs/ai-agent/enterprise/`. |

## Quyết định riêng của dự án (không phải vi phạm chuẩn)

| Quyết định | Lý do | Tài liệu | Ghi chú |
|---|---|---|---|
| Panel AI tự viết thay vì dùng thư viện chat có sẵn | Kiểm soát bundle, modal xác nhận, quyền/phiên, chi phí | `docs/ai-agent/enterprise/01-phan-tich.md` | Chỉ xem lại khi có yêu cầu mới; không ràng buộc công nghệ trong chuẩn. |
| Scope classifier hybrid fail-open | Ưu tiên availability local; rules hard-block + system prompt + quota bù | `docs/ai-agent/enterprise/04-bao-mat.md` | Cân nhắc fail-closed khi production/có abuse thật. |
| Stack/CSS/query hiện có của XTN | Quyết định của dự án, không thuộc luật chuẩn chung | `docs/redesign/` | Chuẩn không quy định framework/công nghệ cụ thể. |

## Việc cần chuẩn hóa tiếp

- Đưa navigation state còn local lên URL + validate: orders (tab/filter/tuần/tìm
  kiếm), members (filter ban/vai trò/tìm), finance (tab/filter), tasks (filter),
  logs (tab/filter/ngày/tìm), settings (section).
- Bổ sung UI action tương ứng vào `docs/standards/ui-contract.md` nếu assistant cần điều khiển; test deep-link/reload/back.
- Khi thêm API XTN: cập nhật `assistant/scripts/build_catalog.py` → contract →
  test drift; không nhân bản tool.
- Khi thay đổi schema: áp dụng checklist `data-modeling` (migration/additive/đối soát).

## Kiểm chứng chuẩn

```bash
python3 ~/.agents/skills/software-build-standard/scripts/validate_suite.py
# suite 2.1.0; 5 skills; 204 rules; 0 errors; 0 warnings
```
