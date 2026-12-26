const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildReport, rankItems } = require("../src/application/fundraising");

const W1 = "2026-11-30";
const W2 = "2026-12-07";

function record(overrides = {}) {
  return {
    memberId: "alice",
    memberName: "Alice",
    group: "Ban A",
    groupSnapshotKnown: true,
    periodId: W1,
    revenue: 0,
    kpiAmount: overrides.revenue ?? 0,
    sold: 0,
    contribution: 0,
    targetRevenue: 0,
    missingTarget: true,
    complete: true,
    activity: false,
    ...overrides,
  };
}

test("fundraising report ranks teams and members by approved revenue", () => {
  const report = buildReport(
    [
      record({
        revenue: 100000,
        sold: 5,
        contribution: 40000,
        targetRevenue: 100000,
        missingTarget: false,
        activity: true,
      }),
      record({
        memberId: "bob",
        memberName: "Bob",
        revenue: 50000,
        sold: 2,
        contribution: 20000,
        targetRevenue: 100000,
        missingTarget: false,
        activity: true,
      }),
      record({
        periodId: W2,
        group: "Ban B",
        revenue: 30000,
        sold: 1,
        contribution: 12000,
        targetRevenue: 50000,
        missingTarget: false,
        activity: true,
        complete: false,
      }),
      record({
        memberId: "bob",
        memberName: "Bob",
        periodId: W2,
        revenue: 0,
        targetRevenue: 100000,
        missingTarget: false,
      }),
      record({
        memberId: "carol",
        memberName: "Carol",
        periodId: W2,
        group: "Ban B",
        revenue: 30000,
        sold: 2,
        contribution: null,
        targetRevenue: 0,
        activity: true,
      }),
    ],
    [W1, W2],
    new Map([
      [W1, { status: "CLOSED", revision: 2 }],
      [W2, { status: "OPEN", revision: 3 }],
    ]),
  );

  const [week1, week2] = report.weeks;
  assert.equal(week1.provisional, false);
  assert.equal(week1.totals.revenue, 150000);
  assert.equal(week1.totals.achievement, 75);
  assert.equal(week2.provisional, true);
  assert.equal(week2.totals.revenue, 60000);
  assert.equal(week2.totals.contribution, null);
  assert.equal(week2.totals.incompleteMembers, 1);
  assert.equal(week2.totals.missingTargets, 1);
  assert.equal(week2.totals.achievement, null);
  assert.equal(week2.groups.find((group) => group.group === "Ban B").rank, 1);
  assert.equal(week2.groups.find((group) => group.group === "Ban A").rank, null);

  assert.equal(report.totals.revenue, 210000);
  assert.equal(report.totals.contribution, null);
  assert.equal(report.totals.achievement, null);
  assert.equal(report.totals.eligibleMembers, 3);
  assert.equal(report.totals.participatingMembers, 3);
  assert.equal(report.totals.incompleteMembers, 1);

  const teamA = report.groups.find((group) => group.group === "Ban A");
  assert.equal(teamA.revenue, 150000);
  assert.equal(teamA.achievement, 50);
  assert.equal(teamA.rank, 1);
  const teamB = report.groups.find((group) => group.group === "Ban B");
  assert.equal(teamB.revenue, 60000);
  assert.equal(teamB.contribution, null);
  assert.equal(teamB.rank, 2);

  const alice = report.members.find((member) => member.memberId === "alice");
  assert.equal(alice.revenue, 130000);
  assert.equal(alice.rank, 1);
  assert.equal(alice.group, "Ban B");
  assert.equal(alice.groupChanged, true);
  assert.equal(alice.activeWeeks, 2);
  assert.equal(alice.eligibleWeeks, 2);
  assert.equal(alice.achievement, null);
  assert.equal(
    report.members.find((member) => member.memberId === "bob").rank,
    2,
  );
  assert.equal(
    report.members.find((member) => member.memberId === "carol").rank,
    3,
  );
  assert.equal(report.members.find((member) => member.memberId === "carol").achievement, null);
});

test("weekly revenue breakdown lists groups and members with order counts", () => {
  const report = buildReport(
    [
      record({
        revenue: 100000,
        sold: 5,
        orderCount: 2,
        targetRevenue: 100000,
        missingTarget: false,
        activity: true,
      }),
      record({
        memberId: "bob",
        memberName: "Bob",
        revenue: 50000,
        sold: 2,
        orderCount: 1,
        targetRevenue: 100000,
        missingTarget: false,
        activity: true,
      }),
      record({
        memberId: "carol",
        memberName: "Carol",
        revenue: 0,
        kpiAmount: 0,
        targetRevenue: 100000,
        missingTarget: false,
      }),
    ],
    [W1],
  );
  const week = report.weeks[0];
  assert.equal(week.totals.orderCount, 3);
  assert.equal(week.groups.find((g) => g.group === "Ban A").orderCount, 3);
  assert.deepEqual(
    week.members.map((member) => [
      member.memberName,
      member.revenue,
      member.orderCount,
    ]),
    [
      ["Alice", 100000, 2],
      ["Bob", 50000, 1],
      ["Carol", 0, 0],
    ],
  );
  assert.equal(report.totals.orderCount, 3);
  assert.equal(report.members.find((m) => m.memberId === "alice").orderCount, 2);
});

test("empty leaderboard has no provisional rows", () => {
  const report = buildReport([], [W1], new Map());
  assert.equal(report.weeks[0].provisional, false);
  assert.equal(report.provisional, false);
  assert.deepEqual(report.members, []);
  assert.deepEqual(report.groups, []);
  assert.equal(report.totals.eligibleMembers, 0);
  assert.equal(report.totals.achievement, null);
});

test("competition ranking shares ties and leaves zero revenue unranked", () => {
  const items = [
    { name: "An", revenue: 100 },
    { name: "Bình", revenue: 100 },
    { name: "Chi", revenue: 50 },
    { name: "Dũng", revenue: 0 },
  ];
  rankItems(items, "name");
  assert.deepEqual(
    items.map((item) => [item.name, item.rank]),
    [
      ["An", 1],
      ["Bình", 1],
      ["Chi", 3],
      ["Dũng", null],
    ],
  );
});
