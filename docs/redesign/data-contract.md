# Data contracts

Money: safe integer VND; multiplication/sum overflow rejected. IDs: ObjectId hex
strings across HTTP. Period IDs: YYYY-MM-DD Monday in Asia/Ho_Chi_Minh. Timestamps:
ISO with explicit timezone; no future business timestamps. Lists: bounded limit
(default 50, max 200), offset. Analytics range: <=26 weeks.

Receipt lot: orderId/memberId/productId/productName/quantity/price/unitCost nullable,
effectiveAt/createdAt; immutable. Movement: lotId nullable, memberId nullable for
warehouse, productId, sellableDelta/damagedDelta, sold/damage/gifts, revenue,
cogs/damageCost/giftCost nullable, effectiveAt/periodId, sourceId, actorId, createdAt.
Correction movements negate original values and reference source; no mutation.
A mistaken receipt is corrected by a receipt_voids row plus RECEIPT_REVERSAL
movements at the original effective time; warehouse onHand/reserved are restored,
order receivedQuantity/version change, and the lot leaves the member receipt list.
Voiding is rejected while a later period is closed. Received metrics net RECEIPT
and RECEIPT_REVERSAL deltas.
Receipt quantity edits (including closed short orders and mistaken full
confirmations) use an order-level adjustment command with reason, expected
version and optional effective time for increases. It sets cumulative
`receivedQuantity` per product, posts `RECEIPT_ADJUSTMENT` movements for
decreases against existing active lots, creates a new immutable receipt lot for
increases, updates warehouse onHand/reserved according to the resulting open or
finalized status, re-derives the order status, and appends an
`order_receipt_logs` row. Orders with a prior adjustment cannot be voided through
receipt_voids; use the adjustment command instead.

Order revenue: the revenue week is the Vietnam Monday week of `orders.approved_at`.
Only finalized orders (`RECEIVED` fully received, or `RECEIVED_SHORT` short-closed
with no further compensation) contribute revenue, computed as
sum(receivedQuantity × price) from the order line snapshots; sold quantity is the
received quantity and COGS is sum(receivedQuantity × unitCost), nullable when a
received line lacks cost. Pending, approved-but-not-received, partial
(`PARTIALLY_RECEIVED`, awaiting top-up), cancelled, rejected and archived orders
do not contribute. Revenue and sold quantity are a live projection over
finalized orders, so a receipt confirmed in a later week still credits the
approval week. Employee reports, DECLARATION/REVERSAL movements, report
completion and report extensions are removed; historical report rows and
declaration movements are deleted.
Order statuses: PENDING, APPROVED, PARTIALLY_RECEIVED (short received, awaiting
compensation), RECEIVED (full finalized), RECEIVED_SHORT (short finalized without
compensation), REJECTED, CANCELLED. `POST /orders/:id/short-close` finalizes a
PARTIALLY_RECEIVED order at current received quantities, releases the remaining
reservation, and logs the action. `POST /orders/:id/receipts/adjustments` edits
cumulative received quantities with reason/version and logs before/after status,
quantities and received amounts. Every adjustment, short-close and void writes an
`order_receipt_logs` row with actor snapshot, action, reason, before and after;
admins can list them at `GET /orders/receipt-logs`.
Period: id/revision/status OPEN|CLOSED; MemberPeriod: memberId/periodId,
targetRevenue nullable/group snapshot (legacy extension/complete fields are unused).
KpiPhase: id/startPeriod/endPeriod/weeklyTarget/reason/revision, configured by
admin for all members; phases for the same weeks cannot overlap. KpiSnapshot:
periodId/weeklyTarget/phaseId, immutable, frozen when the period closes. Effective
target = member override ?? weekly snapshot ?? phase target; `targetSource` reports
which one was used.
Fundraising leaderboard: read-only projection over received orders and their
approval-week revenue, never over pending or incomplete orders. Public and
non-admin responses omit all contribution/profit fields; only admin responses
include `contribution`. Non-admin weekly analytics also omit profit/cost fields
(`contribution`, `grossProfit`, `cogs`, `damageCost`, `giftCost`).
Range is one or more Vietnam weeks (max 52), optionally narrowed to inclusive
calendar `fromDate`/`toDate` bounds inside those weeks. The page defaults to seven
weeks counted back from week 1 (2026-12-07 to 2026-12-13), i.e. 2026-10-26 to
2026-12-13. It returns phase totals, per-week
totals and team/member rankings for every authenticated user. Revenue and sold
come from fully received orders; contribution is nullable when any cost line is
missing. KPI achievement uses approved-order value by order-placement week, while
rank remains revenue. `targetRevenue` is the member override ?? weekly KPI snapshot ?? phase
target; missing targets make achievement null. A member-week is eligible when
the distributor exists before the week end and was not deleted before the range
start. Team attribution uses the `member_periods.group_name` snapshot for that
week, falling back to the current group only when no snapshot exists; a member
who changes group contributes to each historical team. Rank is competition
rank by revenue descending (ties share a rank and the next rank skips); zero
revenue is unranked. The projection must not expose inventory balances, lot
costs, orders, customers or cash records.

Product: name/price/unitCost nullable/onHand/damagedOnHand/reserved/active/inventoryVersion/revision.
Products are soft-deleted (deletedAt/deletedBy/deleteReason) so the row and its
history remain available for restore; deleted products are excluded from warehouse
lists and new orders. Deletion requires the expected revision and no receipt history,
and cannot run while stock is reserved for an open order. Remaining warehouse stock
may be written off in the same command (`writeOffStock`) through a WAREHOUSE_ACTIVITY
movement at the current week: sellable units are marked damaged (damage cost) and
all damaged units leave the warehouse without a second gift expense. This write-off
is only allowed for products that never had a receipt; otherwise admin must use
Ngừng cấp. Every create, update, stock adjustment, activity, delete and restore
appends an immutable product_revisions snapshot with actor, reason, revision and
action. Restore clears the tombstone, increments the revision and records the
restore event.
OrderWeek: id/weekNumber/startDate/endDate/revision/locked/autoLocked/reopened/lockedAt/lockedBy/lockReason/reopenedAt/reopenedBy/reopenReason/createdBy; numbered weeks are
Monday–Sunday, non-overlapping, unique number and chronologically ordered.
A week whose end date is before today in Vietnam time is automatically locked
(`locked=true`, `autoLocked=true`) unless an admin reopened it
(`reopened=true`, `locked=false`, `autoLocked=false`); manual lock/unlock works
on any week, locking clears the reopen override, and unlocking an ended week
sets it. Locked weeks cannot receive new orders or pending amendments
(`ORDER_WEEK_LOCKED`) while preserving historical projections. The member order
dialog exposes the nearest open week by default and also offers reopened weeks
when any exist. OrderWeekLog: week snapshot, action (LOCK/UNLOCK and order
create/amend/status/pack/receive/receipt-adjust/short-close/receipt-void/
archive/restore), actor id/name snapshot, reason, optional order/member
snapshot and before/after JSON; written in the same transaction as each lock
or order change and listed to admins at `GET /order-weeks/logs` (optional
`weekId`, bounded limit/offset). The initial configuration seeds Tuần 1 (2026-12-07..2026-12-13) through Tuần 7
(2027-01-18..2027-01-24). Order snapshot fields: orderWeekId/orderWeekNumber/
orderWeekStart/orderWeekEnd/orderWeekSelected plus intendedPeriodId (set to
orderWeekStart for configured selections). All order-placement projections
(approved statistics, not-ordered, unreceived, received, KPI checks, fundraising
KPI) group by the explicit order-week snapshot; legacy orders without an explicit
selection use the previous Saturday–Friday derivation, so Saturday/Sunday
placements belong to the upcoming Monday week. Migration identifies explicitly
selected orders from their creation audit's non-empty orderWeekId and re-derives
all older non-selected orders with the legacy weekend rule. Order-week
configuration weeks may be edited, but a week referenced by any order cannot be
deleted. Orders are created with an orderWeekId chosen by the member; pending
amendments may change it.

AppSetting: key/revision/value jsonb/updatedBy/updatedAt. The seeded
`features.noel.enabled` boolean controls the seasonal Noel effect (default
true); admins update it with an expected revision and the change is audited.
Public config exposes the effective boolean as `features.noel`.

GiftItem: id/name/active/revision/deletedAt/deletedBy/deleteReason/createdBy;
created by an authenticated admin or employee when the gift feature flag is on,
soft-deleted and restorable. OrderGift snapshot: giftItemId nullable (null for
custom employee-entered gifts) / giftName snapshot / quantity positive integer;
stored on `orders.gifts` and never mixed into item quantities, stock totals,
order amount, KPI or revenue. With the feature flag on, an order's `items` may
be empty when at least one gift line exists; otherwise at least one positive
product item is required (`EMPTY_ORDER`). Gift-only orders complete through an
approved empty receipt confirmation with no receipt lot/revenue. Gift catalog names are shown current in weekly
gift summaries; order snapshots preserve the name at placement (open-order
amendment re-snapshots catalog names). Weekly gift summary includes orders that
are not archived and not CANCELLED/REJECTED (including PENDING), grouped by the
order-week snapshot and subject to the same `createdFrom/createdTo` creation
date filter as other statistics.

Order: id/memberId/memberName snapshot/intendedPeriodId/items snapshot/gifts snapshot/status/version/packedAt/packedBy.
API order DTO also returns server-computed orderedQuantity, receivedQuantity and
receivedAmount so old/partial/short-closed orders always show ordered versus
actually received goods. Orders are not editable after placement except the
existing pending amendment and the receiving/correction workflow. Admin can mark
an APPROVED/PARTIALLY_RECEIVED order as packed (or clear the marker) without
changing status, stock, receipts or financial projections. The active order list
excludes both finalized statuses RECEIVED and RECEIVED_SHORT unless
includeReceived=true is requested for member history.
Renaming a product updates productName snapshots on open orders
(PENDING/APPROVED/PARTIALLY_RECEIVED) and bumps their version; it never changes
quantity, price, allocation or status. Admin may archive a CANCELLED or REJECTED
order with a required reason (deletedAt/deletedBy/deleteReason on the retained row);
receipt rows and warehouse movements are never removed. Archived orders are
excluded from the active order list and exposed separately to admin for restore;
the command audit keeps the reason and full order snapshot.
Approved-order statistics count remaining quantity only for APPROVED and
PARTIALLY_RECEIVED orders, grouped by order-placement week (Saturday-before
through Friday) and product; received quantity is subtracted and fully received
orders do not contribute. The same projection returns unreceivedOrders per
order-placement week (member, order status, ordered/received/remaining quantity
and product lines) so admins can see who still owes a receipt. The same
projection also returns receivedOrders per order-placement week: orders with at
least one non-voided receipt, with cumulative ordered/received/remaining
quantities per product, receipt count, first/last receipt time and the distinct
calendar weeks in which the goods were actually received. Voided receipt lots
never contribute. Not-ordered members are active members with no order placed in
that order-placement week. Each week also reports active distributors created
before the week ends as eligibleMembers/orderedMembers; notOrderedMembers lists
those without any order placed in that week, excluding REJECTED and CANCELLED
orders. Each week also
reports kpiChecks: the actual received value sum(receivedQuantity × order price)
of orders that are APPROVED, PARTIALLY_RECEIVED, RECEIVED or RECEIVED_SHORT for
each member, grouped by the order-placement week (Saturday-before through
Friday). PENDING orders are counted separately as pendingOrders and do not
contribute to the KPI amount until an admin approves them; CANCELLED/REJECTED
orders never contribute. Approved orders with no receipt yet contribute zero
until goods are actually received; partial receipts contribute the received
quantity. The intendedPeriodId is not used for KPI grouping, so a Saturday order for the
previous intended week still belongs to the upcoming KPI week. It is compared with the member-week
target or the global KPI phase (frozen snapshot for closed weeks). belowKpi is
true when a positive target exists and the order total is lower; the
approved-only stock projection is not affected by this check. The same response
exposes kpiRangeChecks, summing every member order and every weekly target across
the requested range; the UI uses that cumulative total, so a member is below only
when the range total is below the sum of weekly targets.
User: id/username/name/role/group/active/tokenVersion; deletedAt marks a tombstone
(no login, hidden from team list, id retained for history). A user without business
history may be hard-deleted; username claims are released on deletion. ADMIN
accounts are store owners, never distributors or team members: their group is
always empty, create/update ignores or clears a supplied group, and migration
clears legacy admin group assignments with an audit event.
Command: actor+operation+key identity, requestHash, response (no secrets).
Audit: actor/action/source/reason/after/time; no password/hash/token in returned DTOs.

Pending, approved-but-not-received, partial and cancelled/rejected orders do not
contribute to revenue/profit. Missing targets/cost stay nullable. Cash IN-OUT labeled net cash flow, never revenue/profit/bank balance.
Cash statements: the client may omit `reference`; the server then generates a
unique `GD-YYYYMMDD-XXXXXXXX` code inside the write transaction. Supplied
references remain supported for imported bank data and stay deduplicated by the
unique index. Tags are admin-managed and soft-deleted (`active=false`) rather than
removed, so historical statements keep their labels; inactive tags are excluded
from filters and transaction forms unless `includeInactive=true` is requested for
the management screen, and can be renamed, archived and restored.
