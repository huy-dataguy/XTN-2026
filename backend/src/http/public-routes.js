const { Router } = require("express");
const p = require("../domain/policy");
const { weeks } = require("../domain/policy");
const { snapshot } = require("../infrastructure/transaction");
const repo = require("../infrastructure/repository");
const fundraising = require("../application/fundraising");
const settings = require("../application/settings");

const MAX_PUBLIC_WEEKS = 52;

function publicRoutes(config = {}) {
  const router = Router();

  router.get("/config", async (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json(await snapshot((tx) => settings.publicConfig(config, tx)));
  });

  router.get("/order-weeks", async (req, res) => {
    const items = await snapshot((tx) => repo.listOrderWeeks(tx));
    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.json({
      items: items.map(({ id, weekNumber, startDate, endDate }) => ({
        id,
        weekNumber,
        startDate,
        endDate,
      })),
    });
  });

  router.get("/fundraising", async (req, res) => {
    const day = p.z.iso.date();
    const input = p.parse(
      p.z
        .object({
          from: p.week,
          to: p.week,
          fromDate: day.optional(),
          toDate: day.optional(),
        })
        .strict(),
      req.query,
    );
    if (input.from > input.to)
      p.fail(400, "INVALID_RANGE", "Khoảng tuần không hợp lệ");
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
    weeks(input.from, input.to, MAX_PUBLIC_WEEKS);
    const data = await snapshot((tx) =>
      fundraising.statistics(input.from, input.to, tx, {
        fromDate: input.fromDate,
        toDate: input.toDate,
        includeContribution: false,
      }),
    );
    res.set("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.json(data);
  });

  return router;
}

module.exports = { publicRoutes };
