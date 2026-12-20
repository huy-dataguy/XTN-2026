const repo = require("../infrastructure/repository");
const { objectId } = require("../infrastructure/db");
const { fail, parse, week, todayKey } = require("../domain/policy");

function effectiveWeek(week, today = todayKey()) {
  const autoLocked = week.endDate < today;
  return { ...week, locked: week.locked || autoLocked, autoLocked };
}

function addDays(iso, days) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

function validateWindow(startDate, endDate) {
  parse(week, startDate);
  if (endDate !== addDays(startDate, 6))
    fail(
      400,
      "INVALID_WEEK_RANGE",
      "Mỗi tuần phải bắt đầu thứ Hai và kéo dài đúng 7 ngày đến Chủ nhật",
    );
}

function validateOrder(existing, candidate) {
  for (const other of existing) {
    if (other.id === candidate.id) continue;
    if (other.weekNumber === candidate.weekNumber)
      fail(
        409,
        "WEEK_NUMBER_EXISTS",
        `Số thứ tự tuần ${candidate.weekNumber} đã được cấu hình`,
      );
    if (other.startDate === candidate.startDate)
      fail(409, "WEEK_RANGE_EXISTS", "Khoảng ngày tuần này đã được cấu hình");
    if (other.endDate >= candidate.startDate && other.startDate <= candidate.endDate)
      fail(409, "WEEK_RANGE_OVERLAP", "Khoảng ngày tuần bị chồng lấn");
    if (
      (other.weekNumber < candidate.weekNumber &&
        other.endDate >= candidate.startDate) ||
      (other.weekNumber > candidate.weekNumber &&
        other.startDate <= candidate.endDate)
    )
      fail(
        409,
        "WEEK_ORDER_CONFLICT",
        "Thứ tự số tuần phải tăng dần theo ngày bắt đầu",
      );
  }
}

async function list(tx) {
  const today = todayKey();
  return (await repo.listOrderWeeks(tx)).map((week) =>
    effectiveWeek(week, today),
  );
}

async function create(actor, input, tx) {
  validateWindow(input.startDate, input.endDate);
  const existing = await repo.listOrderWeeks(tx);
  validateOrder(existing, { ...input, id: null });
  return effectiveWeek(
    await repo.createOrderWeek(tx, {
      id: objectId(),
      weekNumber: input.weekNumber,
      startDate: input.startDate,
      endDate: input.endDate,
      revision: 0,
      createdBy: actor.id,
    }),
  );
}

async function update(actor, input, tx) {
  const current = await repo.getOrderWeekForUpdate(tx, input.id);
  if (!current) fail(404, "NOT_FOUND", "Không tìm thấy cấu hình tuần");
  if (current.revision !== input.version)
    fail(409, "VERSION_CONFLICT", "Cấu hình tuần đã thay đổi; tải lại trước khi sửa");
  const next = {
    id: current.id,
    weekNumber: input.weekNumber ?? current.weekNumber,
    startDate: input.startDate ?? current.startDate,
    endDate: input.endDate ?? current.endDate,
  };
  validateWindow(next.startDate, next.endDate);
  const existing = await repo.listOrderWeeks(tx);
  validateOrder(existing, next);
  return effectiveWeek(
    await repo.saveOrderWeek(tx, {
      ...next,
      revision: current.revision + 1,
    }),
  );
}

async function setLock(actor, input, tx) {
  const current = await repo.getOrderWeekForUpdate(tx, input.id);
  if (!current) fail(404, "NOT_FOUND", "Không tìm thấy cấu hình tuần");
  if (current.revision !== input.version)
    fail(409, "VERSION_CONFLICT", "Cấu hình tuần đã thay đổi; tải lại trước khi khóa");
  const today = todayKey();
  if (!input.locked && current.endDate < today)
    fail(
      409,
      "ORDER_WEEK_ENDED",
      "Tuần đã kết thúc nên tự động khóa; không thể mở khóa để đặt hàng",
    );
  if (current.locked === input.locked) return effectiveWeek(current, today);
  return effectiveWeek(
    await repo.setOrderWeekLock(tx, current.id, {
      locked: input.locked,
      actorId: actor.id,
      reason: input.reason || (input.locked ? "Khóa đặt hàng tuần" : "Mở khóa tuần"),
      revision: current.revision + 1,
    }),
    today,
  );
}

async function remove(input, tx) {
  const current = await repo.getOrderWeekForUpdate(tx, input.id);
  if (!current) fail(404, "NOT_FOUND", "Không tìm thấy cấu hình tuần");
  if (current.revision !== input.version)
    fail(409, "VERSION_CONFLICT", "Cấu hình tuần đã thay đổi; tải lại trước khi xóa");
  if ((await repo.countOrdersByOrderWeek(tx, current.id)) > 0)
    fail(
      409,
      "WEEK_IN_USE",
      "Tuần đã có đơn hàng, không thể xóa; có thể sửa số thứ tự hoặc khoảng ngày",
    );
  const deleted = await repo.deleteOrderWeek(tx, current.id);
  return { id: deleted.id, deleted: true, week: effectiveWeek(deleted) };
}

module.exports = {
  list,
  create,
  update,
  setLock,
  remove,
  validateWindow,
  effectiveWeek,
};
