const repo = require("../infrastructure/repository");
const { many } = require("../infrastructure/db");
const { weeks, bounds, safeMoney } = require("../domain/policy");
const kpi = require("./kpi");

const FALLBACK_GROUP = "Chưa phân nhóm";
const MAX_PHASE_WEEKS = 52;

function percent(actual, target) {
  return target > 0 ? (actual / target) * 100 : null;
}

function rankItems(items, nameKey) {
  items.sort(
    (a, b) =>
      b.revenue - a.revenue ||
      String(a[nameKey]).localeCompare(String(b[nameKey]), "vi"),
  );
  let previous = null;
  let rank = 0;
  items.forEach((item, index) => {
    if (item.revenue <= 0) {
      item.rank = null;
      return;
    }
    if (previous === null || item.revenue !== previous) rank = index + 1;
    item.rank = rank;
    previous = item.revenue;
  });
  return items;
}

function addContribution(current, value) {
  if (current == null || value == null) return null;
  return safeMoney(current + value);
}

function newGroup(name) {
  return {
    group: name,
    revenue: 0,
    kpiAmount: 0,
    sold: 0,
    orderCount: 0,
    contribution: 0,
    targetRevenue: 0,
    missingTargets: 0,
    complete: true,
    members: new Set(),
    participating: new Set(),
  };
}

function addGroup(group, row) {
  group.revenue = safeMoney(group.revenue + row.revenue);
  group.kpiAmount = safeMoney(group.kpiAmount + row.kpiAmount);
  group.sold = safeMoney(group.sold + row.sold);
  group.orderCount += row.orderCount || 0;
  group.targetRevenue = safeMoney(group.targetRevenue + row.targetRevenue);
  group.contribution = addContribution(group.contribution, row.contribution);
  group.missingTargets += row.missingTarget ? 1 : 0;
  group.complete = group.complete && row.complete;
  group.members.add(row.memberId);
  if (row.activity) group.participating.add(row.memberId);
}

function groupOutput(group) {
  return {
    group: group.group,
    revenue: group.revenue,
    kpiAmount: group.kpiAmount,
    sold: group.sold,
    orderCount: group.orderCount,
    contribution: group.contribution,
    targetRevenue: group.targetRevenue,
    missingTargets: group.missingTargets,
    complete: group.complete,
    memberCount: group.members.size,
    participatingMembers: group.participating.size,
    achievement:
      group.complete && group.missingTargets === 0
        ? percent(group.kpiAmount, group.targetRevenue)
        : null,
    rank: null,
  };
}

function buildReport(records, keys, periods = new Map(), weekMeta = new Map()) {
  const rowsByWeek = new Map(keys.map((key) => [key, []]));
  for (const row of records)
    if (rowsByWeek.has(row.periodId)) rowsByWeek.get(row.periodId).push(row);

  const phaseGroups = new Map();
  const memberAgg = new Map();
  const phase = {
    revenue: 0,
    kpiAmount: 0,
    sold: 0,
    orderCount: 0,
    contribution: 0,
    targetRevenue: 0,
    missingTargets: 0,
  };
  const weekOutputs = [];

  for (const key of keys) {
    const rows = rowsByWeek.get(key);
    const groups = new Map();
    const total = {
      revenue: 0,
      kpiAmount: 0,
      sold: 0,
      orderCount: 0,
      contribution: 0,
      targetRevenue: 0,
      missingTargets: 0,
      participatingMembers: 0,
      completeMembers: 0,
    };

    for (const row of rows) {
      total.revenue = safeMoney(total.revenue + row.revenue);
      total.kpiAmount = safeMoney(total.kpiAmount + row.kpiAmount);
      total.sold = safeMoney(total.sold + row.sold);
      total.orderCount += row.orderCount || 0;
      total.targetRevenue = safeMoney(total.targetRevenue + row.targetRevenue);
      total.contribution = addContribution(total.contribution, row.contribution);
      total.missingTargets += row.missingTarget ? 1 : 0;
      if (row.activity) total.participatingMembers++;
      if (row.complete) total.completeMembers++;

      phase.revenue = safeMoney(phase.revenue + row.revenue);
      phase.kpiAmount = safeMoney(phase.kpiAmount + row.kpiAmount);
      phase.sold = safeMoney(phase.sold + row.sold);
      phase.orderCount += row.orderCount || 0;
      phase.targetRevenue = safeMoney(phase.targetRevenue + row.targetRevenue);
      phase.contribution = addContribution(
        phase.contribution,
        row.contribution,
      );
      phase.missingTargets += row.missingTarget ? 1 : 0;

      let group = groups.get(row.group);
      if (!group) {
        group = newGroup(row.group);
        groups.set(row.group, group);
      }
      addGroup(group, row);

      let phaseGroup = phaseGroups.get(row.group);
      if (!phaseGroup) {
        phaseGroup = newGroup(row.group);
        phaseGroups.set(row.group, phaseGroup);
      }
      addGroup(phaseGroup, row);

      let member = memberAgg.get(row.memberId);
      if (!member) {
        member = {
          memberId: row.memberId,
          memberName: row.memberName,
          group: row.group,
          groupSnapshotKnown: row.groupSnapshotKnown,
          groups: new Set(),
          revenue: 0,
          kpiAmount: 0,
          sold: 0,
          orderCount: 0,
          contribution: 0,
          targetRevenue: 0,
          missingTargets: 0,
          complete: true,
          eligibleWeeks: 0,
          activeWeeks: 0,
          lastActivePeriodId: null,
        };
        memberAgg.set(row.memberId, member);
      }
      member.group = row.group;
      member.groupSnapshotKnown = row.groupSnapshotKnown;
      member.groups.add(row.group);
      member.revenue = safeMoney(member.revenue + row.revenue);
      member.kpiAmount = safeMoney(member.kpiAmount + row.kpiAmount);
      member.sold = safeMoney(member.sold + row.sold);
      member.orderCount += row.orderCount || 0;
      member.targetRevenue = safeMoney(member.targetRevenue + row.targetRevenue);
      member.contribution = addContribution(
        member.contribution,
        row.contribution,
      );
      member.missingTargets += row.missingTarget ? 1 : 0;
      member.complete = member.complete && row.complete;
      member.eligibleWeeks++;
      if (row.activity) {
        member.activeWeeks++;
        member.lastActivePeriodId = key;
      }
    }

    const groupRows = [...groups.values()].map(groupOutput);
    rankItems(groupRows, "group");
    const incompleteMembers = rows.length - total.completeMembers;
    const status = periods.get(key)?.status || "OPEN";
    const meta = weekMeta.get(key);
    weekOutputs.push({
      periodId: key,
      weekNumber: meta?.weekNumber ?? null,
      weekStartDate: meta?.startDate ?? null,
      weekEndDate: meta?.endDate ?? null,
      status,
      revision: periods.get(key)?.revision || 0,
      provisional:
        rows.length > 0 &&
        (status === "OPEN" || incompleteMembers > 0),
      totals: {
        revenue: total.revenue,
        kpiAmount: total.kpiAmount,
        sold: total.sold,
        orderCount: total.orderCount,
        contribution: total.contribution,
        targetRevenue: total.targetRevenue,
        achievement:
          total.missingTargets === 0 && incompleteMembers === 0
            ? percent(total.kpiAmount, total.targetRevenue)
            : null,
        eligibleMembers: rows.length,
        participatingMembers: total.participatingMembers,
        completeMembers: total.completeMembers,
        incompleteMembers,
        missingTargets: total.missingTargets,
      },
      groups: groupRows,
      members: rows
        .map((row) => ({
          memberId: row.memberId,
          memberName: row.memberName,
          group: row.group,
          revenue: row.revenue,
          kpiAmount: row.kpiAmount,
          sold: row.sold,
          orderCount: row.orderCount || 0,
          contribution: row.contribution,
          complete: row.complete,
          activity: row.activity,
        }))
        .sort(
          (a, b) =>
            b.revenue - a.revenue ||
            a.memberName.localeCompare(b.memberName, "vi"),
        ),
    });
  }

  const members = [...memberAgg.values()].map((member) => ({
    memberId: member.memberId,
    memberName: member.memberName,
    group: member.group,
    groupChanged: member.groups.size > 1,
    groupSnapshotKnown: member.groupSnapshotKnown,
    revenue: member.revenue,
    kpiAmount: member.kpiAmount,
    sold: member.sold,
    orderCount: member.orderCount,
    contribution: member.contribution,
    targetRevenue: member.targetRevenue,
    achievement:
      member.complete && member.missingTargets === 0
        ? percent(member.kpiAmount, member.targetRevenue)
        : null,
    complete: member.complete,
    missingTargets: member.missingTargets,
    eligibleWeeks: member.eligibleWeeks,
    activeWeeks: member.activeWeeks,
    lastActivePeriodId: member.lastActivePeriodId,
    rank: null,
  }));
  rankItems(members, "memberName");

  const groups = [...phaseGroups.values()].map(groupOutput);
  rankItems(groups, "group");

  const completeMembers = members.filter((member) => member.complete).length;
  const incompleteMembers = members.length - completeMembers;
  return {
    weeks: weekOutputs,
    groups,
    members,
    totals: {
      revenue: phase.revenue,
      kpiAmount: phase.kpiAmount,
      sold: phase.sold,
      orderCount: phase.orderCount,
      contribution: phase.contribution,
      targetRevenue: phase.targetRevenue,
      achievement:
        phase.missingTargets === 0 && incompleteMembers === 0
          ? percent(phase.kpiAmount, phase.targetRevenue)
          : null,
      eligibleMembers: members.length,
      participatingMembers: members.filter(
        (member) => member.activeWeeks > 0,
      ).length,
      completeMembers,
      incompleteMembers,
      missingTargets: phase.missingTargets,
    },
    provisional: weekOutputs.some((week) => week.provisional),
  };
}

async function coverage(tx) {
  const rows = await many(
    tx,
    `SELECT min(period_id)::text AS first_period_id,
            max(period_id)::text AS last_period_id
       FROM (
         SELECT period_id FROM movements
          WHERE member_id IS NOT NULL AND period_id IS NOT NULL
         UNION ALL
         SELECT to_char(
                  date_trunc(
                    'week',
                    COALESCE(approved_at, created_at)
                      AT TIME ZONE 'Asia/Ho_Chi_Minh'
                  ),
                  'YYYY-MM-DD'
                ) AS period_id
           FROM orders
          WHERE schema_version = 1
            AND deleted_at IS NULL
            AND status NOT IN ('REJECTED', 'CANCELLED')
       ) activity`,
    [],
  );
  return {
    firstPeriodId: rows[0]?.first_period_id || null,
    lastPeriodId: rows[0]?.last_period_id || null,
  };
}

function stripContribution(report) {
  const strip = (value) => {
    if (!value || typeof value !== "object") return value;
    const { contribution, ...rest } = value;
    return rest;
  };
  return {
    ...report,
    totals: strip(report.totals),
    groups: report.groups.map(strip),
    members: report.members.map(strip),
    weeks: report.weeks.map((week) => ({
      ...week,
      totals: strip(week.totals),
      groups: week.groups.map(strip),
      members: (week.members || []).map(strip),
    })),
  };
}

function dateKey(value) {
  return new Date(+value + 7 * 3600000).toISOString().slice(0, 10);
}

async function statistics(from, to, tx, options = {}) {
  const keys = weeks(from, to, MAX_PHASE_WEEKS);
  const weekStart = bounds(keys[0]).start;
  const weekEnd = bounds(keys[keys.length - 1]).end;
  const rangeStart = options.fromDate
    ? new Date(`${options.fromDate}T00:00:00+07:00`)
    : weekStart;
  const rangeEnd = options.toDate
    ? new Date(
        +new Date(`${options.toDate}T00:00:00+07:00`) + 86400000,
      )
    : weekEnd;
  const fullWeekStart = dateKey(weekStart);
  const fullWeekEnd = dateKey(new Date(+weekEnd - 1));
  // A full-week selection is already enforced by the week keys; only apply the
  // created-date narrowing when the user picks a partial range inside weeks.
  const hasDateRange =
    !!(options.fromDate && options.toDate) &&
    (options.fromDate > fullWeekStart || options.toDate < fullWeekEnd);
  const allMembers = await repo.listMembers(tx, { createdBefore: rangeEnd });
  const members = allMembers.filter(
    (member) => !member.deletedAt || +new Date(member.deletedAt) >= +rangeStart,
  );
  const memberIds = members.map((member) => member.id);
  const states = await repo.getMemberPeriods(tx, { memberIds, keys });
  const orderWeekRows = await repo.listOrderWeeks(tx);
  const weekMeta = new Map(
    orderWeekRows.map((week) => [week.startDate, week]),
  );
  const stateMap = new Map(
    states.map((state) => [`${state.memberId}:${state.periodId}`, state]),
  );
  const periods = await repo.getPeriods(tx, keys);
  const periodMap = new Map(periods.map((period) => [period.id, period]));
  const globalTargets = await kpi.targetsByWeek(tx, keys);
  const revenueRows = memberIds.length
    ? await repo.weeklyOrderRevenue(
        tx,
        keys,
        memberIds,
        hasDateRange ? { start: rangeStart, end: rangeEnd } : null,
      )
    : [];
  const revenueMap = new Map(
    revenueRows.map((row) => [`${row.memberId}:${row.periodId}`, row]),
  );
  const kpiAmountBySlot = new Map();
  for (const order of await repo.kpiOrdersByWeek(
    tx,
    keys,
    hasDateRange ? { start: rangeStart, end: rangeEnd } : {},
  )) {
    if (order.status === "PENDING") continue;
    const slot = `${order.memberId}:${order.periodId}`;
    kpiAmountBySlot.set(
      slot,
      safeMoney((kpiAmountBySlot.get(slot) || 0) + order.amount),
    );
  }
  const endByWeek = new Map(
    keys.map((key) => [key, Math.min(+bounds(key).end, +rangeEnd)]),
  );
  const records = [];
  for (const member of members) {
    for (const key of keys) {
      if (+new Date(member.createdAt) >= endByWeek.get(key)) continue;
      const slot = `${member.id}:${key}`;
      const state = stateMap.get(slot);
      const orderRevenue = revenueMap.get(slot);
      const target = state?.targetRevenue ?? globalTargets.get(key) ?? null;
      const revenue = orderRevenue?.revenue || 0;
      const kpiAmount = kpiAmountBySlot.get(slot) || 0;
      const sold = orderRevenue?.quantity || 0;
      const orderCount = orderRevenue?.orderCount || 0;
      const contribution = !orderRevenue
        ? 0
        : orderRevenue.cogs == null
          ? null
          : safeMoney(orderRevenue.revenue - orderRevenue.cogs);
      records.push({
        memberId: member.id,
        memberName: member.name,
        group: state?.group || member.group || FALLBACK_GROUP,
        groupSnapshotKnown: !!state,
        periodId: key,
        revenue,
        kpiAmount,
        sold,
        orderCount,
        targetRevenue: target == null ? 0 : safeMoney(target),
        missingTarget: !(target > 0),
        contribution,
        complete: true,
        activity: revenue > 0 || kpiAmount > 0,
      });
    }
  }
  const report = buildReport(records, keys, periodMap, weekMeta);
  const visibleReport =
    options.includeContribution === false ? stripContribution(report) : report;
  return {
    from,
    to,
    fromDate: dateKey(rangeStart),
    toDate: dateKey(new Date(+rangeEnd - 1)),
    asOfRecordedAt: new Date().toISOString(),
    calculationVersion: "fundraising-v1",
    tiePolicy: "REVENUE_DESC_COMPETITION_RANK",
    coverage: await coverage(tx),
    orderWeeks: orderWeekRows.map(({ id, weekNumber, startDate, endDate }) => ({
      id,
      weekNumber,
      startDate,
      endDate,
    })),
    ...visibleReport,
  };
}

async function memberOrders(input, tx, options = {}) {
  const keys = weeks(input.from, input.to, MAX_PHASE_WEEKS);
  const weekStart = bounds(keys[0]).start;
  const weekEnd = bounds(keys[keys.length - 1]).end;
  const rangeStart = input.fromDate
    ? new Date(`${input.fromDate}T00:00:00+07:00`)
    : weekStart;
  const rangeEnd = input.toDate
    ? new Date(+new Date(`${input.toDate}T00:00:00+07:00`) + 86400000)
    : weekEnd;
  const fullWeekStart = dateKey(weekStart);
  const fullWeekEnd = dateKey(new Date(+weekEnd - 1));
  const hasDateRange =
    !!(input.fromDate && input.toDate) &&
    (input.fromDate > fullWeekStart || input.toDate < fullWeekEnd);
  const rows = await repo.memberOrderRevenueDetails(
    tx,
    keys,
    input.memberId,
    hasDateRange ? { start: rangeStart, end: rangeEnd } : null,
  );
  const orderMap = new Map();
  for (const row of rows) {
    let order = orderMap.get(row.orderId);
    if (!order) {
      order = {
        orderId: row.orderId,
        periodId: row.periodId,
        status: row.status,
        orderWeekNumber: row.orderWeekNumber ?? null,
        createdAt: row.createdAt,
        approvedAt: row.approvedAt,
        revenue: 0,
        sold: 0,
        cogs: 0,
        items: [],
      };
      orderMap.set(row.orderId, order);
    }
    order.revenue = safeMoney(order.revenue + row.amount);
    order.sold += row.quantity;
    order.cogs =
      order.cogs == null || row.cogs == null
        ? null
        : safeMoney(order.cogs + row.cogs);
    order.items.push({
      productId: row.productId,
      productName: row.productName,
      orderedQuantity: row.orderedQuantity,
      receivedQuantity: row.quantity,
      price: row.price,
      amount: row.amount,
    });
  }
  const includeContribution = options.includeContribution !== false;
  let totalRevenue = 0;
  let totalSold = 0;
  const orders = [...orderMap.values()]
    .map((order) => {
      totalRevenue = safeMoney(totalRevenue + order.revenue);
      totalSold += order.sold;
      const result = {
        orderId: order.orderId,
        periodId: order.periodId,
        status: order.status,
        orderWeekNumber: order.orderWeekNumber,
        createdAt: order.createdAt,
        approvedAt: order.approvedAt,
        revenue: order.revenue,
        sold: order.sold,
        items: order.items,
      };
      if (includeContribution)
        result.contribution =
          order.cogs == null ? null : safeMoney(order.revenue - order.cogs);
      return result;
    })
    .sort(
      (a, b) =>
        a.periodId.localeCompare(b.periodId) ||
        +new Date(a.createdAt) - +new Date(b.createdAt) ||
        a.orderId.localeCompare(b.orderId),
    );
  const totals = {
    revenue: totalRevenue,
    sold: totalSold,
    orderCount: orders.length,
  };
  if (includeContribution) {
    totals.contribution = orders.reduce(
      (sum, order) => addContribution(sum, order.contribution),
      0,
    );
  }
  return {
    memberId: input.memberId,
    from: input.from,
    to: input.to,
    fromDate: dateKey(rangeStart),
    toDate: dateKey(new Date(+rangeEnd - 1)),
    totals,
    orders,
  };
}

module.exports = { statistics, buildReport, rankItems, memberOrders };
