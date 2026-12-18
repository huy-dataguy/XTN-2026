const repo = require("../infrastructure/repository");
const { fail } = require("../domain/policy");

const giftItemDTO = (item) => ({
  id: item.id,
  name: item.name,
  active: item.active !== false,
  revision: item.revision ?? 0,
  deletedAt: item.deletedAt || null,
  deletedBy: item.deletedBy || null,
  deleteReason: item.deleteReason || null,
  createdBy: item.createdBy || null,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
});

async function list(tx, options = {}) {
  return (await repo.listGiftItems(tx, options)).map(giftItemDTO);
}

async function create(input, actor, tx) {
  const item = await repo.createGiftItem(tx, {
    name: input.name,
    createdBy: actor.id,
  });
  return giftItemDTO(item);
}

async function update(id, input, actor, tx) {
  const current = await repo.getGiftItemForUpdate(tx, id);
  if (!current || current.deletedAt)
    fail(404, "NOT_FOUND", "Không tìm thấy quà tặng kèm");
  if (current.revision !== input.version)
    fail(
      409,
      "STATE_CONFLICT",
      "Quà tặng kèm đã thay đổi; tải lại trước khi sửa",
    );
  const saved = await repo.saveGiftItem(tx, {
    id: current.id,
    name: input.name ?? current.name,
    active: input.active ?? current.active,
    revision: current.revision + 1,
  });
  return giftItemDTO(saved);
}

async function remove(id, input, actor, tx) {
  const current = await repo.getGiftItemForUpdate(tx, id);
  if (!current) fail(404, "NOT_FOUND", "Không tìm thấy quà tặng kèm");
  if (current.deletedAt)
    fail(409, "GIFT_ITEM_ALREADY_DELETED", "Quà tặng kèm đã được xóa trước đó");
  if (current.revision !== input.version)
    fail(
      409,
      "STATE_CONFLICT",
      "Quà tặng kèm đã thay đổi; tải lại trước khi xóa",
    );
  const deleted = await repo.deleteGiftItem(tx, id, {
    actorId: actor.id,
    reason: input.reason || "Xóa quà tặng kèm",
    revision: current.revision + 1,
  });
  return { ...giftItemDTO(deleted), deleted: true };
}

async function restore(id, input, actor, tx) {
  const current = await repo.getGiftItemForUpdate(tx, id);
  if (!current) fail(404, "NOT_FOUND", "Không tìm thấy quà tặng kèm");
  if (!current.deletedAt)
    fail(409, "GIFT_ITEM_NOT_DELETED", "Quà tặng kèm hiện không bị xóa");
  if (current.revision !== input.version)
    fail(
      409,
      "STATE_CONFLICT",
      "Quà tặng kèm đã thay đổi; tải lại trước khi khôi phục",
    );
  const restored = await repo.restoreGiftItem(tx, id, {
    revision: current.revision + 1,
  });
  return { ...giftItemDTO(restored), restored: true };
}

module.exports = { giftItemDTO, list, create, update, remove, restore };
