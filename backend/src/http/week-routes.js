const { snapshot } = require("../infrastructure/transaction");
const s = require("./schemas");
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
