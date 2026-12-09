const repo = require("../infrastructure/repository");
const { weeks, bounds, safeMoney } = require("../domain/policy");

const emptyWeek = (periodId) => ({
  periodId,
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
  products: [],
});

async function approvedWeekly(from, to, tx) {
  const keys = weeks(from, to);
  const rows = await repo.approvedOrderStats(tx, keys);
  const orderedRows = await repo.orderMemberIdsByWeek(tx, keys);
  const unreceivedRows = await repo.unreceivedOrdersByWeek(tx, keys);
  const activeMembers = await repo.listMembers(tx, {
    createdBefore: bounds(keys[keys.length - 1]).end,
    activeOnly: true,
  });
  const weeksById = new Map(keys.map((key) => [key, emptyWeek(key)]));
  const orderSets = new Map(keys.map((key) => [key, new Set()]));
  const memberSets = new Map(keys.map((key) => [key, new Set()]));
  const orderedSets = new Map(keys.map((key) => [key, new Set()]));
  const productsByWeek = new Map(
    keys.map((key) => [key, new Map()]),
  );
  const unreceivedByWeek = new Map(keys.map((key) => [key, []]));

  for (const row of orderedRows)
    orderedSets.get(row.periodId)?.add(row.memberId);
  for (const row of unreceivedRows)
    unreceivedByWeek.get(row.periodId)?.push(row);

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
  }

  const allOrders = new Set();
  const allMembers = new Set();
  const totals = {
    orders: 0,
    members: 0,
    quantity: 0,
    amount: 0,
    unreceivedOrders: 0,
    unreceivedQuantity: 0,
  };
  for (const key of keys) {
    const week = weeksById.get(key);
    totals.orders += week.orders;
    totals.quantity = safeMoney(totals.quantity + week.quantity);
    totals.amount = safeMoney(totals.amount + week.amount);
    totals.unreceivedOrders += week.unreceivedOrders.length;
    totals.unreceivedQuantity = safeMoney(
      totals.unreceivedQuantity + week.unreceivedQuantity,
    );
    for (const id of orderSets.get(key)) allOrders.add(id);
    for (const id of memberSets.get(key)) allMembers.add(id);
  }
  totals.orders = allOrders.size;
  totals.members = allMembers.size;

  return {
    from,
    to,
    asOfRecordedAt: new Date().toISOString(),
    policy: "APPROVED_OR_PARTIALLY_RECEIVED_REMAINING",
    totals,
    weeks: keys.map((key) => weeksById.get(key)),
  };
}

module.exports = { approvedWeekly };
