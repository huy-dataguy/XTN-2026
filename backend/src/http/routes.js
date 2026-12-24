const { Router } = require("express");
const { commerceRoutes } = require("./commerce-routes");
const { periodRoutes } = require("./period-routes");
const { staffRoutes } = require("./staff-routes");
const { kpiRoutes } = require("./kpi-routes");
const { weekRoutes } = require("./week-routes");
const { giftRoutes } = require("./gift-routes");
const { settingsRoutes } = require("./settings-routes");
function routes(config = {}) {
  const router = Router();
  router.use(
    commerceRoutes(config),
    periodRoutes(),
    staffRoutes(),
    kpiRoutes(),
    weekRoutes(),
    giftRoutes(config),
    settingsRoutes(),
  );
  return router;
}
module.exports = { routes };
