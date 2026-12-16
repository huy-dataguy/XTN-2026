const { Router } = require("express");
const { commerceRoutes } = require("./commerce-routes");
const { periodRoutes } = require("./period-routes");
const { staffRoutes } = require("./staff-routes");
const { kpiRoutes } = require("./kpi-routes");
const { weekRoutes } = require("./week-routes");
function routes() {
  const router = Router();
  router.use(
    commerceRoutes(),
    periodRoutes(),
    staffRoutes(),
    kpiRoutes(),
    weekRoutes(),
  );
  return router;
}
module.exports = { routes };
