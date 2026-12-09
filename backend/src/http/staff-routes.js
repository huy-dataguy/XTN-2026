const repo = require("../infrastructure/repository");
const { getPool, objectId } = require("../infrastructure/db");
const { snapshot, entity } = require("../infrastructure/transaction");
const p = require("../domain/policy");
const s = require("./schemas");
const { routerKit } = require("./router-kit");
const users = require("../application/users");
const bcrypt = require("bcryptjs");

async function validatedAssigneeIds(tx, assigneeIds) {
  const unique = [...new Set(assigneeIds)];
  for (const assigneeId of unique) {
    const assignee = await repo.getUserById(tx, assigneeId);
    if (
      !assignee ||
      assignee.deletedAt ||
      assignee.role !== "ADMIN" ||
      assignee.active === false
    )
      p.fail(
        400,
        "INVALID_ASSIGNEE",
        "Người phụ trách phải là chủ cửa hàng đang hoạt động",
      );
  }
  return unique;
}

function generatedStatementReference(transactionDate) {
  const businessDate = new Date(
    new Date(transactionDate).getTime() + 7 * 3600000,
  )
    .toISOString()
    .slice(0, 10)
    .replaceAll("-", "");
  return `GD-${businessDate}-${objectId().slice(8, 16).toUpperCase()}`;
}

function staffRoutes() {
  const { router, admin, mutate, list } = routerKit();
  router.get(
    "/users",
    admin,
    list((req, { limit, offset }) =>
      repo.listUsers(getPool(), { limit, offset }),
    ),
  );
  router.post(
    "/users",
    admin,
    mutate("user.create", s.user, async (req, input, tx) => {
      if (await repo.usernameExists(tx, input.username))
        p.fail(409, "DUPLICATE_USERNAME", "Tên đăng nhập đã tồn tại");
      const claimed = await repo.claimCommand(tx, {
        id: `username:${input.username}`,
        requestHash: null,
      });
      if (!claimed)
        p.fail(409, "DUPLICATE_USERNAME", "Tên đăng nhập đã tồn tại");
      return entity(
        await repo.createUser(tx, {
          ...input,
          password: await bcrypt.hash(input.password, 12),
        }),
      );
    }),
  );
  router.put(
    "/users/:id",
    admin,
    mutate(
      "user.update",
      p.z
        .object({
          name: p.text.optional(),
          group: p.z.string().max(100).optional(),
          active: p.z.boolean().optional(),
        })
        .strict(),
      async (req, input, tx) => {
        if (req.params.id === req.actor.id && input.active === false)
          p.fail(409, "SELF_DISABLE", "Không tự khóa tài khoản đang dùng");
        const user = await repo.getUserForUpdate(tx, req.params.id);
        if (!user || user.deletedAt)
          p.fail(404, "NOT_FOUND", "Không có tài khoản");
        if (input.name !== undefined) user.name = input.name;
        if (user.role !== "ADMIN" && input.group !== undefined)
          user.group = input.group;
        if (user.role === "ADMIN") user.group = "";
        if (input.active !== undefined) {
          user.active = input.active;
          user.tokenVersion = (user.tokenVersion || 0) + 1;
        }
        return entity(
          await repo.updateUser(tx, user.id, {
            name: user.name,
            group: user.group,
            active: user.active,
            tokenVersion: user.tokenVersion,
          }),
        );
      },
    ),
  );
  router.put(
    "/users/:id/password",
    admin,
    mutate(
      "user.password",
      p.z.object({ password: s.password }).strict(),
      async (req, input, tx) => {
        const user = await repo.getUserForUpdate(tx, req.params.id);
        if (!user || user.deletedAt)
          p.fail(404, "NOT_FOUND", "Không có tài khoản");
        await repo.updateUser(tx, user.id, {
          password: await bcrypt.hash(input.password, 12),
          tokenVersion: (user.tokenVersion || 0) + 1,
        });
        return { id: user.id, ok: true };
      },
    ),
  );
  router.delete(
    "/users/:id",
    admin,
    mutate(
      "user.delete",
      p.z.object({ reason: p.text }).strict(),
      (req, _input, tx) => users.deleteUser(req.params.id, req.actor, tx),
    ),
  );
  router.get(
    "/tasks",
    admin,
    list((req, { limit, offset }) =>
      repo.listTasks(getPool(), { limit, offset }),
    ),
  );
  router.post(
    "/tasks",
    admin,
    mutate("task.create", s.task, async (req, input, tx) => {
      const assignees = await validatedAssigneeIds(tx, input.assigneeIds);
      return entity(
        await repo.createTask(tx, {
          ...input,
          assignees,
          creator: req.actor.id,
        }),
      );
    }),
  );
  router.put(
    "/tasks/:id",
    admin,
    mutate(
      "task.update",
      p.z
        .object({
          status: p.z
            .enum(["TODO", "IN_PROGRESS", "REVIEW", "DONE"])
            .optional(),
          active: p.z.boolean().optional(),
          assigneeIds: p.z.array(p.id).max(50).optional(),
        })
        .strict(),
      async (req, input, tx) => {
        const patch = { status: input.status, active: input.active };
        if (input.assigneeIds !== undefined)
          patch.assignees = await validatedAssigneeIds(tx, input.assigneeIds);
        const task = await repo.updateTask(tx, req.params.id, patch);
        if (!task) p.fail(404, "NOT_FOUND", "Không có công việc");
        return entity(task);
      },
    ),
  );
  router.get(
    "/tags",
    admin,
    list((req, { limit, offset }) =>
      repo.listTags(getPool(), {
        limit,
        offset,
        includeInactive: req.query.includeInactive === "true",
      }),
    ),
  );
  router.post(
    "/tags",
    admin,
    mutate(
      "tag.create",
      p.z
        .object({
          name: p.text,
          color: p.z
            .enum([
              "red",
              "blue",
              "green",
              "yellow",
              "purple",
              "gray",
              "orange",
              "teal",
            ])
            .default("green"),
        })
        .strict(),
      async (req, input, tx) => entity(await repo.createTag(tx, input)),
    ),
  );
  router.put(
    "/tags/:id",
    admin,
    mutate(
      "tag.update",
      p.z
        .object({ name: p.text.optional(), active: p.z.boolean().optional() })
        .strict(),
      async (req, input, tx) => {
        const tag = await repo.updateTag(tx, req.params.id, input);
        if (!tag) p.fail(404, "NOT_FOUND", "Không có nhãn");
        return entity(tag);
      },
    ),
  );
  router.get(
    "/groups",
    admin,
    list((req, { limit, offset }) =>
      repo.listGroups(getPool(), { limit, offset }),
    ),
  );
  router.post(
    "/groups",
    admin,
    mutate(
      "group.create",
      s.group,
      async (req, input, tx) => entity(await repo.createGroup(tx, input)),
    ),
  );
  router.put(
    "/groups/:id",
    admin,
    mutate(
      "group.update",
      p.z
        .object({ name: p.text.optional(), active: p.z.boolean().optional() })
        .strict(),
      async (req, input, tx) => {
        const group = await repo.updateGroup(tx, req.params.id, input);
        if (!group) p.fail(404, "NOT_FOUND", "Không có nhóm");
        return entity(group);
      },
    ),
  );
  router.get("/cash/summary", admin, async (req, res) =>
    res.json(
      await snapshot(async (tx) => {
        const tagId = req.query.tagId
          ? p.parse(p.id, req.query.tagId)
          : undefined;
        const { cashIn, cashOut } = await repo.cashSummary(tx, tagId);
        return { cashIn, cashOut, netCashFlow: cashIn - cashOut };
      }),
    ),
  );
  router.get(
    "/statements",
    admin,
    list((req, { limit, offset }) =>
      repo.listStatements(getPool(), {
        tagId: req.query.tagId ? p.parse(p.id, req.query.tagId) : undefined,
        limit,
        offset,
      }),
    ),
  );
  router.post(
    "/statements",
    admin,
    mutate(
      "cash.create",
      p.z
        .object({
          transactionDate: p.timestamp,
          type: p.z.enum(["IN", "OUT"]),
          amount: p.money.refine((v) => v > 0),
          partnerName: p.text,
          description: p.z.string().max(2000).default(""),
          reference: p.z.string().trim().max(200).optional(),
          tags: p.z.array(p.id).max(20).default([]),
        })
        .strict(),
      async (req, input, tx) => {
        for (const tag of input.tags) {
          if (!(await repo.activeTagExists(tx, tag)))
            p.fail(400, "INVALID_TAG", "Nhãn không hợp lệ");
        }
        let reference = input.reference;
        if (reference) {
          if (await repo.getStatementByReference(tx, reference))
            p.fail(409, "DUPLICATE_REFERENCE", "Mã giao dịch đã được ghi nhận");
          const claimed = await repo.claimCommand(tx, {
            id: `bank:${reference}`,
            requestHash: null,
          });
          if (!claimed)
            p.fail(409, "DUPLICATE_REFERENCE", "Mã giao dịch đã được ghi nhận");
        } else {
          for (let attempt = 0; attempt < 5 && !reference; attempt += 1) {
            const candidate = generatedStatementReference(input.transactionDate);
            if (await repo.getStatementByReference(tx, candidate)) continue;
            const claimed = await repo.claimCommand(tx, {
              id: `bank:${candidate}`,
              requestHash: null,
            });
            if (claimed) reference = candidate;
          }
          if (!reference)
            p.fail(
              503,
              "REFERENCE_GENERATION_FAILED",
              "Không sinh được mã giao dịch, vui lòng thử lại",
            );
        }
        return entity(await repo.createStatement(tx, { ...input, reference }));
      },
    ),
  );
  router.post(
    "/statements/:id/void",
    admin,
    mutate(
      "cash.void",
      p.z.object({ reason: p.text }).strict(),
      async (req, input, tx) => {
        const statement = await repo.voidStatement(tx, req.params.id);
        if (!statement)
          p.fail(409, "STATE_CONFLICT", "Giao dịch không còn hiệu lực");
        return entity(statement);
      },
    ),
  );
  router.get(
    "/audit",
    admin,
    list((req, { limit, offset }) =>
      repo.listAudit(getPool(), { limit, offset }),
    ),
  );

  return router;
}
module.exports = { staffRoutes };
