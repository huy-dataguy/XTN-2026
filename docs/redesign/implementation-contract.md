# Refactor contract — 2026-10-09

Update 2026-12-24 (admin-toggleable Noel effect): the seasonal winter layer is
controlled globally by the `features.noel` flag stored in `app_settings`
(`features.noel.enabled`, default true) with revision/updatedBy metadata. Admin
reads/updates it via `GET /api/v1/settings/features` and
`PUT /api/v1/settings/noel` (`{enabled, version}` with `VERSION_CONFLICT` on
stale revision, admin-only, audited); `GET /api/v1/public/config` exposes
`features.noel` alongside `features.gifts` (no-store). The web Settings page
shows the toggle; effects still render only in the seasonal window (December to
January 5) and stay off for reduced motion or when disabled.

Update 2026-12-22 (hide profit from public and members): the public fundraising
endpoint and the authenticated fundraising endpoint for non-admin accounts omit
`contribution` from totals, weekly totals, group and member objects; admins
still receive it. `GET /analytics/weekly` for non-admin accounts also omits
`contribution`, `grossProfit`, `cogs`, `damageCost` and `giftCost` from rows,
member totals and totals. The public `/live` page and member leaderboard UI show
revenue, sold quantity and KPI only, hiding profit cards, columns and labels;
admin UI keeps profit. No schema change.

Update 2026-12-22 (reopenable order weeks with lock/unlock and change logs):
ended order weeks are still auto-locked by default, but admins may unlock and
reopen them (`POST /api/v1/order-weeks/:id/lock` with `locked:false`, `version`,
optional `reason`); `ORDER_WEEK_ENDED` is no longer returned. A reopened ended
week stays open (`locked=false`, `autoLocked=false`, `reopened=true`) until an
admin locks it again, which clears the reopen override. When any week is
reopened, the member order dialog offers a select of the nearest open week plus
reopened weeks (default nearest open week); otherwise it still shows only the
nearest open week. A new `order_week_logs` table records every manual LOCK/UNLOCK
with actor id/name, reason and before/after lock state, and every order change
in a configured week (create, amend, status, packing, receipt, receipt
adjustment, short close, receipt void, archive, restore) with actor, member,
reason and before/after order snapshots. Admins read the log at
`GET /api/v1/order-weeks/logs` (`weekId`, `limit`, `offset`); the Settings page
shows lock/unlock/reopen buttons with a required reason and a filterable log
panel. Schema adds `order_weeks.reopened/reopened_at/reopened_by/reopen_reason`
and table `order_week_logs`.

Update 2026-12-20 (receipt short-close, actual-received KPI, logged corrections):
orders may be finalized short without compensation (`RECEIVED_SHORT`) from a
PARTIALLY_RECEIVED order via `POST /api/v1/orders/:id/short-close` with reason
and version; remaining reservation is released. Revenue is recognized only when
an order is finalized (`RECEIVED` or `RECEIVED_SHORT`) and is computed from
actual received quantities × snapshot price, with COGS/sold also using received
quantities; `PARTIALLY_RECEIVED` awaiting top-up contributes zero revenue.
Member KPI and weekly KPI projections count actual received value
(`receivedQuantity × price`) for approved orders, so partial receipts already
count but un-received quantity does not. Any finalized/partial/mistaken
confirmation can be edited via
`POST /api/v1/orders/:id/receipts/adjustments` (`items` cumulative received
quantities, `version`, `reason`, optional `closeShort` and `effectiveAt` for
increases), which logs before/after snapshots with actor name, reason and
changes in `order_receipt_logs`; admins list them at
`GET /api/v1/orders/receipt-logs`. Every short-close, quantity adjustment and
legacy receipt void appends a log row. The web adds a separate admin tab
“Lịch sử sửa xác nhận” when logs exist, plus “Xác nhận nhận bù”, “Chốt nhận
thiếu”, and the editable confirmation dialog; old/partial/short orders show
ordered versus actually received quantities and received value. Schema adds
`orders.status` value `RECEIVED_SHORT` and table `order_receipt_logs`.
`contracts/requests.v1.json` is regenerated.

Update 2026-12-20: an order week is automatically locked once its end date is
before today in Vietnam time, even if no admin lock is stored; the API returns
`locked=true` and `autoLocked=true`, order creation/amendment in an ended week
returns `409 ORDER_WEEK_LOCKED`, and unlocking an ended week returns
`409 ORDER_WEEK_ENDED`. The member order dialog no longer lists all weeks: it
shows a read-only field with only the nearest open week (the current week when
open, otherwise the next open week) and submits that week automatically, so
members cannot forget or select an old week. Editing an order from a locked week
moves it to the displayed open week with an explicit notice. Admins still lock
or unlock non-ended weeks manually.

Update 2026-12-18: optional gift add-ons are controlled by
`FEATURE_GIFTS_ENABLED` (default off; exposed read-only at
`/api/v1/public/config`). When disabled, gift catalog endpoints and gift-bearing
order writes return `403 FEATURE_DISABLED`, and the web hides all gift UI; when
enabled, admins manage a separate `gift_items` catalog (create, rename,
active/inactive, soft delete/restore), any authenticated employee may also
create a catalog item, and order creators can select catalog gifts or enter
custom gift names with quantities at the bottom of an order. An order may
contain only gifts (empty product `items`) when the flag is on, but must contain
at least one product or gift (`EMPTY_ORDER`); when a gift-only order is
approved and handed over, admin confirms handover with an empty receipt item
list, which moves the order to `RECEIVED` without a receipt lot or revenue.
Gift lines are
snapshotted on `orders.gifts` (`giftItemId` nullable, `giftName`, `quantity`),
never affect inventory, order total, KPI or revenue, and follow pending-order
amendment like product lines. Weekly approved-order statistics also return a
separate per-order-week gift summary (non-archived, non-cancelled/rejected
orders, including pending) with gift quantities, distinct order/member counts
and per-member breakdowns, plus `createdFrom/createdTo` filtering.

Update 2026-12-16: numbered order weeks are admin-configured entities
(`/api/v1/order-weeks`) with a unique positive week number, a Monday start date
and a seven-day Monday–Sunday range; numbers increase chronologically and ranges
never overlap. The migration seeds the seven requested campaign weeks (Tuần 1
2026-12-07 through Tuần 7 2027-01-24) once and backfills existing orders from
their Vietnam placement date. Order creation requires choosing an order week
(`orderWeekId`, legacy `intendedPeriodId` accepted as fallback); the order keeps
an immutable snapshot of week id/number/start/end and `intendedPeriodId` is set
to that start date. Pending orders may be amended to another configured week.
Active order lists filter by `orderWeekFrom`/`orderWeekTo` (configured Monday
week keys) and all approved-order statistics, missing/unreceived/received tabs,
KPI checks, weekly KPI projections and fundraising KPI grouping use the selected
order week; orders outside every configured week fall back to the legacy
Saturday–Friday placement derivation. Statistics weeks expose weekNumber/
weekStartDate/weekEndDate and fundraising includes the configured week labels.
Revenue remains attributed to the approval Monday week and ranking rules are
unchanged. Weeks that already have orders cannot be deleted.

Update 2026-12-14: employee reports and declaration movements are removed. Revenue
is a live projection over fully RECEIVED orders, attributed to the Monday week of
`approved_at`; a receipt confirmed in a later week still credits the approval week.
Report routes, report submission/approval/correction, report completeness and
member report extensions are gone, and historical report rows plus
DECLARATION/REVERSAL movements are deleted. Period close only freezes KPI; it no
longer requires member completion. Member-held inventory and sold/damaged/gift
tracking are not maintained.

Scope: retain Express/Mongoose/React; one operational database; domain policies
separate from Mongo adapters and HTTP. Versioned /api/v1 replaces legacy writes;
/api legacy paths return 410 (no unsafe alternate write route).

Confirmed: multiple orders/receipts weekly; delayed receipts and
explicit member-period extensions; damaged inventory may be gifted. Use Vietnam
calendar weeks Monday→Monday. Submission deadline is Monday 23:59:59.999 Vietnam
after that week; admin may extend, with reason. Performance date is explicit and
separate from submission. Admin configures one KPI amount per date-range phase
for all members; a member-period target remains an optional override. Editing a
phase changes only weeks not yet frozen; each week's KPI snapshot is frozen at
period close and never rewritten.

Inventory: warehouse onHand and reserved separate. New products post opening
movement. Legacy products without inventoryVersion=1 fail writes until reviewed
migration; no inference from stock. Allocation reserves atomically; partial receipt
moves physical goods to member at actual receipt time (no separate transport stage
in this release). Each receipt is a valuation lot, with order snapshot selling price
and optional unit cost. This is explicit per-receipt costing, not implied FIFO.
Receipts reference order snapshots and effective timestamps; historical balances must stay nonnegative.
DAMAGE: sellable→damaged, cost expense once. GIFT_DAMAGED: damaged→outside,
no second expense; GIFT_GOOD: sellable→outside, own cost. Sales are sold units
at lot snapshot price. Cost missing => profit=null. Refund/returns/commission and
shipping are not invented: dashboard labels contribution before such expenses.
Product deletion is a tombstone with required expected revision and reason; it is
rejected while stock is reserved for an open order or the product has receipt
history, and those cases keep using Ngừng cấp. When no receipt history exists,
remaining stock can be written off in the same command: sellable units become
damaged (damage cost), damaged units leave without a second expense, and the
product is then tombstoned. Deleted products leave warehouse and order-picker
lists but retain immutable product_revisions snapshots so admin can audit versions
and restore them from the Đã xóa tab.

Mistaken receipts may be corrected with a reason and expected order version:
receipt lots stay immutable, reversal movements post at the original effective
time, warehouse onHand/reserved are restored, order received quantities decrease,
and order status is re-derived. The correction is rejected while a pending or
the lot while a later period is closed; closed periods must be reopened first. Voided lots are excluded from member receipt
selection and analytics nets receipt reversals into weekly received quantity.

Transactional command unit: stable actor+operation+idempotency key, canonical
payload hash, document+reservation/movement+audit+stored result, same session.
Expected state/version controls amendments. Every member-lot historical balance
must stay nonnegative after backdating/correction, not just its current balance.
Periods are persisted and touched inside approve/receive/close transactions so a
close vs write cannot pass concurrently. Multi-week analytics reads a DB snapshot,
returns member×week calendar spine, totals, missing-target flags and asOf time;
closing stock sums across lots, not across weeks. Member group snapshot on period
target configuration; absent snapshot explicitly uses current group with warning.

Order revenue is derived from received orders and is never edited directly. A
receipt correction or order state change recomputes the approval-week revenue.
Closed periods only freeze the KPI snapshot; revenue remains live and later
receipt confirmations still update their approval week.

Auth: no public admin signup; distributor signup requires configured invite.
Server resolves active user and tokenVersion from DB per request. Password resets,
logout and disabling invalidate sessions. Admin-created passwords explicit >=12.
Account deletion revokes tokens, releases the username claim, and either hard-deletes
a user with no business records or keeps a tombstone id for history; self-delete and
deleting the last active admin are rejected. Admin accounts are store owners, not
distributors or team members: they cannot place orders, their group is always
empty, and create/update must not let an admin join a team group. Admins correct
product names in the inventory screen; open order snapshots follow the new name
without changing allocation, price or status. There is no post-placement
customer-order edit surface. Admin may archive CANCELLED/REJECTED orders only, with a
required reason; the row is retained as a tombstone, receipts and warehouse
movements stay untouched, archived orders leave the active list, and admin can
restore them from the Đã ẩn tab. The command audit keeps the reason plus full order
snapshot. Archiving an order does not bypass the product deletion guard: products
with receipts still remain Ngừng cấp. Admin can mark an approved or partially
received order as packed and clear that marker; the versioned, audited
`packedAt/packedBy` fields are fulfillment metadata only and never change stock,
receipts, revenue or period projections. The active order list is sorted by the
customer-name snapshot so multiple orders from the same customer stay together.
Admins see seven ordered tabs — Chưa duyệt, Đang chuẩn bị hàng, Đang giao, Đã
nhận, Chưa đặt, Chưa đạt KPI, Tổng hợp đơn — and the screen opens on Chưa duyệt.
Every tab defaults to the current order week; another range is only shown after
opening the filter, which accepts arbitrary calendar dates and defaults to the
Saturday-before through Friday order window. The active-order endpoint accepts
`stage=pending|preparing|delivering` together with optional inclusive `from`/`to`
calendar dates (`YYYY-MM-DD`, both or neither). Pending is `PENDING`, preparing is
approved and not packed, delivering is packed or partially received; fully
received orders leave these stages. In the default window the preceding Saturday
through Friday covers a week, so Sunday placements belong to the upcoming Monday
week and consecutive order weeks overlap at the weekend. On Sunday the current
order week is the new week starting the next day. Every tab shares the same
arbitrary date range; the weekly statistics endpoint receives the selected-range
weeks plus `createdFrom`/`createdTo` and filters orders by creation date before
grouping them by order-placement week (Saturday-before through Friday), so partial
weeks are honoured. Receipt confirmation for delivered orders happens in the Đang
giao tab and loads the selected order through `GET /api/v1/orders/:id`; the Đã
nhận tab exposes received orders per order-placement week and allows undoing a
receipt confirmation.
Weekly approved-order statistics are a read-only projection over orders, excluding
fully received/cancelled/rejected orders and exposing per-week unreceived orders
plus active members who have not ordered. The same projection exposes received
orders per order-placement week: any order with a non-voided receipt, with
cumulative received quantities, receipt count/times and the actual receipt weeks,
so admins can see who has already picked up goods. A separate kpiChecks projection
sums APPROVED/PARTIALLY_RECEIVED/RECEIVED order value per member and
order-placement week (Saturday-before through Friday) and compares the total with
the member-week or global/frozen KPI target, so several smaller orders together
can meet the KPI. PENDING orders are shown separately and do not count until an
admin approves them. A Saturday order for the previous intended week still
counts in the upcoming KPI week. Each check carries the
per-order breakdown and the total is used for the result. The API also returns
`kpiRangeChecks`, which sums every member order and every weekly KPI target in the
selected range; the Chưa đạt KPI tab uses this cumulative check, so a member is
below only when the range total is below the range target. It does not
change the approved-only stock projection. The active order list accepts an
optional `search` term and matches it case-insensitively inside the customer-name
snapshot. The fundraising leaderboard is a
read-only projection for every authenticated member over fully received orders:
weekly and whole-phase revenue/contribution totals, approved-order KPI
achievement, and team/individual competition rankings by revenue. Team
attribution follows each week's member-period group
snapshot, ties share rank, zero revenue is unranked, and the response contains no
inventory, lot-cost, order or customer detail. Phase ranges are bounded to 52
weeks. The fundraising page defaults to the aggregate of seven Vietnam weeks
counted back from week 1 (2026-12-07 through 2026-12-13): 2026-10-26 through
2026-12-13. Date range filtering accepts
optional `fromDate`/`toDate` calendar dates (inclusive, both together, bounded by
the enclosing Monday weeks): revenue/contribution filter received orders by their
approval date and KPI filters approved orders by creation date, while weekly team
snapshots and the 52-week cap remain. The same projection is exposed read-only at
`/api/v1/public/fundraising` for a shareable `/live` page without login; it is
rate-limited per IP, cached briefly, and must never accept writes or expose the
viewer identity.
No impersonation until audited support can be fully validated; endpoint returns 410.
Strict JSON validation, structured errors, admin policy for internal tasks/finance,
request IDs, rate limiting, fail startup before listen if config/DB/topology invalid.

Verification: unit domain, real Mongo replica-set API tests including rollback,
concurrency, retries, damage→gift, delayed/week backdating, corrections, session
invalidation. Frontend strict tsc/lint/build + Playwright browser flow on isolated DB.
No production deployment/schema migration in this task. Migration deliverable is
read-only inventory/source inspection plus reviewed opening-stock plan.

Posting/closing also writes a shared SystemGuard in the same transaction. This
serializes backdated receipts/declarations against later period closure, including
a period newly created during the race. Receipts in weeks before member creation
are rejected to prevent totals disappearing from the membership calendar spine.
The shared guard trades posting throughput for correctness at this project scale;
benchmark before replacing it with a finer-grained scheme.
