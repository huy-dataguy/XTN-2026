const { snapshot } = require("../infrastructure/transaction");
const s = require("./schemas");
const { routerKit } = require("./router-kit");
const gifts = require("../application/gifts");
const p = require("../domain/policy");

function giftRoutes(config = {}) {
  const { router, admin, mutate } = routerKit();
  const enabled = config.features?.gifts === true;
  const ensureEnabled = (req, res, next) => {
    try {
      if (!enabled)
        p.fail(
          403,
          "FEATURE_DISABLED",
          "Tính năng quà tặng kèm đang tắt trong cấu hình",
        );
      next();
    } catch (error) {
      next(error);
    }
  };

  router.get("/gift-items", ensureEnabled, async (req, res) => {
    const isAdmin = req.actor.role === "ADMIN";
    res.json(
      await snapshot(async (tx) => ({
        items: await gifts.list(tx, {
          includeInactive: isAdmin && req.query.includeInactive === "true",
          includeDeleted: isAdmin && req.query.includeDeleted === "true",
        }),
      })),
    );
  });

  router.post(
    "/gift-items",
    ensureEnabled,
    mutate("gift-item.create", s.giftItem, (req, input, tx) =>
      gifts.create(input, req.actor, tx),
    ),
  );

  router.put(
    "/gift-items/:id",
    ensureEnabled,
    admin,
    mutate("gift-item.update", s.giftItemUpdate, (req, input, tx) =>
      gifts.update(req.params.id, input, req.actor, tx),
    ),
  );

  router.delete(
    "/gift-items/:id",
    ensureEnabled,
    admin,
    mutate("gift-item.delete", s.giftItemDelete, (req, input, tx) =>
      gifts.remove(req.params.id, input, req.actor, tx),
    ),
  );

  router.post(
    "/gift-items/:id/restore",
    ensureEnabled,
    admin,
    mutate("gift-item.restore", s.giftItemRestore, (req, input, tx) =>
      gifts.restore(req.params.id, input, req.actor, tx),
    ),
  );

  return router;
}

module.exports = { giftRoutes };
