const { Router } = require("express");
const p = require("../domain/policy");
const { weeks } = require("../domain/policy");
const { snapshot } = require("../infrastructure/transaction");
const fundraising = require("../application/fundraising");

const MAX_PUBLIC_WEEKS = 52;

function publicRoutes() {
  const router = Router();

  router.get("/fundraising", async (req, res) => {
    const input = p.parse(
      p.z.object({ from: p.week, to: p.week }).strict(),
      req.query,
    );
    if (input.from > input.to)
      p.fail(400, "INVALID_RANGE", "Khoảng tuần không hợp lệ");
    weeks(input.from, input.to, MAX_PUBLIC_WEEKS);
    const data = await snapshot((tx) =>
      fundraising.statistics(input.from, input.to, tx),
    );
    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.json(data);
  });

  return router;
}

module.exports = { publicRoutes };
