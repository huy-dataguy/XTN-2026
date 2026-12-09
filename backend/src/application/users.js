const repo = require("../infrastructure/repository");
const { fail } = require("../domain/policy");

async function deleteUser(id, actor, tx) {
  if (id === actor.id)
    fail(409, "SELF_DELETE", "Không thể xóa tài khoản đang đăng nhập");
  const user = await repo.getUserForUpdate(tx, id);
  if (!user || user.deletedAt)
    fail(404, "NOT_FOUND", "Không có tài khoản");
  if (user.role === "ADMIN" && user.active) {
    const admins = await repo.countActiveAdmins(tx);
    if (admins <= 1)
      fail(
        409,
        "LAST_ADMIN",
        "Không thể xóa quản trị viên đang hoạt động cuối cùng",
      );
  }
  const history = await repo.countUserHistory(tx, id);
  await repo.releaseUsernameClaim(tx, user.username);
  if (history === 0) {
    await repo.deleteUserHard(tx, id);
    return { id, deleted: true, mode: "HARD" };
  }
  const archived = await repo.archiveUser(tx, id, `deleted_${id}`);
  return {
    id,
    deleted: true,
    mode: "ARCHIVED",
    name: archived.name,
    retainedRecords: history,
  };
}

module.exports = { deleteUser };
