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
Product: name/price/unitCost nullable/onHand/damagedOnHand/reserved/active/inventoryVersion.
Order: id/memberId/memberName snapshot/name optional/intendedPeriodId/items snapshot/status/version.
Order name is a display label, not a business key; admin may correct it and line
productName snapshots with a reason, version check and audit, without changing
quantity, price, allocation or status. Renaming a product updates productName on
open orders (PENDING/APPROVED/PARTIALLY_RECEIVED) and bumps their version.
Approved-order statistics count remaining quantity only for APPROVED and
PARTIALLY_RECEIVED orders, grouped by intendedPeriodId and product; received
quantity is subtracted and fully received orders do not contribute. Each week
also reports active distributors created before the week ends as
eligibleMembers/orderedMembers; notOrderedMembers lists those without any order
in that intended week, excluding REJECTED and CANCELLED orders.
User: id/username/name/role/group/active/tokenVersion; deletedAt marks a tombstone
(no login, hidden from team list, id retained for history). A user without business
history may be hard-deleted; username claims are released on deletion.
Command: actor+operation+key identity, requestHash, response (no secrets).
Audit: actor/action/source/reason/after/time; no password/hash/token in returned DTOs.

A pending or rejected report does not contribute to sales/profit. Missing reports
are incomplete, not zeros represented as verified performance. Missing targets/cost
stay nullable. Cash IN-OUT labeled net cash flow, never revenue/profit/bank balance.
