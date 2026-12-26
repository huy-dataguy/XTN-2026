const repo = require("../infrastructure/repository");
const { getPool } = require("../infrastructure/db");
const { snapshot } = require("../infrastructure/transaction");
const p = require("../domain/policy");
const s = require("./schemas");
const { routerKit } = require("./router-kit");
const commerce = {
  ...require("../application/inventory"),
  ...require("../application/orders"),
};
const analytics = require("../application/analytics");
const fundraising = require("../application/fundraising");
const orderStatistics = require("../application/order-statistics");
function parseFundraisingRange(req, extra = {}) {
  const day = p.z.iso.date();
  const input = p.parse(
    p.z
      .object({
        ...extra,
        from: p.week,
        to: p.week,
        fromDate: day.optional(),
        toDate: day.optional(),
      })
      .strict(),
    req.query,
  );
  if (!!input.fromDate !== !!input.toDate)
    p.fail(400, "INVALID_RANGE", "Khoảng ngày không hợp lệ");
  if (input.fromDate) {
    const lastDate = new Date(
      +p.bounds(input.to).end - 1 + 7 * 3600000,
    )
      .toISOString()
      .slice(0, 10);
    if (
      input.fromDate > input.toDate ||
      input.fromDate < input.from ||
      input.toDate > lastDate
    )
      p.fail(400, "INVALID_RANGE", "Khoảng ngày không hợp lệ");
  }
  return input;
}
function commerceRoutes(config = {}) {
  const { router, admin, mutate, list } = routerKit();
  const giftsEnabled = config.features?.gifts === true;
  router.get("/migration/status", admin, async (req, res) =>
    res.json({
      products: await repo.countLegacyProducts(getPool()),
      orders: await repo.countLegacyOrders(getPool()),
      reports: await repo.countLegacyReports(getPool()),
    }),
  );
  router.get(
    "/products",
    list(
      (req, { limit, offset }) =>
        repo.listProducts(getPool(), { limit, offset }),
      commerce.productDTO,
    ),
  );
  router.post(
    "/products",
    admin,
    mutate("product.create", s.product, (req, input, tx) =>
      commerce.createProduct(input, req.actor, tx),
    ),
  );
  router.get(
    "/products/deleted",
    admin,
    list(
      (req, { limit, offset }) =>
        repo.listDeletedProducts(getPool(), { limit, offset }),
      commerce.productDTO,
    ),
  );
  router.get("/products/:id/history", admin, async (req, res) =>
    res.json(
      await snapshot(async (tx) => ({
        items: await repo.listProductRevisions(tx, req.params.id, {
          limit: 100,
        }),
      })),
    ),
  );
  router.put(
    "/products/:id",
    admin,
    mutate("product.update", s.productUpdate, (req, input, tx) =>
      commerce.updateProduct(req.params.id, input, req.actor, tx),
    ),
  );
  router.delete(
    "/products/:id",
    admin,
    mutate("product.delete", s.productDelete, (req, input, tx) =>
      commerce.deleteProduct(req.params.id, input, req.actor, tx),
    ),
  );
  router.post(
    "/products/:id/restore",
    admin,
    mutate("product.restore", s.productRestore, (req, input, tx) =>
      commerce.restoreProduct(req.params.id, input, req.actor, tx),
    ),
  );
  router.post(
    "/products/:id/adjust",
    admin,
    mutate(
      "product.adjust",
      p.z
        .object({
          delta: p.z
            .number()
            .int()
            .min(-1000000)
            .max(1000000)
            .refine((v) => v !== 0),
          reason: p.text,
        })
        .strict(),
      (req, input, tx) =>
        commerce.adjustProduct(req.params.id, input, req.actor, tx),
    ),
  );
  router.post(
    "/products/:id/activity",
    admin,
    mutate("warehouse.activity", s.warehouse, (req, input, tx) =>
      commerce.warehouseActivity(req.params.id, input, req.actor, tx),
    ),
  );
  router.get(
    "/orders",
    list(
      (req, { limit, offset }) => {
        const day = p.z.iso.date();
        const range = p.parse(
          p.z.object({
            from: day.optional(),
            to: day.optional(),
            orderWeekFrom: p.week.optional(),
            orderWeekTo: p.week.optional(),
            stage: p.z.enum(["pending", "preparing", "delivering"]).optional(),
            search: p.z.string().trim().min(1).max(100).optional(),
            includeReceived: p.z.enum(["true", "false"]).optional(),
          }),
          req.query,
        );
        if (!!range.from !== !!range.to || (range.from && range.from > range.to))
          p.fail(400, "INVALID_RANGE", "Khoảng ngày không hợp lệ");
        if (
          !!range.orderWeekFrom !== !!range.orderWeekTo ||
          (range.orderWeekFrom && range.orderWeekFrom > range.orderWeekTo)
        )
          p.fail(400, "INVALID_RANGE", "Khoảng tuần đặt hàng không hợp lệ");
        return repo.listOrders(getPool(), {
          memberId: commerce.scoped(req.actor),
          limit,
          offset,
          from: range.from,
          to: range.to,
          orderWeekFrom: range.orderWeekFrom,
          orderWeekTo: range.orderWeekTo,
          stage: range.stage,
          search: range.search,
          includeReceived: range.includeReceived === "true",
        });
      },
      commerce.orderDTO,
    ),
  );
  router.get(
    "/orders/archived",
    admin,
    list(
      (req, { limit, offset }) =>
        repo.listArchivedOrders(getPool(), { limit, offset }),
      commerce.orderDTO,
    ),
  );
  router.get(
    "/orders/statistics",
    admin,
    async (req, res) => {
      const day = p.z.iso.date();
      const input = p.parse(
        p.z
          .object({
            from: p.week,
            to: p.week,
            createdFrom: day.optional(),
            createdTo: day.optional(),
          })
          .strict(),
        req.query,
      );
      if (
        !!input.createdFrom !== !!input.createdTo ||
        (input.createdFrom && input.createdFrom > input.createdTo)
      )
        p.fail(400, "INVALID_RANGE", "Khoảng ngày không hợp lệ");
      const createdRange = input.createdFrom
        ? {
            start: new Date(`${input.createdFrom}T00:00:00+07:00`),
            end: new Date(
              +new Date(`${input.createdTo}T00:00:00+07:00`) + 86400000,
            ),
          }
        : null;
      res.json(
        await snapshot((tx) =>
          orderStatistics.approvedWeekly(
            input.from,
            input.to,
            tx,
            createdRange,
            { includeGifts: giftsEnabled },
          ),
        ),
      );
    },
  );
  router.get(
    "/orders/receipt-logs",
    admin,
    async (req, res) => {
      const day = p.z.iso.date();
      const input = p.parse(
        p.z
          .object({
            weekId: p.id.optional(),
            action: p.z
              .enum(["ADJUST_RECEIPT", "SHORT_CLOSE", "VOID_RECEIPT"])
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
          const items = await repo.listOrderReceiptLogs(tx, input);
          const total = await repo.countOrderReceiptLogs(tx, input);
          return {
            items,
            total,
            offset: input.offset,
            limit: input.limit,
            hasMore: input.offset + items.length < total,
          };
        }),
      );
    },
  );
  router.get("/orders/:id", async (req, res) => {
    res.json(
      await snapshot(async (tx) => {
        const order = await repo.getOrder(tx, req.params.id);
        if (!order?.memberId || order.deletedAt)
          p.fail(404, "NOT_FOUND", "Không tìm thấy đơn");
        p.owner(req.actor, order.memberId);
        return commerce.orderDTO(order);
      }),
    );
  });
  router.post(
    "/orders",
    mutate("order.create", s.order, (req, input, tx) => {
      if (req.actor.role !== "DISTRIBUTOR")
        p.fail(403, "MEMBER_ONLY", "Chỉ thành viên đặt yêu cầu cấp hàng");
      if (!giftsEnabled && input.gifts.length > 0)
        p.fail(
          403,
          "FEATURE_DISABLED",
          "Tính năng quà tặng kèm đang tắt trong cấu hình",
        );
      return commerce.createOrder(input, req.actor, tx, { giftsEnabled });
    }),
  );
  router.put(
    "/orders/:id",
    mutate("order.amend", s.orderUpdate, (req, input, tx) => {
      if (!giftsEnabled && input.gifts?.length)
        p.fail(
          403,
          "FEATURE_DISABLED",
          "Tính năng quà tặng kèm đang tắt trong cấu hình",
        );
      return commerce.amendOrder(req.params.id, input, req.actor, tx, {
        giftsEnabled,
      });
    }),
  );
  router.delete(
    "/orders/:id",
    admin,
    mutate("order.delete", s.orderDelete, (req, input, tx) =>
      commerce.deleteOrder(req.params.id, input, req.actor, tx),
    ),
  );
  router.post(
    "/orders/:id/restore",
    admin,
    mutate("order.restore", s.orderRestore, (req, input, tx) =>
      commerce.restoreOrder(req.params.id, input, req.actor, tx),
    ),
  );
  router.put(
    "/orders/:id/status",
    mutate("order.status", s.status, (req, input, tx) =>
      commerce.orderStatus(req.params.id, input, req.actor, tx),
    ),
  );
  router.put(
    "/orders/:id/packing",
    admin,
    mutate("order.packing", s.orderPacking, (req, input, tx) =>
      commerce.setPacked(req.params.id, input, req.actor, tx),
    ),
  );
  router.get("/orders/:id/receipts", async (req, res) => {
    res.json(
      await snapshot(async (tx) => {
        const order = await repo.getOrder(tx, req.params.id);
        if (!order?.memberId)
          p.fail(404, "NOT_FOUND", "Không tìm thấy đơn");
        p.owner(req.actor, order.memberId);
        return { items: await repo.listReceiptsByOrder(tx, order.id) };
      }),
    );
  });
  router.post(
    "/orders/:id/receipts/corrections",
    mutate("order.receipt-correct", s.receiptCorrection, (req, input, tx) =>
      commerce.correctReceipts(req.params.id, input, req.actor, tx),
    ),
  );
  router.post(
    "/orders/:id/receipts/adjustments",
    mutate("order.receipt-adjust", s.receiptAdjustment, (req, input, tx) =>
      commerce.adjustReceipts(req.params.id, input, req.actor, tx),
    ),
  );
  router.post(
    "/orders/:id/short-close",
    mutate("order.short-close", s.receiptShortClose, (req, input, tx) =>
      commerce.shortCloseOrder(req.params.id, input, req.actor, tx),
    ),
  );
  router.post(
    "/orders/:id/receipts",
    mutate("order.receive", s.receipt, (req, input, tx) =>
      commerce.receiveOrder(req.params.id, input, req.actor, tx),
    ),
  );
  router.get("/inventory", async (req, res) => {
    let actor = req.actor;
    if (req.query.memberId) {
      const memberId = p.parse(p.id, req.query.memberId);
      p.owner(req.actor, memberId);
      actor = { ...actor, id: memberId, role: "DISTRIBUTOR" };
    }
    res.json(await snapshot((tx) => analytics.stock(actor, tx)));
  });
  router.get("/analytics/fundraising", async (req, res) => {
    const input = parseFundraisingRange(req);
    res.json(
      await snapshot((tx) =>
        fundraising.statistics(input.from, input.to, tx, {
          fromDate: input.fromDate,
          toDate: input.toDate,
          includeContribution: req.actor.role === "ADMIN",
        }),
      ),
    );
  });
  router.get("/analytics/fundraising/member-orders", async (req, res) => {
    const input = parseFundraisingRange(req, {
      memberId: p.z.string().trim().min(1).max(100),
    });
    if (req.actor.role !== "ADMIN" && req.actor.id !== input.memberId)
      p.fail(403, "FORBIDDEN", "Không có quyền xem đơn của thành viên khác");
    res.json(
      await snapshot((tx) =>
        fundraising.memberOrders(input, tx, {
          includeContribution: req.actor.role === "ADMIN",
        }),
      ),
    );
  });
  router.get("/analytics/weekly", async (req, res) => {
    const input = p.parse(
      p.z
        .object({
          from: p.week,
          to: p.week,
          limit: p.z.coerce.number().int().min(1).max(200).default(50),
          offset: p.z.coerce.number().int().min(0).max(100000).default(0),
        })
        .strict(),
      req.query,
    );
    res.json(
      await snapshot((tx) =>
        analytics.weekly(req.actor, input.from, input.to, tx, {
          limit: input.limit,
          offset: input.offset,
        }),
      ),
    );
  });

  return router;
}
module.exports = { commerceRoutes };
