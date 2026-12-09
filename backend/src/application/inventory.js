const repo = require("../infrastructure/repository");
const { entity } = require("../infrastructure/transaction");
const { fail, quantities, valuation } = require("../domain/policy");
const { movement, getProduct } = require("./inventory-shared");
const productDTO = (p) => ({
  ...entity(p),
  stock:
    p.inventoryVersion === 1
      ? p.onHand - (p.damagedOnHand || 0) - p.reserved
      : null,
  physicalStock: p.onHand ?? null,
  needsMigration: p.inventoryVersion !== 1,
  version: p.revision ?? 0,
  deletedAt: p.deletedAt || null,
  deletedBy: p.deletedBy || null,
  deleteReason: p.deleteReason || null,
  receiptCount: p.receiptCount ?? null,
});
const snapshot = (p) => ({
  name: p.name,
  price: p.price,
  unitCost: p.unitCost ?? null,
  onHand: p.onHand ?? 0,
  damagedOnHand: p.damagedOnHand ?? 0,
  reserved: p.reserved ?? 0,
  active: p.active !== false,
  inventoryVersion: p.inventoryVersion ?? null,
  category: p.category || "",
  image: p.image || "",
  deletedAt: p.deletedAt || null,
});
async function recordRevision(tx, product, action, actor, reason) {
  return repo.createProductRevision(tx, {
    productId: product.id,
    revision: product.revision ?? 0,
    action,
    actorId: actor?.id,
    reason,
    snapshot: snapshot(product),
  });
}
async function createProduct(input, actor, tx) {
  const p = await repo.createProduct(tx, input);
  await movement(
    {
      productId: p.id,
      kind: "OPENING",
      sourceId: p.id,
      sellableDelta: input.openingStock,
      effectiveAt: new Date(),
    },
    actor,
    tx,
  );
  await recordRevision(tx, p, "CREATE", actor);
  return productDTO(p);
}
async function updateProduct(id, input, actor, tx) {
  const p = await getProduct(id, tx);
  const previousName = p.name;
  Object.assign(p, input);
  p.revision = (p.revision || 0) + 1;
  const saved = await repo.saveProduct(tx, p);
  const renamedOrders =
    input.name !== undefined && saved.name !== previousName
      ? await repo.syncOrderItemProductName(tx, {
          productId: saved.id,
          productName: saved.name,
        })
      : 0;
  await recordRevision(tx, saved, "UPDATE", actor);
  return { ...productDTO(saved), renamedOrders };
}
async function adjustProduct(id, input, actor, tx) {
  const p = await getProduct(id, tx);
  const available = p.onHand - p.damagedOnHand - p.reserved;
  if (input.delta < -available)
    fail(409, "RESERVED_STOCK", "Điều chỉnh vượt hàng khả dụng");
  p.onHand += input.delta;
  p.revision = (p.revision || 0) + 1;
  const saved = await repo.saveProduct(tx, p);
  await movement(
    {
      productId: p.id,
      kind: "ADJUSTMENT",
      sourceId: p.id,
      sellableDelta: input.delta,
      effectiveAt: new Date(),
    },
    actor,
    tx,
  );
  await recordRevision(tx, saved, "ADJUST", actor, input.reason);
  return productDTO(saved);
}
async function warehouseActivity(id, input, actor, tx) {
  const p = await getProduct(id, tx);
  if (
    input.damaged + input.giftGood > p.onHand - p.damagedOnHand - p.reserved ||
    input.giftDamaged > p.damagedOnHand + input.damaged
  )
    fail(409, "INSUFFICIENT_STOCK", "Không đủ hàng khả dụng/hư");
  p.onHand -= input.giftGood + input.giftDamaged;
  p.damagedOnHand += input.damaged - input.giftDamaged;
  p.revision = (p.revision || 0) + 1;
  const saved = await repo.saveProduct(tx, p);
  await movement(
    {
      productId: p.id,
      sourceId: p.id,
      kind: "WAREHOUSE_ACTIVITY",
      ...quantities({ ...input, sold: 0 }),
      ...valuation({ ...input, sold: 0 }, p),
      damaged: input.damaged,
      giftGood: input.giftGood,
      giftDamaged: input.giftDamaged,
      effectiveAt: new Date(),
    },
    actor,
    tx,
  );
  await recordRevision(tx, saved, "ACTIVITY", actor, input.reason);
  return productDTO(saved);
}
async function deleteProduct(id, input, actor, tx) {
  let p = await getProduct(id, tx, { includeDeleted: true });
  if (p.deletedAt)
    fail(409, "PRODUCT_DELETED", "Sản phẩm đã được xóa trước đó");
  if (p.revision !== input.version)
    fail(
      409,
      "STATE_CONFLICT",
      "Sản phẩm đã thay đổi; tải lại trang trước khi xóa",
    );
  if (await repo.countReceiptsByProduct(tx, id))
    fail(
      409,
      "PRODUCT_HAS_HISTORY",
      "Sản phẩm đã có đợt nhận hàng; giữ lại bằng Ngừng cấp thay vì xóa",
    );
  if (p.reserved !== 0)
    fail(
      409,
      "PRODUCT_RESERVED",
      "Sản phẩm đang giữ cho đơn chưa xử lý; hủy hoặc nhận đủ đơn trước khi xóa",
    );
  let writtenOff = null;
  if (p.onHand !== 0) {
    if (!input.writeOffStock)
      fail(
        409,
        "PRODUCT_HAS_STOCK",
        "Sản phẩm còn tồn kho; chọn xuất hủy tồn còn lại để xóa hoặc dùng Ngừng cấp",
      );
    const sellable = p.onHand - p.damagedOnHand;
    writtenOff = { sellable, damaged: p.damagedOnHand };
    await warehouseActivity(
      id,
      {
        damaged: sellable,
        giftGood: 0,
        giftDamaged: p.damagedOnHand + sellable,
        reason: `Xuất hủy tồn khi xóa sản phẩm: ${input.reason}`,
      },
      actor,
      tx,
    );
    p = await getProduct(id, tx, { includeDeleted: true });
  }
  if (p.onHand !== 0 || p.damagedOnHand !== 0)
    fail(
      409,
      "PRODUCT_STOCK_CONFLICT",
      "Không thể đưa tồn về 0; tải lại và thử lại",
    );
  const saved = await repo.archiveProduct(tx, id, {
    actorId: actor.id,
    reason: input.reason,
    revision: (p.revision || 0) + 1,
  });
  await recordRevision(tx, saved, "DELETE", actor, input.reason);
  return { ...productDTO(saved), deleted: true, writtenOff };
}
async function restoreProduct(id, input, actor, tx) {
  const p = await getProduct(id, tx, { includeDeleted: true });
  if (!p.deletedAt)
    fail(409, "PRODUCT_NOT_DELETED", "Sản phẩm hiện không bị xóa");
  if (p.revision !== input.version)
    fail(
      409,
      "STATE_CONFLICT",
      "Sản phẩm đã thay đổi; tải lại trang trước khi khôi phục",
    );
  const reason = input.reason || "Khôi phục sản phẩm";
  const saved = await repo.restoreProduct(tx, id, {
    revision: (p.revision || 0) + 1,
  });
  await recordRevision(tx, saved, "RESTORE", actor, reason);
  return { ...productDTO(saved), restored: true };
}

module.exports = {
  productDTO,
  createProduct,
  updateProduct,
  adjustProduct,
  warehouseActivity,
  deleteProduct,
  restoreProduct,
};
