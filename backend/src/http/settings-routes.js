const { snapshot } = require("../infrastructure/transaction");
const s = require("./schemas");
const { routerKit } = require("./router-kit");
const settings = require("../application/settings");

function settingsRoutes() {
  const { router, admin, mutate } = routerKit();

  router.get("/settings/features", admin, async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await snapshot((tx) => settings.getFeatures(tx)));
  });

  router.put(
    "/settings/noel",
    admin,
    mutate("settings.noel.update", s.featureNoel, (req, input, tx) =>
      settings.updateNoel(req.actor, input, tx),
    ),
  );

  return router;
}

module.exports = { settingsRoutes };
