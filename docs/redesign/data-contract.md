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
Voiding is rejected while a PENDING/APPROVED report references the lot or a later
period is closed. Received metrics net RECEIPT and RECEIPT_REVERSAL deltas.

Report: memberId/periodId/lines(lotId,effectiveAt,sold,damaged,giftGood,giftDamaged)/
notes/status/version/replacesId nullable/submittedAt/approvedAt; totals derived.
Period: id/revision/status OPEN|CLOSED; MemberPeriod: memberId/periodId,
extensionUntil/extensionReason/complete/completedAt/targetRevenue nullable/group snapshot.
KpiPhase: id/startPeriod/endPeriod/weeklyTarget/reason/revision, configured by
admin for all members; phases for the same weeks cannot overlap. KpiSnapshot:
periodId/weeklyTarget/phaseId, immutable, frozen when a member completes the week
or the period closes. Effective target = member override ?? weekly snapshot ??
phase target; `targetSource` reports which one was used. Default deadline is
calculated from period bounds; API returns deadlineAt.
Fundraising leaderboard: read-only projection over reports status APPROVED and
their DECLARATION movements, never over pending/rejected/superseded reports.
Range is one or more Vietnam weeks (max 52). It returns phase totals, per-week
totals and team/member rankings for every authenticated user. Revenue and sold
come from accepted declarations; contribution is nullable when any cost line is
missing. `targetRevenue` is the member override ?? weekly KPI snapshot ?? phase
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
Order: id/memberId/memberName snapshot/intendedPeriodId/items snapshot/status/version/packedAt/packedBy.
Orders are not editable after placement except the existing pending amendment and
receiving workflow. Admin can mark an APPROVED/PARTIALLY_RECEIVED order as packed
(or clear the marker) without changing status, stock, receipts or financial
projections. The active order list is grouped by the memberName snapshot so
multiple orders from one customer stay adjacent, newest first within a customer.
Renaming a product updates productName snapshots on open orders
(PENDING/APPROVED/PARTIALLY_RECEIVED) and bumps their version; it never changes
quantity, price, allocation or status. Admin may archive a CANCELLED or REJECTED
order with a required reason (deletedAt/deletedBy/deleteReason on the retained row);
receipt rows and warehouse movements are never removed. Archived orders are
excluded from the active order list and exposed separately to admin for restore;
the command audit keeps the reason and full order snapshot.
Approved-order statistics count remaining quantity only for APPROVED and
PARTIALLY_RECEIVED orders, grouped by intendedPeriodId and product; received
quantity is subtracted and fully received orders do not contribute. The same
projection returns unreceivedOrders per week (member, order status, ordered/
received/remaining quantity and product lines) so admins can see who still owes
a receipt. The same projection also returns receivedOrders per intended week:
orders with at least one non-voided receipt, with cumulative ordered/received/
remaining quantities per product, receipt count, first/last receipt time and the
distinct calendar weeks in which the goods were actually received. Voided receipt
lots never contribute. Not-ordered members are active members with no order that week. Each week
also reports active distributors created before the week ends as
eligibleMembers/orderedMembers; notOrderedMembers lists those without any order
in that intended week, excluding REJECTED and CANCELLED orders. Each week also
reports kpiChecks: the full ordered value (quantity × order price, including
PENDING) of all non-REJECTED/non-CANCELLED orders for each member in the
intended week, compared with the member-week target or the global KPI phase
(frozen snapshot for closed weeks). belowKpi is true when a positive target
exists and the order total is lower; the approved-only stock projection is
not affected by this check.
User: id/username/name/role/group/active/tokenVersion; deletedAt marks a tombstone
(no login, hidden from team list, id retained for history). A user without business
history may be hard-deleted; username claims are released on deletion. ADMIN
accounts are store owners, never distributors or team members: their group is
always empty, create/update ignores or clears a supplied group, and migration
clears legacy admin group assignments with an audit event.
Command: actor+operation+key identity, requestHash, response (no secrets).
Audit: actor/action/source/reason/after/time; no password/hash/token in returned DTOs.

A pending or rejected report does not contribute to sales/profit. Missing reports
are incomplete, not zeros represented as verified performance. Missing targets/cost
stay nullable. Cash IN-OUT labeled net cash flow, never revenue/profit/bank balance.
Cash statements: the client may omit `reference`; the server then generates a
unique `GD-YYYYMMDD-XXXXXXXX` code inside the write transaction. Supplied
references remain supported for imported bank data and stay deduplicated by the
unique index. Tags are admin-managed and soft-deleted (`active=false`) rather than
removed, so historical statements keep their labels; inactive tags are excluded
from filters and transaction forms unless `includeInactive=true` is requested for
the management screen, and can be renamed, archived and restored.
