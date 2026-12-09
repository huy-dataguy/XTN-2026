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
    sold: 0,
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
  group.sold = safeMoney(group.sold + row.sold);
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
    sold: group.sold,
    contribution: group.contribution,
    targetRevenue: group.targetRevenue,
    missingTargets: group.missingTargets,
    complete: group.complete,
    memberCount: group.members.size,
    participatingMembers: group.participating.size,
    achievement:
      group.complete && group.missingTargets === 0
        ? percent(group.revenue, group.targetRevenue)
        : null,
    rank: null,
  };
}

function buildReport(records, keys, periods = new Map()) {
  const rowsByWeek = new Map(keys.map((key) => [key, []]));
  for (const row of records)
    if (rowsByWeek.has(row.periodId)) rowsByWeek.get(row.periodId).push(row);

  const phaseGroups = new Map();
  const memberAgg = new Map();
  const phase = {
    revenue: 0,
    sold: 0,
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
      sold: 0,
      contribution: 0,
      targetRevenue: 0,
      missingTargets: 0,
      participatingMembers: 0,
      completeMembers: 0,
    };

    for (const row of rows) {
      total.revenue = safeMoney(total.revenue + row.revenue);
      total.sold = safeMoney(total.sold + row.sold);
      total.targetRevenue = safeMoney(total.targetRevenue + row.targetRevenue);
      total.contribution = addContribution(total.contribution, row.contribution);
      total.missingTargets += row.missingTarget ? 1 : 0;
      if (row.activity) total.participatingMembers++;
      if (row.complete) total.completeMembers++;

      phase.revenue = safeMoney(phase.revenue + row.revenue);
      phase.sold = safeMoney(phase.sold + row.sold);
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
          sold: 0,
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
      member.sold = safeMoney(member.sold + row.sold);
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
    weekOutputs.push({
      periodId: key,
      status,
      revision: periods.get(key)?.revision || 0,
      provisional:
        rows.length > 0 &&
        (status === "OPEN" || incompleteMembers > 0),
      totals: {
        revenue: total.revenue,
        sold: total.sold,
        contribution: total.contribution,
        targetRevenue: total.targetRevenue,
        achievement:
          total.missingTargets === 0 && incompleteMembers === 0
            ? percent(total.revenue, total.targetRevenue)
            : null,
        eligibleMembers: rows.length,
        participatingMembers: total.participatingMembers,
        completeMembers: total.completeMembers,
        incompleteMembers,
        missingTargets: total.missingTargets,
      },
      groups: groupRows,
    });
  }

  const members = [...memberAgg.values()].map((member) => ({
    memberId: member.memberId,
    memberName: member.memberName,
    group: member.group,
    groupChanged: member.groups.size > 1,
    groupSnapshotKnown: member.groupSnapshotKnown,
    revenue: member.revenue,
    sold: member.sold,
    contribution: member.contribution,
    targetRevenue: member.targetRevenue,
    achievement:
      member.complete && member.missingTargets === 0
        ? percent(member.revenue, member.targetRevenue)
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
      sold: phase.sold,
      contribution: phase.contribution,
      targetRevenue: phase.targetRevenue,
      achievement:
        phase.missingTargets === 0 && incompleteMembers === 0
          ? percent(phase.revenue, phase.targetRevenue)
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
         SELECT period_id FROM reports
          WHERE schema_version = 1 AND status <> 'SUPERSEDED'
       ) activity`,
    [],
  );
  return {
    firstPeriodId: rows[0]?.first_period_id || null,
    lastPeriodId: rows[0]?.last_period_id || null,
  };
}

async function statistics(from, to, tx) {
  const keys = weeks(from, to, MAX_PHASE_WEEKS);
  const first = bounds(keys[0]).start;
  const last = bounds(keys[keys.length - 1]).end;
  const allMembers = await repo.listMembers(tx, { createdBefore: last });
  const members = allMembers.filter(
    (member) => !member.deletedAt || +new Date(member.deletedAt) >= +first,
  );
  const memberIds = members.map((member) => member.id);
  const states = await repo.getMemberPeriods(tx, { memberIds, keys });
  const stateMap = new Map(
    states.map((state) => [`${state.memberId}:${state.periodId}`, state]),
  );
  const periods = await repo.getPeriods(tx, keys);
  const periodMap = new Map(periods.map((period) => [period.id, period]));
  const globalTargets = await kpi.targetsByWeek(tx, keys);
  const liveReports = memberIds.length
    ? await many(
        tx,
        `SELECT id FROM reports
          WHERE member_id = ANY($1) AND period_id = ANY($2)
            AND schema_version = 1 AND status = 'APPROVED'`,
        [memberIds, keys],
      )
    : [];
  const liveIds = liveReports.map((report) => report.id);
  const financialRows = liveIds.length
    ? await many(
        tx,
        `SELECT member_id, period_id,
           sum(revenue)::bigint AS revenue, sum(sold)::int AS sold,
           sum(damaged)::int AS damaged, sum(gift_good)::int AS gift_good,
           sum(gift_damaged)::int AS gift_damaged, sum(cogs)::bigint AS cogs,
           sum(damage_cost)::bigint AS damage_cost,
           sum(gift_cost)::bigint AS gift_cost,
           count(*) FILTER (
             WHERE cogs IS NULL OR damage_cost IS NULL OR gift_cost IS NULL
           )::int AS missing_cost_lines
         FROM movements
         WHERE member_id = ANY($1) AND period_id = ANY($2)
           AND kind = 'DECLARATION' AND source_id = ANY($3)
           AND effective_at >= $4 AND effective_at < $5
         GROUP BY member_id, period_id`,
        [memberIds, keys, liveIds, first, last],
      )
    : [];
  const financialMap = new Map(
    financialRows.map((row) => [`${row.member_id}:${row.period_id}`, row]),
  );
  const endByWeek = new Map(
    keys.map((key) => [key, +bounds(key).end]),
  );
  const records = [];
  for (const member of members) {
    for (const key of keys) {
      if (+new Date(member.createdAt) >= endByWeek.get(key)) continue;
      const slot = `${member.id}:${key}`;
      const state = stateMap.get(slot);
      const financial = financialMap.get(slot);
      const target = state?.targetRevenue ?? globalTargets.get(key) ?? null;
      const revenue = financial ? safeMoney(Number(financial.revenue)) : 0;
      const sold = financial ? financial.sold : 0;
      const damaged = financial ? financial.damaged : 0;
      const giftGood = financial ? financial.gift_good : 0;
      const giftDamaged = financial ? financial.gift_damaged : 0;
      const missingCostLines = financial ? financial.missing_cost_lines : 0;
      const contribution =
        financial && missingCostLines === 0
          ? safeMoney(
              Number(financial.revenue) -
                Number(financial.cogs) -
                Number(financial.damage_cost) -
                Number(financial.gift_cost),
            )
          : financial
            ? null
            : 0;
      records.push({
        memberId: member.id,
        memberName: member.name,
        group: state?.group || member.group || FALLBACK_GROUP,
        groupSnapshotKnown: !!state,
        periodId: key,
        revenue,
        sold,
        targetRevenue: target == null ? 0 : safeMoney(target),
        missingTarget: !(target > 0),
        contribution,
        complete: !!state?.complete,
        activity:
          revenue > 0 || sold + damaged + giftGood + giftDamaged > 0,
      });
    }
  }
  return {
    from,
    to,
    asOfRecordedAt: new Date().toISOString(),
    calculationVersion: "fundraising-v1",
    tiePolicy: "REVENUE_DESC_COMPETITION_RANK",
    coverage: await coverage(tx),
    ...buildReport(records, keys, periodMap),
  };
}

module.exports = { statistics, buildReport, rankItems };
