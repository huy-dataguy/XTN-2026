const repo = require("../infrastructure/repository");
const { entity } = require("../infrastructure/transaction");
const {
  fail,
  owner,
  safeMoney,
  periodId,
  bounds,
  validateTimeline,
} = require("../domain/policy");
const { openPeriod, incomplete, invalidateDownstream } = require("./periods");
const { movement, getProduct } = require("./inventory-shared");
const scoped = (actor) =>
  actor.role === "ADMIN" ? null : actor.id;
const orderDTO = (order) => ({
  ...entity(order),
  deletedAt: order?.deletedAt || null,
  deletedBy: order?.deletedBy || null,
  deleteReason: order?.deleteReason || null,
});
function normalizeItems(items) {
  const map = new Map();
  for (const item of items)
    map.set(item.productId, (map.get(item.productId) || 0) + item.quantity);
  return [...map]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([productId, quantity]) => ({ productId, quantity }));
}
async function reserveItems(items, oldItems, tx) {
  const next = normalizeItems(items),
    old = new Map(oldItems.map((i) => [String(i.productId), i]));
  const quantitiesById = new Map(next.map((i) => [i.productId, i.quantity]));
  const ids = [...new Set([...old.keys(), ...quantitiesById.keys()])].sort();
  const snapshots = [];
  for (const id of ids) {
    const p = await getProduct(id, tx),
      count = quantitiesById.get(id) || 0,
      delta = count - (old.get(id)?.quantity || 0);
    if (count && !p.active) fail(409, "PRODUCT_ARCHIVED", "Sản phẩm ngừng cấp");
    if (delta > p.onHand - p.damagedOnHand - p.reserved)
      fail(409, "INSUFFICIENT_STOCK", `Không đủ hàng: ${p.name}`);
    p.reserved += delta;
    await repo.saveProduct(tx, p);
    if (count)
      snapshots.push({
        productId: p.id,
        productName: p.name,
        quantity: count,
        receivedQuantity: 0,
        price: old.get(id)?.price ?? p.price,
        unitCost: old.has(id) ? old.get(id).unitCost : p.unitCost,
      });
  }
  return snapshots;
}
async function normalizeGifts(gifts, tx, existingGifts = []) {
  if (!gifts?.length) return [];
  const existing = new Map(
    (existingGifts || [])
      .filter((gift) => gift.giftItemId)
      .map((gift) => [gift.giftItemId, gift.giftName]),
  );
  const existingCustom = new Map(
    (existingGifts || [])
      .filter((gift) => !gift.giftItemId && gift.giftName)
      .map((gift) => [gift.giftName.trim().toLowerCase(), gift.giftName]),
  );
  const merged = new Map();
  for (const line of gifts) {
    const giftItemId = line.giftItemId || null;
    let giftName = line.giftName?.trim() || "";
    if (giftItemId) {
      const item = await repo.getGiftItem(tx, giftItemId);
      if (item && !item.deletedAt) {
        if (!item.active && !existing.has(giftItemId))
          fail(
            409,
            "GIFT_ITEM_INACTIVE",
            `Quà tặng kèm đã ngừng dùng: ${item.name}`,
          );
        giftName = item.name;
      } else if (existing.has(giftItemId)) {
        giftName = existing.get(giftItemId);
      } else {
        fail(400, "INVALID_GIFT_ITEM", "Quà tặng kèm không tồn tại");
      }
    } else {
      const legacyName = existingCustom.get(giftName.toLowerCase());
      if (!legacyName)
        fail(
          400,
          "INVALID_GIFT_ITEM",
          "Cần chọn quà tặng kèm trong danh mục",
        );
      giftName = legacyName;
    }
    if (!giftName) fail(400, "INVALID_GIFT_ITEM", "Cần tên quà tặng kèm");
    const key = giftItemId ? `id:${giftItemId}` : `name:${giftName.toLowerCase()}`;
    const current = merged.get(key);
    if (current) {
      const quantity = current.quantity + line.quantity;
      if (quantity > 1000000)
        fail(400, "INVALID_GIFT_QUANTITY", "Số lượng quà tặng kèm quá lớn");
      current.quantity = quantity;
    } else {
      merged.set(key, { giftItemId, giftName, quantity: line.quantity });
    }
  }
  return [...merged.values()].sort((a, b) =>
    a.giftName.localeCompare(b.giftName, "vi"),
  );
}
async function resolveOrderWeek(input, tx) {
  if (!input.orderWeekId) return null;
  const week = await repo.getOrderWeek(tx, input.orderWeekId);
  if (!week) fail(400, "INVALID_ORDER_WEEK", "Tuần đặt hàng không tồn tại");
  if (week.locked)
    fail(
      409,
      "ORDER_WEEK_LOCKED",
      "Tuần đặt hàng đã khóa, không thể đặt hoặc sửa đơn trong tuần này",
    );
  return week;
}
async function legacyOrderWeekLocked(tx) {
  const legacyKey = periodId(new Date(Date.now() + 2 * 86400000));
  const week = await repo.getOrderWeekByStart(tx, legacyKey);
  if (week?.locked)
    fail(
      409,
      "ORDER_WEEK_LOCKED",
      "Tuần đặt hàng đã khóa, không thể đặt hoặc sửa đơn trong tuần này",
    );
}
async function createOrder(input, actor, tx, { giftsEnabled = false } = {}) {
  const week = await resolveOrderWeek(input, tx);
  if (!week) await legacyOrderWeekLocked(tx);
  const items = await reserveItems(input.items, [], tx);
  const gifts = giftsEnabled ? await normalizeGifts(input.gifts, tx) : [];
  if (!items.length && !gifts.length)
    fail(
      400,
      "EMPTY_ORDER",
      "Đơn cần có ít nhất một sản phẩm hoặc quà tặng kèm",
    );
  const order = await repo.createOrder(tx, {
    memberId: actor.id,
    memberName: actor.name,
    intendedPeriodId: week ? week.startDate : input.intendedPeriodId,
    orderWeekId: week?.id || null,
    orderWeekNumber: week?.weekNumber ?? null,
    orderWeekStart: week?.startDate || null,
    orderWeekEnd: week?.endDate || null,
    orderWeekSelected: !!week,
    items,
    gifts,
    totalAmount: safeMoney(
      items.reduce((s, i) => safeMoney(s + i.quantity * i.price), 0),
    ),
  });
  return entity(order);
}
async function amendOrder(id, input, actor, tx, { giftsEnabled = false } = {}) {
  const order = await repo.getOrderForUpdate(tx, id);
  if (!order?.memberId)
    fail(404, "NOT_FOUND", "Không tìm thấy đơn hoặc cần migrate");
  owner(actor, order.memberId);
  if (order.version !== input.version || order.status !== "PENDING")
    fail(
      409,
      "STATE_CONFLICT",
      "Đơn đã duyệt/đã đổi hoặc đã nhận hàng; tạo yêu cầu bổ sung",
    );
  if (input.orderWeekId !== undefined) {
    const week = await resolveOrderWeek(input, tx);
    order.orderWeekId = week.id;
    order.orderWeekNumber = week.weekNumber;
    order.orderWeekStart = week.startDate;
    order.orderWeekEnd = week.endDate;
    order.orderWeekSelected = true;
    order.intendedPeriodId = week.startDate;
  } else if (order.orderWeekId) {
    const currentWeek = await repo.getOrderWeek(tx, order.orderWeekId);
    if (currentWeek?.locked)
      fail(
        409,
        "ORDER_WEEK_LOCKED",
        "Tuần đặt hàng đã khóa, không thể đặt hoặc sửa đơn trong tuần này",
      );
  } else {
    await legacyOrderWeekLocked(tx);
  }
  order.items = await reserveItems(input.items, order.items, tx);
  if (giftsEnabled && input.gifts !== undefined)
    order.gifts = await normalizeGifts(input.gifts, tx, order.gifts);
  if (!order.items.length && !(order.gifts?.length))
    fail(
      400,
      "EMPTY_ORDER",
      "Đơn cần có ít nhất một sản phẩm hoặc quà tặng kèm",
    );
  order.totalAmount = safeMoney(
    order.items.reduce((s, i) => safeMoney(s + i.quantity * i.price), 0),
  );
  order.version++;
  return entity(await repo.saveOrder(tx, order));
}
async function orderStatus(id, input, actor, tx) {
  const order = await repo.getOrderForUpdate(tx, id);
  if (!order?.memberId)
    fail(404, "NOT_FOUND", "Không tìm thấy đơn hoặc cần migrate");
  owner(actor, order.memberId);
  if (order.version !== input.version)
    fail(409, "STATE_CONFLICT", "Đơn đã thay đổi");
  if (
    input.status === "APPROVED" &&
    actor.role === "ADMIN" &&
    order.status === "PENDING"
  ) {
    order.status = "APPROVED";
    order.approvedAt = new Date();
  } else if (
    ["REJECTED", "CANCELLED"].includes(input.status) &&
    ["PENDING", "APPROVED", "PARTIALLY_RECEIVED"].includes(order.status)
  ) {
    if (
      input.status === "REJECTED" &&
      (actor.role !== "ADMIN" || order.status !== "PENDING")
    )
      fail(409, "STATE_CONFLICT", "Không thể từ chối trạng thái này");
    for (const item of order.items) {
      const p = await getProduct(item.productId, tx);
      p.reserved -= item.quantity - item.receivedQuantity;
      await repo.saveProduct(tx, p);
    }
    order.status = input.status;
  } else fail(409, "STATE_CONFLICT", "Chuyển trạng thái không hợp lệ");
  order.version++;
  return entity(await repo.saveOrder(tx, order));
}
async function setPacked(id, input, actor, tx) {
  const order = await repo.getOrderForUpdate(tx, id);
  if (!order?.memberId || order.deletedAt)
    fail(404, "NOT_FOUND", "Không tìm thấy đơn hoặc cần migrate");
  if (order.version !== input.version)
    fail(409, "STATE_CONFLICT", "Đơn đã thay đổi");
  if (!["APPROVED", "PARTIALLY_RECEIVED"].includes(order.status))
    fail(409, "STATE_CONFLICT", "Chỉ đóng gói đơn đã duyệt");
  order.packedAt = input.packed ? new Date() : null;
  order.packedBy = input.packed ? actor.id : null;
  order.version++;
  return entity(await repo.saveOrder(tx, order));
}
async function receiveOrder(id, input, actor, tx) {
  const order = await repo.getOrderForUpdate(tx, id);
  if (!order?.memberId)
    fail(404, "NOT_FOUND", "Không tìm thấy đơn hoặc cần migrate");
  owner(actor, order.memberId);
  if (
    !["APPROVED", "PARTIALLY_RECEIVED"].includes(order.status) ||
    order.version !== input.version
  )
    fail(409, "STATE_CONFLICT", "Đơn chưa duyệt hoặc đã thay đổi");
  if (order.items.length > 0 && input.items.length === 0)
    fail(400, "RECEIPT_EMPTY", "Cần nhập số lượng hàng thực nhận");
  const key = periodId(input.effectiveAt);
  const member = await repo.bumpInventoryRevision(tx, order.memberId);
  if (
    !member?.createdAt ||
    +new Date(input.effectiveAt) < +bounds(periodId(member.createdAt)).start
  )
    fail(
      400,
      "BEFORE_MEMBER_JOIN",
      "Tuần nhận không được trước tuần thành viên tham gia; lịch sử cũ cần chuyển đổi có đối soát",
    );
  await openPeriod(key, tx);
  await invalidateDownstream(order.memberId, key, tx);
  const receipts = [];
  for (const received of normalizeItems(input.items)) {
    const line = order.items.find((i) => String(i.productId) === received.productId);
    if (!line || received.quantity > line.quantity - line.receivedQuantity)
      fail(409, "RECEIPT_EXCEEDS_ORDER", "Nhận vượt phần còn lại của đơn");
    const p = await getProduct(line.productId, tx);
    p.onHand -= received.quantity;
    p.reserved -= received.quantity;
    await repo.saveProduct(tx, p);
    const lot = await repo.createReceipt(tx, {
      orderId: order.id,
      memberId: order.memberId,
      productId: p.id,
      productName: line.productName,
      quantity: received.quantity,
      price: line.price,
      unitCost: line.unitCost,
      effectiveAt: input.effectiveAt,
    });
    await movement(
      {
        productId: p.id,
        sourceId: lot.id,
        kind: "TRANSFER_OUT",
        sellableDelta: -lot.quantity,
        effectiveAt: lot.effectiveAt,
      },
      actor,
      tx,
    );
    await movement(
      {
        productId: p.id,
        lotId: lot.id,
        memberId: order.memberId,
        sourceId: lot.id,
        kind: "RECEIPT",
        sellableDelta: lot.quantity,
        effectiveAt: lot.effectiveAt,
      },
      actor,
      tx,
    );
    line.receivedQuantity += lot.quantity;
    receipts.push(entity(lot));
  }
  await incomplete(order.memberId, key, tx);
  order.status =
    order.items.length === 0 ||
    order.items.every((i) => i.quantity === i.receivedQuantity)
      ? "RECEIVED"
      : "PARTIALLY_RECEIVED";
  order.version++;
  const saved = await repo.saveOrder(tx, order);
  return { id: saved.id, order: entity(saved), receipts };
}

async function correctReceipts(id, input, actor, tx) {
  const order = await repo.getOrderForUpdate(tx, id);
  if (!order?.memberId)
    fail(404, "NOT_FOUND", "Không tìm thấy đơn hoặc cần migrate");
  owner(actor, order.memberId);
  if (
    !["RECEIVED", "PARTIALLY_RECEIVED"].includes(order.status) ||
    order.version !== input.version
  )
    fail(
      409,
      "STATE_CONFLICT",
      "Đơn không còn ở trạng thái đã nhận hoặc đã thay đổi; tải lại trước khi sửa",
    );
  const receiptIds = [...new Set(input.receiptIds)].sort();
  const receipts = [];
  for (const receiptId of receiptIds) {
    const receipt = await repo.getReceiptForUpdate(tx, receiptId);
    if (!receipt || receipt.orderId !== order.id)
      fail(404, "RECEIPT_NOT_FOUND", "Không tìm thấy đợt nhận của đơn này");
    if (await repo.getReceiptVoid(tx, receipt.id))
      fail(409, "RECEIPT_ALREADY_VOID", "Đợt hàng đã được hoàn tác trước đó");
    const report = await repo.activeReportReferencesLot(tx, receipt.id);
    if (report)
      fail(
        409,
        "RECEIPT_IN_USE",
        `Đợt hàng đã nằm trong báo cáo tuần ${report.periodId} (${report.status === "PENDING" ? "chờ duyệt" : "đã duyệt"}); xử lý báo cáo trước khi hoàn tác`,
      );
    const line = order.items.find(
      (item) => String(item.productId) === String(receipt.productId),
    );
    if (!line || line.receivedQuantity < receipt.quantity)
      fail(409, "RECEIPT_LEDGER_MISMATCH", "Số đã nhận của đơn không khớp đợt hàng");
    receipts.push(receipt);
  }
  const keys = [
    ...new Set(receipts.map((receipt) => periodId(receipt.effectiveAt))),
  ].sort();
  for (const key of keys) await openPeriod(key, tx);
  for (const key of keys) await invalidateDownstream(order.memberId, key, tx);
  await repo.bumpInventoryRevision(tx, order.memberId);
  const voids = [];
  for (const receipt of receipts) {
    const originals = [
      ...(await repo.listMovementsBySourceKind(tx, receipt.id, "RECEIPT")),
      ...(await repo.listMovementsBySourceKind(tx, receipt.id, "TRANSFER_OUT")),
    ];
    if (!originals.length)
      fail(409, "RECEIPT_LEDGER_MISSING", "Không tìm thấy bút toán gốc của đợt nhận");
    const p = await getProduct(receipt.productId, tx);
    p.onHand += receipt.quantity;
    p.reserved += receipt.quantity;
    await repo.saveProduct(tx, p);
    for (const original of originals) {
      const reversal = {
        productId: original.productId,
        lotId: original.lotId,
        memberId: original.memberId,
        sourceId: `receipt-void:${receipt.id}`,
        kind: "RECEIPT_REVERSAL",
        effectiveAt: original.effectiveAt,
      };
      for (const field of [
        "sellableDelta",
        "damagedDelta",
        "sold",
        "damaged",
        "giftGood",
        "giftDamaged",
        "revenue",
        "cogs",
        "damageCost",
        "giftCost",
      ])
        reversal[field] = original[field] == null ? null : -original[field];
      await movement(reversal, actor, tx);
    }
    const line = order.items.find(
      (item) => String(item.productId) === String(receipt.productId),
    );
    line.receivedQuantity -= receipt.quantity;
    voids.push(
      entity(
        await repo.createReceiptVoid(tx, {
          receiptId: receipt.id,
          orderId: order.id,
          memberId: order.memberId,
          productId: receipt.productId,
          quantity: receipt.quantity,
          reason: input.reason,
          actorId: actor.id,
          effectiveAt: receipt.effectiveAt,
        }),
      ),
    );
  }
  validateTimeline(await repo.listMovementsByMember(tx, order.memberId));
  for (const key of keys) await incomplete(order.memberId, key, tx);
  const anyReceived = order.items.some((item) => item.receivedQuantity > 0);
  const allReceived = order.items.every(
    (item) => item.receivedQuantity === item.quantity,
  );
  order.status = allReceived
    ? "RECEIVED"
    : anyReceived
      ? "PARTIALLY_RECEIVED"
      : "APPROVED";
  order.version++;
  const saved = await repo.saveOrder(tx, order);
  return { id: saved.id, order: entity(saved), voids };
}

async function deleteOrder(id, input, actor, tx) {
  const order = await repo.getOrderForUpdate(tx, id);
  if (!order?.memberId)
    fail(404, "NOT_FOUND", "Không tìm thấy đơn hoặc cần migrate");
  if (order.deletedAt)
    fail(409, "ORDER_ALREADY_ARCHIVED", "Đơn đã được ẩn trước đó");
  if (!["CANCELLED", "REJECTED"].includes(order.status))
    fail(
      409,
      "ORDER_NOT_DELETABLE",
      "Chỉ xóa được đơn đã hủy hoặc bị từ chối",
    );
  const archived = await repo.archiveOrder(tx, id, {
    actorId: actor.id,
    reason: input.reason,
  });
  return {
    id: order.id,
    deleted: true,
    mode: "ARCHIVED",
    reason: input.reason,
    order: orderDTO(archived),
  };
}

async function restoreOrder(id, input, actor, tx) {
  const order = await repo.getOrderForUpdate(tx, id);
  if (!order?.memberId)
    fail(404, "NOT_FOUND", "Không tìm thấy đơn hoặc cần migrate");
  if (!order.deletedAt)
    fail(409, "ORDER_NOT_ARCHIVED", "Đơn hiện không bị ẩn");
  const restored = await repo.restoreOrder(tx, id);
  return {
    id: order.id,
    restored: true,
    reason: input.reason || "Khôi phục đơn",
    order: orderDTO(restored),
  };
}

module.exports = {
  scoped,
  orderDTO,
  normalizeGifts,
  createOrder,
  amendOrder,
  orderStatus,
  setPacked,
  receiveOrder,
  correctReceipts,
  deleteOrder,
  restoreOrder,
};
