const { snapshot } = require("../infrastructure/transaction");
const repo = require("../infrastructure/repository");
const s = require("./schemas");
const p = require("../domain/policy");
const { routerKit } = require("./router-kit");
const orderWeeks = require("../application/order-weeks");

function weekRoutes() {
  const { router, admin, mutate } = routerKit();

  router.get("/order-weeks", async (req, res) => {
    res.json(
      await snapshot(async (tx) => ({
        items: await orderWeeks.list(tx),
      })),
    );
  });

  router.get("/order-weeks/logs", admin, async (req, res) => {
    const day = p.z.iso.date();
    const input = p.parse(
      p.z
        .object({
          weekId: p.id.optional(),
          action: p.z
            .enum([
              "LOCK",
              "UNLOCK",
              "ORDER_CREATE",
              "ORDER_AMEND",
              "ORDER_STATUS",
              "ORDER_PACK",
              "ORDER_RECEIVE",
              "ORDER_RECEIPT_ADJUST",
              "ORDER_SHORT_CLOSE",
              "ORDER_RECEIPT_VOID",
              "ORDER_ARCHIVE",
              "ORDER_RESTORE",
            ])
            .optional(),
          search: p.z.string().trim().min(1).max(120).optional(),
          fromDate: day.optional(),
          toDate: day.optional(),
          limit: p.z.coerce.number().int().min(1).max(200).default(50),
          offset: p.z.coerce.number().int().min(0).max(100000).default(0),
        })
        .strict(),
      req.query,
    );
    if (
      !!input.fromDate !== !!input.toDate ||
      (input.fromDate && input.fromDate > input.toDate)
    )
      p.fail(400, "INVALID_RANGE", "Khoảng ngày không hợp lệ");
    res.json(
      await snapshot(async (tx) => {
        const items = await repo.listOrderWeekLogs(tx, input);
        const total = await repo.countOrderWeekLogs(tx, input);
        return {
          items,
          total,
          offset: input.offset,
          limit: input.limit,
          hasMore: input.offset + items.length < total,
        };
      }),
    );
  });

  router.post(
    "/order-weeks",
    admin,
    mutate("order-week.create", s.orderWeek, (req, input, tx) =>
      orderWeeks.create(req.actor, input, tx),
    ),
  );

  router.patch(
    "/order-weeks/:id",
    admin,
    mutate("order-week.update", s.orderWeekUpdate, (req, input, tx) =>
      orderWeeks.update(req.actor, { ...input, id: req.params.id }, tx),
    ),
  );

  router.post(
    "/order-weeks/:id/lock",
    admin,
    mutate("order-week.lock", s.orderWeekLock, (req, input, tx) =>
      orderWeeks.setLock(req.actor, { ...input, id: req.params.id }, tx),
    ),
  );

  router.delete(
    "/order-weeks/:id",
    admin,
    mutate("order-week.delete", s.orderWeekDelete, (req, input, tx) =>
      orderWeeks.remove({ ...input, id: req.params.id }, tx),
    ),
  );

  return router;
}

module.exports = { weekRoutes };
