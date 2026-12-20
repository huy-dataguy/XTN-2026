const repo = require("../infrastructure/repository");
const { weeks, bounds, safeMoney } = require("../domain/policy");
const kpi = require("./kpi");

const emptyWeek = (periodId) => ({
  periodId,
  weekNumber: null,
  weekStartDate: null,
  weekEndDate: null,
  orders: 0,
  members: 0,
  quantity: 0,
  amount: 0,
  eligibleMembers: 0,
  orderedMembers: 0,
  notOrderedMembers: [],
  unreceivedMembers: 0,
  unreceivedQuantity: 0,
  unreceivedOrders: [],
  receivedMembers: 0,
  receivedQuantity: 0,
  receivedOrders: [],
  products: [],
  kpiChecks: [],
  checkedKpiMembers: 0,
  belowKpiMembers: 0,
  giftOrders: 0,
  giftMembers: 0,
  giftQuantity: 0,
  gifts: [],
});

async function approvedWeekly(
  from,
  to,
  tx,
  createdRange = null,
  { includeGifts = false } = {},
) {
  const keys = weeks(from, to);
  const rows = await repo.approvedOrderStats(tx, keys, createdRange);
  const orderTotals = await repo.orderTotalsByWeek(tx, keys, createdRange);
  const kpiOrderRows = await repo.kpiOrdersByWeek(tx, keys, createdRange);
  const orderedRows = await repo.orderMemberIdsByWeek(tx, keys, createdRange);
  const unreceivedRows = await repo.unreceivedOrdersByWeek(
    tx,
    keys,
    createdRange,
  );
  const receivedRows = await repo.receivedOrdersByWeek(tx, keys, createdRange);
  const giftRows = includeGifts
    ? await repo.giftSummaryByWeek(tx, keys, createdRange)
    : [];
  const activeMembers = await repo.listMembers(tx, {
    createdBefore: bounds(keys[keys.length - 1]).end,
    activeOnly: true,
  });
  const orderedMemberIds = [...new Set(orderTotals.map((row) => row.memberId))];
  const states = orderedMemberIds.length
    ? await repo.getMemberPeriods(tx, { memberIds: orderedMemberIds, keys })
    : [];
  const stateBySlot = new Map(
    states.map((state) => [`${state.memberId}:${state.periodId}`, state]),
  );
  const globalTargets = await kpi.targetsByWeek(tx, keys);
  const orderWeeks = await repo.listOrderWeeks(tx);
  const weekConfigByStart = new Map(
    orderWeeks.map((week) => [week.startDate, week]),
  );
  const weeksById = new Map(
    keys.map((key) => {
      const config = weekConfigByStart.get(key);
      return [
        key,
        {
          ...emptyWeek(key),
          weekNumber: config?.weekNumber ?? null,
          weekStartDate: config?.startDate ?? null,
          weekEndDate: config?.endDate ?? null,
        },
      ];
    }),
  );
  const orderSets = new Map(keys.map((key) => [key, new Set()]));
  const memberSets = new Map(keys.map((key) => [key, new Set()]));
  const orderedSets = new Map(keys.map((key) => [key, new Set()]));
  const productsByWeek = new Map(
    keys.map((key) => [key, new Map()]),
  );
  const unreceivedByWeek = new Map(keys.map((key) => [key, []]));
  const receivedByWeek = new Map(keys.map((key) => [key, []]));
  const giftLinesByWeek = new Map(keys.map((key) => [key, []]));
  const kpiOrdersBySlot = new Map(keys.map((key) => [key, new Map()]));

  for (const row of kpiOrderRows) {
    const byMember = kpiOrdersBySlot.get(row.periodId);
    if (!byMember) continue;
    const list = byMember.get(row.memberId) || [];
    list.push(row);
    byMember.set(row.memberId, list);
  }

  for (const row of orderedRows)
    orderedSets.get(row.periodId)?.add(row.memberId);

  for (const row of unreceivedRows)
    unreceivedByWeek.get(row.periodId)?.push(row);

  for (const row of receivedRows)
    receivedByWeek.get(row.periodId)?.push(row);

  for (const row of giftRows)
    giftLinesByWeek.get(row.periodId)?.push(row);

  for (const row of rows) {
    const week = weeksById.get(row.periodId);
    const productMap = productsByWeek.get(row.periodId);
    if (!week || !productMap) continue;
    const quantity = Number(row.quantity);
    const amount = safeMoney(row.amount);
    let product = productMap.get(row.productId);
    if (!product) {
      product = {
        productId: row.productId,
        productName: row.productName,
        quantity: 0,
        amount: 0,
        orders: 0,
        members: [],
      };
      productMap.set(row.productId, product);
    }
    product.quantity = safeMoney(product.quantity + quantity);
    product.amount = safeMoney(product.amount + amount);
    product.orders += row.orderCount;
    product.members.push({
      memberId: row.memberId,
      memberName: row.memberName,
      quantity,
      amount,
      orders: row.orderCount,
    });
    week.quantity = safeMoney(week.quantity + quantity);
    week.amount = safeMoney(week.amount + amount);
    for (const orderId of row.orderIds) orderSets.get(row.periodId).add(orderId);
    memberSets.get(row.periodId).add(row.memberId);
  }

  for (const key of keys) {
    const week = weeksById.get(key);
    const products = [...productsByWeek.get(key).values()]
      .map((product) => ({
        ...product,
        members: product.members.sort(
          (a, b) =>
            b.quantity - a.quantity || a.memberName.localeCompare(b.memberName),
        ),
      }))
      .sort(
        (a, b) =>
          b.quantity - a.quantity || a.productName.localeCompare(b.productName),
      );
    const end = +bounds(key).end;
    const eligible = activeMembers.filter(
      (member) =>
        !member.deletedAt &&
        member.createdAt &&
        +new Date(member.createdAt) < end,
    );
    const ordered = orderedSets.get(key);
    const notOrderedMembers = eligible
      .filter((member) => !ordered.has(member.id))
      .map((member) => ({
        memberId: member.id,
        memberName: member.name,
        group: member.group || "",
      }))
      .sort((a, b) => a.memberName.localeCompare(b.memberName));
    const unreceivedOrders = [...(unreceivedByWeek.get(key) || [])].sort(
      (a, b) =>
        a.memberName.localeCompare(b.memberName) ||
        +new Date(a.createdAt) - +new Date(b.createdAt) ||
        a.orderId.localeCompare(b.orderId),
    );
    const receivedOrders = [...(receivedByWeek.get(key) || [])].sort(
      (a, b) =>
        a.memberName.localeCompare(b.memberName) ||
        +new Date(a.createdAt) - +new Date(b.createdAt) ||
        a.orderId.localeCompare(b.orderId),
    );
    const kpiChecks = [
      ...(kpiOrdersBySlot.get(key)?.values() || []),
    ]
      .map((memberOrders) => {
        const approvedOrders = memberOrders.filter(
          (order) => order.status !== "PENDING",
        );
        const first = memberOrders[0];
        const amount = safeMoney(
          approvedOrders.reduce(
            (sum, order) => safeMoney(sum + order.amount),
            0,
          ),
        );
        const quantity = approvedOrders.reduce(
          (sum, order) => sum + order.quantity,
          0,
        );
        const memberTarget =
          stateBySlot.get(`${first.memberId}:${key}`)?.targetRevenue ??
          globalTargets.get(key) ??
          null;
        const targetRevenue =
          memberTarget != null && memberTarget > 0 ? memberTarget : null;
        return {
          memberId: first.memberId,
          memberName: first.memberName,
          group: first.group || "",
          orders: approvedOrders.length,
          pendingOrders: memberOrders.length - approvedOrders.length,
          quantity,
          amount,
          targetRevenue,
          achievement:
            targetRevenue == null ? null : (amount / targetRevenue) * 100,
          belowKpi: targetRevenue != null && amount < targetRevenue,
          orderBreakdown: approvedOrders.map((order) => ({
            periodId: order.periodId,
            weekNumber: weekConfigByStart.get(order.periodId)?.weekNumber ?? null,
            orderId: order.orderId,
            amount: order.amount,
            orderedAmount: order.orderedAmount,
            quantity: order.quantity,
            orderedQuantity: order.orderedQuantity,
            status: order.status,
            createdAt: order.createdAt,
          })),
        };
      })
      .sort(
        (a, b) =>
          Number(b.belowKpi) - Number(a.belowKpi) ||
          (a.achievement ?? Infinity) - (b.achievement ?? Infinity) ||
          a.memberName.localeCompare(b.memberName),
      );
    week.products = products;
    week.orders = orderSets.get(key).size;
    week.members = memberSets.get(key).size;
    week.eligibleMembers = eligible.length;
    week.orderedMembers = eligible.length - notOrderedMembers.length;
    week.notOrderedMembers = notOrderedMembers;
    week.unreceivedOrders = unreceivedOrders;
    week.unreceivedMembers = new Set(
      unreceivedOrders.map((order) => order.memberId),
    ).size;
    week.unreceivedQuantity = unreceivedOrders.reduce(
      (sum, order) => safeMoney(sum + order.remainingQuantity),
      0,
    );
    week.receivedOrders = receivedOrders;
    week.receivedMembers = new Set(
      receivedOrders.map((order) => order.memberId),
    ).size;
    week.receivedQuantity = receivedOrders.reduce(
      (sum, order) => safeMoney(sum + order.receivedQuantity),
      0,
    );
    week.kpiChecks = kpiChecks;
    week.checkedKpiMembers = kpiChecks.filter(
      (check) => check.targetRevenue != null,
    ).length;
    week.belowKpiMembers = kpiChecks.filter((check) => check.belowKpi).length;

    const giftLines = giftLinesByWeek.get(key) || [];
    const giftMap = new Map();
    const giftOrderIds = new Set();
    const giftMemberIds = new Set();
    let giftQuantity = 0;
    for (const line of giftLines) {
      const giftKey = line.giftItemId
        ? `id:${line.giftItemId}`
        : `name:${line.giftName.toLowerCase()}`;
      let gift = giftMap.get(giftKey);
      if (!gift) {
        gift = {
          giftItemId: line.giftItemId,
          giftName: line.giftName,
          custom: !line.giftItemId,
          quantity: 0,
          orderIds: new Set(),
          members: new Map(),
        };
        giftMap.set(giftKey, gift);
      }
      gift.quantity = safeMoney(gift.quantity + line.quantity);
      gift.orderIds.add(line.orderId);
      let member = gift.members.get(line.memberId);
      if (!member) {
        member = {
          memberId: line.memberId,
          memberName: line.memberName,
          group: line.group || "",
          quantity: 0,
          orderIds: new Set(),
        };
        gift.members.set(line.memberId, member);
      }
      member.quantity = safeMoney(member.quantity + line.quantity);
      member.orderIds.add(line.orderId);
      giftOrderIds.add(line.orderId);
      giftMemberIds.add(line.memberId);
      giftQuantity = safeMoney(giftQuantity + line.quantity);
    }
    week.gifts = [...giftMap.values()]
      .map((gift) => ({
        giftItemId: gift.giftItemId,
        giftName: gift.giftName,
        custom: gift.custom,
        quantity: gift.quantity,
        orders: gift.orderIds.size,
        members: [...gift.members.values()]
          .map((member) => ({
            memberId: member.memberId,
            memberName: member.memberName,
            group: member.group,
            quantity: member.quantity,
            orders: member.orderIds.size,
          }))
          .sort(
            (a, b) =>
              b.quantity - a.quantity ||
              a.memberName.localeCompare(b.memberName),
          ),
      }))
      .sort(
        (a, b) =>
          b.quantity - a.quantity ||
          a.giftName.localeCompare(b.giftName, "vi"),
      );
    week.giftOrders = giftOrderIds.size;
    week.giftMembers = giftMemberIds.size;
    week.giftQuantity = giftQuantity;
  }

  const allOrders = new Set();
  const allMembers = new Set();
  const allReceivedOrders = new Set();
  const allReceivedMembers = new Set();
  const rangeByMember = new Map();
  for (const key of keys) {
    for (const check of weeksById.get(key).kpiChecks) {
      const agg = rangeByMember.get(check.memberId) || {
        memberId: check.memberId,
        memberName: check.memberName,
        group: check.group,
        orders: 0,
        pendingOrders: 0,
        quantity: 0,
        amount: 0,
        targetRevenue: 0,
        hasTarget: false,
        orderBreakdown: [],
      };
      agg.memberName = check.memberName;
      agg.group = check.group;
      agg.orders += check.orders;
      agg.pendingOrders += check.pendingOrders;
      agg.quantity += check.quantity;
      agg.amount = safeMoney(agg.amount + check.amount);
      if (check.targetRevenue != null) {
        agg.targetRevenue = safeMoney(agg.targetRevenue + check.targetRevenue);
        agg.hasTarget = true;
      }
      agg.orderBreakdown.push(...check.orderBreakdown);
      rangeByMember.set(check.memberId, agg);
    }
  }
  const kpiRangeChecks = [...rangeByMember.values()]
    .map(({ hasTarget, ...check }) => ({
      ...check,
      targetRevenue: hasTarget ? check.targetRevenue : null,
      achievement:
        hasTarget && check.targetRevenue > 0
          ? (check.amount / check.targetRevenue) * 100
          : null,
      belowKpi: hasTarget && check.targetRevenue > 0
        ? check.amount < check.targetRevenue
        : false,
    }))
    .sort(
      (a, b) =>
        Number(b.belowKpi) - Number(a.belowKpi) ||
        (a.achievement ?? Infinity) - (b.achievement ?? Infinity) ||
        a.memberName.localeCompare(b.memberName),
    );
  const totals = {
    orders: 0,
    members: 0,
    quantity: 0,
    amount: 0,
    unreceivedOrders: 0,
    unreceivedQuantity: 0,
    receivedOrders: 0,
    receivedMembers: 0,
    receivedQuantity: 0,
    checkedKpiMembers: 0,
    belowKpiMembers: 0,
    giftOrders: 0,
    giftMembers: 0,
    giftQuantity: 0,
  };
  const allGiftOrders = new Set();
  const allGiftMembers = new Set();
  for (const key of keys) {
    const week = weeksById.get(key);
    totals.orders += week.orders;
    totals.quantity = safeMoney(totals.quantity + week.quantity);
    totals.amount = safeMoney(totals.amount + week.amount);
    totals.unreceivedOrders += week.unreceivedOrders.length;
    totals.unreceivedQuantity = safeMoney(
      totals.unreceivedQuantity + week.unreceivedQuantity,
    );
    totals.receivedQuantity = safeMoney(
      totals.receivedQuantity + week.receivedQuantity,
    );
    totals.giftQuantity = safeMoney(totals.giftQuantity + week.giftQuantity);
    for (const line of giftLinesByWeek.get(key) || []) {
      allGiftOrders.add(line.orderId);
      allGiftMembers.add(line.memberId);
    }
    for (const order of week.receivedOrders) {
      allReceivedOrders.add(order.orderId);
      allReceivedMembers.add(order.memberId);
    }
    totals.checkedKpiMembers += week.checkedKpiMembers;
    totals.belowKpiMembers += week.belowKpiMembers;
    for (const id of orderSets.get(key)) allOrders.add(id);
    for (const id of memberSets.get(key)) allMembers.add(id);
  }
  totals.orders = allOrders.size;
  totals.members = allMembers.size;
  totals.receivedOrders = allReceivedOrders.size;
  totals.receivedMembers = allReceivedMembers.size;
  totals.giftOrders = allGiftOrders.size;
  totals.giftMembers = allGiftMembers.size;

  return {
    from,
    to,
    asOfRecordedAt: new Date().toISOString(),
    policy: "APPROVED_OR_PARTIALLY_RECEIVED_REMAINING",
    totals,
    kpiRangeChecks,
    weeks: keys.map((key) => weeksById.get(key)),
  };
}

module.exports = { approvedWeekly };
