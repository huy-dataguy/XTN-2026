const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const path = require("node:path");

const TEST = process.env.TEST_DATABASE_URL;
const enabled =
  !!TEST && /^postgres(ql)?:\/\/[^\s]*\/(xtn_test|xtn_test_\w+)(\?|$)/.test(TEST);
if (enabled) process.env.DATABASE_URL = TEST;
process.env.JWT_SECRET =
  process.env.JWT_SECRET || "fixture-secret-that-is-more-than-32-characters";

const { query, disconnect } = require("../src/infrastructure/db");
const repo = require("../src/infrastructure/repository");
const { createApp } = require("../src/http/app");
const { periodId, bounds } = require("../src/domain/policy");

let server, base, admin, member, other;
const now = new Date();
const currentWeek = periodId(now);
const W2 = periodId(new Date(+bounds(currentWeek).start - 86400000));
const W1 = periodId(new Date(+bounds(W2).start - 86400000));
const time = (key, day, hour = 10) =>
  new Date(+bounds(key).start + day * 86400000 + hour * 3600000).toISOString();

async function request(
  path,
  method = "GET",
  body,
  token = member,
  key = randomUUID(),
) {
  const res = await fetch(base + "/api/v1" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      "Idempotency-Key": key,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, data: await res.json() };
}
async function ok(path, method, body, token, key) {
  const r = await request(path, method, body, token, key);
  assert.ok(r.status < 300, JSON.stringify(r));
  return r.data;
}

before(async () => {
  if (!enabled) return;
  await query(`TRUNCATE users, products, product_revisions, orders, receipts, receipt_voids, order_receipt_logs, order_week_logs, reports, movements,
    periods, member_periods, commands, audit_events, statements, tags, tasks,
    system_guards, kpi_phases, kpi_snapshots, order_weeks, gift_items, app_settings`);
  const password = await bcrypt.hash("fixture-password-2026", 4);
  const users = await Promise.all([
    repo.createUser(undefined, {
      username: "admin",
      name: "Admin",
      role: "ADMIN",
      password,
    }),
    repo.createUser(undefined, {
      username: "alice",
      name: "Alice",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password,
      createdAt: time(W1, 0),
    }),
    repo.createUser(undefined, {
      username: "bob",
      name: "Bob",
      role: "DISTRIBUTOR",
      group: "Hậu Cần",
      password,
      createdAt: new Date(),
    }),
  ]);
  assert.equal(users.length, 3);
  server = createApp({
    jwtSecret: "fixture-secret-that-is-more-than-32-characters",
    inviteCode: null,
    origins: ["http://127.0.0.1:5173"],
    logRequests: false,
    features: { gifts: true },
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  admin = (
    await ok(
      "/auth/login",
      "POST",
      { username: "admin", password: "fixture-password-2026" },
      null,
    )
  ).token;
  member = (
    await ok(
      "/auth/login",
      "POST",
      { username: "alice", password: "fixture-password-2026" },
      null,
    )
  ).token;
  other = (
    await ok(
      "/auth/login",
      "POST",
      { username: "bob", password: "fixture-password-2026" },
      null,
    )
  ).token;
});

after(async () => {
  if (!enabled) return;
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  await disconnect();
});

test("Postgres API port keeps inventory, reporting, idempotency and auth", {
  skip: !enabled && "TEST_DATABASE_URL must point at a dedicated xtn_test database",
}, async (t) => {
  await t.test("auth session revocation", async () => {
    const me = await ok("/auth/me", "GET", undefined, member);
    assert.equal(me.username, "alice");
    const bobToken = (
      await ok(
        "/auth/login",
        "POST",
        { username: "bob", password: "fixture-password-2026" },
        null,
      )
    ).token;
    await ok("/auth/logout", "POST", undefined, bobToken);
    assert.equal((await request("/auth/me", "GET", undefined, bobToken)).status, 401);
  });

  let product;
  await t.test("product create and idempotency", async () => {
    const key = randomUUID();
    const payload = {
      name: "Áo",
      price: 10000,
      unitCost: 6000,
      openingStock: 100,
    };
    product = await ok("/products", "POST", payload, admin, key);
    assert.equal(product.stock, 100);
    assert.equal(product.needsMigration, false);
    const replay = await ok("/products", "POST", payload, admin, key);
    assert.equal(replay.id, product.id);
    assert.equal(
      (
        await request(
          "/products",
          "POST",
          { ...payload, price: 11000 },
          admin,
          key,
        )
      ).status,
      409,
    );
    assert.equal((await request("/tasks", "GET", undefined, member)).status, 403);
  });

  await t.test("product deletion is versioned, logged and restorable", async () => {
    const disposable = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm tạo nhầm",
        price: 1000,
        unitCost: 500,
        openingStock: 0,
      },
      admin,
    );
    assert.equal(disposable.version, 1);
    assert.equal(
      (
        await request(
          `/products/${disposable.id}`,
          "DELETE",
          { reason: "Thử xóa", version: disposable.version },
          member,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          `/products/${disposable.id}`,
          "DELETE",
          { reason: "Thiếu phiên bản" },
          admin,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          `/products/${disposable.id}`,
          "DELETE",
          { reason: "Sai phiên bản", version: disposable.version + 5 },
          admin,
        )
      ).status,
      409,
    );
    const deleted = await ok(
      `/products/${disposable.id}`,
      "DELETE",
      { reason: "Tạo nhầm", version: disposable.version },
      admin,
    );
    assert.equal(deleted.deleted, true);
    assert.ok(deleted.deletedAt);
    assert.equal(deleted.version, 2);
    const current = await ok("/products?limit=200", "GET", undefined, admin);
    assert.equal(current.items.some((item) => item.id === disposable.id), false);
    const deletedList = await ok(
      "/products/deleted?limit=200",
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      deletedList.items.some((item) => item.id === disposable.id),
      true,
    );
    assert.equal(
      (
        await request(
          `/products/${disposable.id}`,
          "PUT",
          { name: "Đổi tên sau khi xóa" },
          admin,
        )
      ).status,
      409,
    );
    const restored = await ok(
      `/products/${disposable.id}/restore`,
      "POST",
      { reason: "Khôi phục do xóa nhầm", version: deleted.version },
      admin,
    );
    assert.equal(restored.restored, true);
    assert.equal(restored.deletedAt, null);
    assert.equal(restored.version, 3);
    const afterRestore = await ok(
      "/products?limit=200",
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      afterRestore.items.some((item) => item.id === disposable.id),
      true,
    );
    const history = await ok(
      `/products/${disposable.id}/history`,
      "GET",
      undefined,
      admin,
    );
    assert.deepEqual(
      history.items.map((item) => item.action),
      ["RESTORE", "DELETE", "CREATE"],
    );
    assert.deepEqual(
      history.items.map((item) => item.revision),
      [3, 2, 1],
    );
    assert.equal(history.items[1].reason, "Tạo nhầm");

    const stocked = await ok(
      "/products",
      "POST",
      { name: "Sản phẩm còn tồn", price: 1000, openingStock: 1 },
      admin,
    );
    const blocked = await request(
      `/products/${stocked.id}`,
      "DELETE",
      { reason: "Thử xóa còn tồn", version: stocked.version },
      admin,
    );
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, "PRODUCT_HAS_STOCK");
  });

  await t.test("deleting a product can write off remaining stock", async () => {
    const stocked = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm xuất hủy khi xóa",
        price: 1000,
        unitCost: 500,
        openingStock: 3,
      },
      admin,
    );
    const withoutWriteOff = await request(
      `/products/${stocked.id}`,
      "DELETE",
      { reason: "Chưa chọn xuất hủy", version: stocked.version },
      admin,
    );
    assert.equal(withoutWriteOff.status, 409);
    assert.equal(withoutWriteOff.data.code, "PRODUCT_HAS_STOCK");
    const deleted = await ok(
      `/products/${stocked.id}`,
      "DELETE",
      {
        reason: "Tạo nhầm, xuất hủy tồn",
        version: stocked.version,
        writeOffStock: true,
      },
      admin,
    );
    assert.equal(deleted.deleted, true);
    assert.deepEqual(deleted.writtenOff, { sellable: 3, damaged: 0 });
    assert.equal(deleted.onHand, 0);
    assert.equal(deleted.damagedOnHand, 0);
    const history = await ok(
      `/products/${stocked.id}/history`,
      "GET",
      undefined,
      admin,
    );
    assert.deepEqual(
      history.items.map((item) => item.action),
      ["DELETE", "ACTIVITY", "CREATE"],
    );
    const restored = await ok(
      `/products/${stocked.id}/restore`,
      "POST",
      { reason: "Khôi phục sau xuất hủy", version: deleted.version },
      admin,
    );
    assert.equal(restored.onHand, 0);
    assert.equal(restored.damagedOnHand, 0);
    const cleaned = await ok(
      `/products/${stocked.id}`,
      "DELETE",
      { reason: "Dọn sản phẩm thử", version: restored.version },
      admin,
    );
    assert.equal(cleaned.deleted, true);
  });

  await t.test("concurrent orders cannot oversell capacity", async () => {
    const limited = await ok(
      "/products",
      "POST",
      { name: "Giới hạn", price: 5000, unitCost: 1000, openingStock: 1 },
      admin,
    );
    const body = {
      items: [{ productId: limited.id, quantity: 1 }],
      intendedPeriodId: W2,
    };
    const results = await Promise.all([
      request("/orders", "POST", body, member),
      request("/orders", "POST", body, member),
    ]);
    assert.deepEqual(
      results.map((r) => r.status).sort(),
      [200, 409],
    );
    const winner = results.find((r) => r.status === 200).data;
    const cancel = await ok(
      `/orders/${winner.id}/status`,
      "PUT",
      { status: "CANCELLED", version: 0 },
      member,
    );
    assert.equal(cancel.status, "CANCELLED");
    const refreshed = await ok(`/products?limit=50`, "GET", undefined, admin);
    assert.equal(
      refreshed.items.find((p) => p.id === limited.id).reserved,
      0,
    );
  });

  await t.test("order reservation, receipt and automatic revenue", async () => {
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 10 }],
        intendedPeriodId: W2,
      },
      member,
    );
    assert.equal(order.status, "PENDING");
    assert.equal(
      (
        await request(
          "/orders",
          "POST",
          {
            items: [{ productId: product.id, quantity: 1 }],
            intendedPeriodId: W2,
          },
          admin,
        )
      ).status,
      403,
    );
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    assert.equal(approved.status, "APPROVED");
    const received = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: product.id, quantity: 10 }],
        version: 1,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    assert.equal(received.order.status, "RECEIVED");
    const activeAfterReceipt = await ok(
      "/orders?limit=200",
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      activeAfterReceipt.items.some((item) => item.id === order.id),
      false,
    );
    await query("UPDATE orders SET approved_at = $2 WHERE id = $1", [
      order.id,
      time(W2, 1),
    ]);
    assert.ok(
      [404, 410].includes(
        (await request("/reports", "GET", undefined, member)).status,
      ),
    );
    const analytics = await ok(
      `/analytics/weekly?from=${W1}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const row = analytics.rows.find(
      (r) => r.memberName === "Alice" && r.periodId === W2,
    );
    assert.equal(row.revenue, 100000);
    assert.equal(row.contribution, 40000);
    assert.equal(row.sold, 10);
    assert.equal(row.received, 10);
    assert.equal(analytics.totals.revenue, 100000);
    assert.equal(analytics.totals.contribution, 40000);
    assert.equal(analytics.totals.achievement, null);
    const inventory = await ok("/inventory", "GET", undefined, member);
    assert.equal(inventory.lots[0].sellable, 10);
  });

  await t.test("late receipt still counts revenue in the approval week", async () => {
    const password = "late-confirm-2026";
    const lateMember = await repo.createUser(undefined, {
      username: "late_confirm",
      name: "Xác nhận muộn",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password: await bcrypt.hash(password, 4),
      createdAt: time(W1, 0),
    });
    const token = (
      await ok(
        "/auth/login",
        "POST",
        { username: "late_confirm", password },
        null,
      )
    ).token;
    const lateProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm xác nhận muộn",
        price: 5000,
        unitCost: 3000,
        openingStock: 20,
      },
      admin,
    );
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: lateProduct.id, quantity: 4 }],
        intendedPeriodId: W2,
      },
      token,
    );
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    await query("UPDATE orders SET approved_at = $2 WHERE id = $1", [
      order.id,
      time(W1, 3),
    ]);
    const received = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: lateProduct.id, quantity: 4 }],
        version: approved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    assert.equal(received.order.status, "RECEIVED");
    const analytics = await ok(
      `/analytics/weekly?from=${W1}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const week1 = analytics.rows.find(
      (row) =>
        row.memberId === lateMember.id && row.periodId === W1,
    );
    const week2 = analytics.rows.find(
      (row) =>
        row.memberId === lateMember.id && row.periodId === W2,
    );
    assert.equal(week1.revenue, 20000);
    assert.equal(week2.revenue, 0);
    assert.equal(week1.sold, 4);
    assert.equal(week2.sold, 0);
    assert.equal(week1.contribution, 8000);
    await query("UPDATE users SET created_at = now() WHERE id = $1", [
      lateMember.id,
    ]);
  });

  await t.test("approved order statistics count only remaining quantities", async () => {
    const missingMember = await repo.createUser(undefined, {
      username: "stats_missing",
      name: "Chưa đặt",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password: "fixture-password-2026",
      createdAt: time(W2, 2),
    });
    const statProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm thống kê",
        price: 20000,
        unitCost: 12000,
        openingStock: 100,
      },
      admin,
    );
    const first = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: statProduct.id, quantity: 10 }],
        intendedPeriodId: W2,
      },
      member,
    );
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      first.id,
      time(W2, 1),
    ]);
    const approvedFirst = await ok(
      `/orders/${first.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const second = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: statProduct.id, quantity: 5 }],
        intendedPeriodId: W2,
      },
      member,
    );
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      second.id,
      time(W2, 2),
    ]);
    const approvedSecond = await ok(
      `/orders/${second.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    assert.equal(
      (
        await request(
          `/orders/statistics?from=${W2}&to=${W2}`,
          "GET",
          undefined,
          member,
        )
      ).status,
      403,
    );
    const statsFor = async () => {
      const data = await ok(
        `/orders/statistics?from=${W2}&to=${W2}`,
        "GET",
        undefined,
        admin,
      );
      const week = data.weeks.find((item) => item.periodId === W2);
      return {
        data,
        week,
        product: week.products.find(
          (item) => item.productId === statProduct.id,
        ),
      };
    };
    let stats = await statsFor();
    assert.equal(stats.product.quantity, 15);
    assert.equal(stats.product.orders, 2);
    assert.equal(stats.week.eligibleMembers, 2);
    assert.equal(stats.week.orderedMembers, 1);
    assert.deepEqual(
      stats.week.notOrderedMembers.map((item) => item.memberName),
      ["Chưa đặt"],
    );
    assert.deepEqual(
      stats.week.notOrderedMembers.map((item) => item.group),
      ["Tài Chính"],
    );
    assert.equal(
      stats.product.members.find((item) => item.memberName === "Alice").quantity,
      15,
    );
    const kpiCheck = stats.week.kpiChecks.find(
      (item) => item.memberName === "Alice",
    );
    assert.equal(kpiCheck.orders, 2);
    assert.equal(kpiCheck.pendingOrders, 0);
    assert.equal(kpiCheck.amount, 0);
    assert.equal(kpiCheck.targetRevenue, null);
    assert.equal(kpiCheck.belowKpi, false);
    assert.equal(stats.week.checkedKpiMembers, 0);
    assert.equal(stats.week.belowKpiMembers, 0);
    assert.equal(stats.week.unreceivedMembers, 1);
    assert.equal(stats.week.unreceivedQuantity, 15);
    assert.equal(stats.week.unreceivedOrders.length, 2);
    const receivedBaseline = stats.week.receivedOrders.length;
    const receivedQuantityBaseline = stats.week.receivedQuantity;
    const receivedTotalBaseline = stats.data.totals.receivedOrders;
    assert.equal(
      stats.week.receivedOrders.some(
        (item) => item.orderId === first.id || item.orderId === second.id,
      ),
      false,
    );
    assert.equal(stats.data.totals.unreceivedOrders, 2);
    assert.equal(stats.data.totals.unreceivedQuantity, 15);
    const firstOpen = stats.week.unreceivedOrders.find(
      (item) => item.orderId === first.id,
    );
    assert.equal(firstOpen.memberName, "Alice");
    assert.equal(firstOpen.status, "APPROVED");
    assert.equal(firstOpen.remainingQuantity, 10);
    assert.deepEqual(
      firstOpen.lines.map((line) => [
        line.productName,
        line.quantity,
        line.receivedQuantity,
        line.remainingQuantity,
      ]),
      [["Sản phẩm thống kê", 10, 0, 10]],
    );

    const received = await ok(
      `/orders/${first.id}/receipts`,
      "POST",
      {
        items: [{ productId: statProduct.id, quantity: 4 }],
        version: approvedFirst.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    stats = await statsFor();
    assert.equal(stats.product.quantity, 11);
    assert.equal(stats.week.unreceivedQuantity, 11);
    assert.equal(stats.week.receivedOrders.length, receivedBaseline + 1);
    assert.equal(stats.week.receivedQuantity, receivedQuantityBaseline + 4);
    assert.equal(stats.data.totals.receivedOrders, receivedTotalBaseline + 1);
    const partialReceived = stats.week.receivedOrders.find(
      (item) => item.orderId === first.id,
    );
    assert.equal(partialReceived.memberName, "Alice");
    assert.equal(partialReceived.group, "Tài Chính");
    assert.equal(partialReceived.status, "PARTIALLY_RECEIVED");
    assert.equal(partialReceived.orderedQuantity, 10);
    assert.equal(partialReceived.receivedQuantity, 4);
    assert.equal(partialReceived.remainingQuantity, 6);
    assert.equal(partialReceived.receiptCount, 1);
    assert.deepEqual(partialReceived.receivedWeeks, [W2]);
    assert.deepEqual(
      partialReceived.lines.map((line) => [
        line.productName,
        line.quantity,
        line.receivedQuantity,
      ]),
      [["Sản phẩm thống kê", 10, 4]],
    );
    const partialKpi = stats.week.kpiChecks.find(
      (item) => item.memberName === "Alice",
    );
    assert.equal(partialKpi.amount, 80000);
    assert.equal(partialKpi.quantity, 4);
    const partial = stats.week.unreceivedOrders.find(
      (item) => item.orderId === first.id,
    );
    assert.equal(partial.status, "PARTIALLY_RECEIVED");
    assert.equal(partial.receivedQuantity, 4);
    assert.equal(partial.remainingQuantity, 6);

    const receivedRest = await ok(
      `/orders/${first.id}/receipts`,
      "POST",
      {
        items: [{ productId: statProduct.id, quantity: 6 }],
        version: received.order.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    assert.equal(receivedRest.order.status, "RECEIVED");
    stats = await statsFor();
    assert.equal(stats.product.quantity, 5);
    assert.equal(stats.product.orders, 1);
    assert.equal(stats.week.unreceivedOrders.length, 1);
    assert.equal(stats.week.unreceivedOrders[0].orderId, second.id);
    assert.equal(stats.week.unreceivedQuantity, 5);
    assert.equal(stats.week.receivedOrders.length, receivedBaseline + 1);
    assert.equal(stats.week.receivedQuantity, receivedQuantityBaseline + 10);
    const fullReceived = stats.week.receivedOrders.find(
      (item) => item.orderId === first.id,
    );
    assert.equal(fullReceived.status, "RECEIVED");
    assert.equal(fullReceived.receivedQuantity, 10);
    assert.equal(fullReceived.remainingQuantity, 0);
    assert.equal(fullReceived.receiptCount, 2);

    await ok(
      `/orders/${second.id}/status`,
      "PUT",
      { status: "CANCELLED", version: approvedSecond.version },
      admin,
    );
    stats = await statsFor();
    assert.equal(stats.product, undefined);
    assert.equal(stats.data.totals.quantity, 0);
    assert.equal(stats.week.unreceivedOrders.length, 0);
    assert.equal(stats.week.unreceivedQuantity, 0);
    assert.equal(stats.data.totals.unreceivedOrders, 0);
    const afterCancel = stats.week.kpiChecks.find(
      (item) => item.memberName === "Alice",
    );
    assert.equal(afterCancel.orders, 1);
    assert.equal(afterCancel.amount, 200000);
    const aliceId = (await ok("/auth/me", "GET", undefined, member)).id;
    await ok(
      "/periods/member",
      "POST",
      {
        memberId: aliceId,
        periodId: W2,
        targetRevenue: 500000,
        reason: "Kiểm tra KPI đặt hàng",
      },
      admin,
    );
    stats = await statsFor();
    const belowCheck = stats.week.kpiChecks.find(
      (item) => item.memberName === "Alice",
    );
    assert.equal(belowCheck.targetRevenue, 500000);
    assert.equal(belowCheck.belowKpi, true);
    assert.equal(stats.week.checkedKpiMembers, 1);
    assert.equal(stats.week.belowKpiMembers, 1);
    await ok(
      "/periods/member",
      "POST",
      {
        memberId: aliceId,
        periodId: W2,
        targetRevenue: 50000,
        reason: "Khôi phục KPI kiểm thử",
      },
      admin,
    );
    await repo.deleteUserHard(undefined, missingMember.id);
  });

  await t.test("receipt correction restores order, stock and lot history", async () => {
    const undoProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm hoàn tác",
        price: 15000,
        unitCost: 9000,
        openingStock: 20,
      },
      admin,
    );
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: undoProduct.id, quantity: 5 }],
        intendedPeriodId: W2,
      },
      member,
    );
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      order.id,
      time(W2, 1),
    ]);
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const received = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: undoProduct.id, quantity: 5 }],
        version: approved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    assert.equal(received.order.status, "RECEIVED");
    const receipt = received.receipts[0];
    let history = await ok(
      `/orders/${order.id}/receipts`,
      "GET",
      undefined,
      member,
    );
    assert.equal(history.items.length, 1);
    assert.equal(history.items[0].voided, false);
    const bobToken = (
      await ok(
        "/auth/login",
        "POST",
        { username: "bob", password: "fixture-password-2026" },
        null,
      )
    ).token;
    assert.equal(
      (await request(`/orders/${order.id}/receipts`, "GET", undefined, bobToken))
        .status,
      403,
    );

    const corrected = await ok(
      `/orders/${order.id}/receipts/corrections`,
      "POST",
      {
        receiptIds: [receipt.id],
        version: received.order.version,
        reason: "Bấm nhầm xác nhận đã nhận",
      },
      member,
    );
    assert.equal(corrected.order.status, "APPROVED");
    assert.equal(corrected.order.items[0].receivedQuantity, 0);
    assert.equal(corrected.voids.length, 1);
    const statsAfterVoid = await ok(
      `/orders/statistics?from=${W2}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      statsAfterVoid.weeks
        .find((week) => week.periodId === W2)
        .receivedOrders.some((item) => item.orderId === order.id),
      false,
    );

    history = await ok(
      `/orders/${order.id}/receipts`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(history.items[0].voided, true);
    assert.match(history.items[0].voidReason, /Bấm nhầm/);
    const warehouse = (await ok("/inventory", "GET", undefined, admin))
      .warehouse.find((item) => item.id === undoProduct.id);
    assert.equal(warehouse.onHand, 20);
    assert.equal(warehouse.reserved, 5);
    assert.equal(warehouse.available, 15);
    const catalog = await ok("/products?limit=200", "GET", undefined, admin);
    assert.equal(
      catalog.items.find((item) => item.id === undoProduct.id).stock,
      15,
    );
    const memberInventory = await ok(
      "/inventory",
      "GET",
      undefined,
      member,
    );
    assert.equal(
      memberInventory.lots.some((lot) => lot.id === receipt.id),
      false,
    );
    assert.equal(
      (
        await request(
          `/orders/${order.id}/receipts/corrections`,
          "POST",
          {
            receiptIds: [receipt.id],
            version: corrected.order.version,
            reason: "Hoàn tác lặp lại",
          },
          admin,
        )
      ).status,
      409,
    );
    const receivedAgain = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: undoProduct.id, quantity: 5 }],
        version: corrected.order.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    assert.equal(receivedAgain.order.status, "RECEIVED");
    const statsAfterReReceipt = await ok(
      `/orders/statistics?from=${W2}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const reReceived = statsAfterReReceipt.weeks
      .find((week) => week.periodId === W2)
      .receivedOrders.find((item) => item.orderId === order.id);
    assert.equal(reReceived.receivedQuantity, 5);
    assert.equal(reReceived.status, "RECEIVED");
  });

  await t.test("receipt correction works without reports", async () => {
    const usedProduct = await ok(
      "/products",
      "POST",
      { name: "Sản phẩm đã báo cáo", price: 8000, unitCost: 4000, openingStock: 10 },
      admin,
    );
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: usedProduct.id, quantity: 3 }],
        intendedPeriodId: W2,
      },
      member,
    );
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const received = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: usedProduct.id, quantity: 3 }],
        version: approved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    const corrected = await ok(
      `/orders/${order.id}/receipts/corrections`,
      "POST",
      {
        receiptIds: [received.receipts[0].id],
        version: received.order.version,
        reason: "Hoàn tác đợt nhận",
      },
      admin,
    );
    assert.equal(corrected.order.status, "APPROVED");
    assert.equal(corrected.order.items[0].receivedQuantity, 0);
  });

  await t.test("renaming a product updates open order snapshots", async () => {
    const typoProduct = await ok(
      "/products",
      "POST",
      {
        name: "Tên sản phẩm nhập nhầm",
        price: 1000,
        unitCost: 500,
        openingStock: 10,
      },
      admin,
    );
    const typoOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: typoProduct.id, quantity: 2 }],
        intendedPeriodId: W2,
      },
      member,
    );
    const approved = await ok(
      `/orders/${typoOrder.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const renamedProduct = await ok(
      `/products/${typoProduct.id}`,
      "PUT",
      { name: "Tên sản phẩm đã sửa" },
      admin,
    );
    assert.ok(renamedProduct.renamedOrders >= 1);
    const list = await ok("/orders?limit=200", "GET", undefined, admin);
    const current = list.items.find((item) => item.id === typoOrder.id);
    assert.equal(current.items[0].productName, "Tên sản phẩm đã sửa");
    assert.equal(current.version, approved.version + 1);
    await ok(
      `/orders/${typoOrder.id}/status`,
      "PUT",
      { status: "CANCELLED", version: current.version },
      admin,
    );
  });

  await t.test("cancelled orders can be deleted by admin with a reason", async () => {
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        intendedPeriodId: W2,
      },
      member,
    );
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const blocked = await request(
      `/orders/${order.id}`,
      "DELETE",
      { reason: "Thử xóa đơn đã duyệt" },
      admin,
    );
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, "ORDER_NOT_DELETABLE");
    const cancelled = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "CANCELLED", version: approved.version },
      member,
    );
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(
      (
        await request(
          `/orders/${order.id}`,
          "DELETE",
          { reason: "Thành viên không được xóa đơn" },
          member,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          `/orders/${order.id}`,
          "DELETE",
          {},
          admin,
        )
      ).status,
      400,
    );
    const deleted = await ok(
      `/orders/${order.id}`,
      "DELETE",
      { reason: "Đơn tạo nhầm" },
      admin,
    );
    assert.equal(deleted.deleted, true);
    assert.equal(deleted.mode, "ARCHIVED");
    assert.equal(deleted.order.id, order.id);
    assert.equal(deleted.order.status, "CANCELLED");
    assert.ok(deleted.order.deletedAt);
    const listed = await ok("/orders?limit=200", "GET", undefined, admin);
    assert.equal(listed.items.some((item) => item.id === order.id), false);
    const archived = await ok(
      "/orders/archived?limit=200",
      "GET",
      undefined,
      admin,
    );
    assert.equal(archived.items.some((item) => item.id === order.id), true);
    const restored = await ok(
      `/orders/${order.id}/restore`,
      "POST",
      { reason: "Khôi phục đơn thử" },
      admin,
    );
    assert.equal(restored.restored, true);
    assert.equal(restored.order.deletedAt, null);
    const afterRestore = await ok(
      "/orders?limit=200",
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      afterRestore.items.some((item) => item.id === order.id),
      true,
    );
    const audit = await ok("/audit?limit=100", "GET", undefined, admin);
    const event = audit.items.find(
      (item) =>
        item.action === `order.delete:${order.id}` &&
        item.reason === "Đơn tạo nhầm",
    );
    assert.ok(event);
    assert.equal(event.sourceId, order.id);
  });

  await t.test("order list filters by arbitrary date range", async () => {
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        intendedPeriodId: W2,
      },
      member,
    );
    const base = +bounds(currentWeek).start;
    const day = (offset) =>
      new Date(base + offset * 86400000 + 7 * 3600000)
        .toISOString()
        .slice(0, 10);
    const listedIn = async (from, to) =>
      (
        await ok(
          `/orders?limit=200&from=${from}&to=${to}`,
          "GET",
          undefined,
          admin,
        )
      ).items.some((item) => item.id === order.id);
    const setCreatedAt = (value) =>
      query("UPDATE orders SET created_at = $2 WHERE id = $1", [
        order.id,
        value.toISOString(),
      ]);

    await setCreatedAt(new Date(base + 3 * 86400000 + 10 * 3600000));
    assert.equal(await listedIn(day(2), day(4)), true);
    assert.equal(await listedIn(day(4), day(4)), false);
    await setCreatedAt(
      new Date(base + 3 * 86400000 + 23 * 3600000 + 59 * 60000),
    );
    assert.equal(await listedIn(day(3), day(3)), true, "Hết ngày vẫn tính");
    await setCreatedAt(new Date(base + 4 * 86400000));
    assert.equal(await listedIn(day(3), day(3)), false, "Sang ngày mới");
    assert.equal(
      (await request(`/orders?from=${day(3)}`, "GET", undefined, admin))
        .status,
      400,
    );
    assert.equal(
      (
        await request(
          `/orders?from=${day(4)}&to=${day(2)}`,
          "GET",
          undefined,
          admin,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          "/orders?from=2026-13-01&to=2026-13-02",
          "GET",
          undefined,
          admin,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await ok("/orders?limit=200&search=ali", "GET", undefined, admin)
      ).items.some((item) => item.id === order.id),
      true,
    );
    assert.equal(
      (
        await ok(
          "/orders?limit=200&search=khong-co-ai",
          "GET",
          undefined,
          admin,
        )
      ).items.some((item) => item.id === order.id),
      false,
    );
    await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "CANCELLED", version: 0 },
      member,
    );
  });

  await t.test("active order stages follow approval, packing and receipt", async () => {
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 2 }],
        intendedPeriodId: W2,
      },
      member,
    );
    const stageList = async (stage) =>
      (
        await ok(
          `/orders?limit=200&stage=${stage}`,
          "GET",
          undefined,
          admin,
        )
      ).items.some((item) => item.id === order.id);
    assert.equal(await stageList("pending"), true);
    assert.equal(await stageList("preparing"), false);
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    assert.equal(await stageList("pending"), false);
    assert.equal(await stageList("preparing"), true);
    const packed = await ok(
      `/orders/${order.id}/packing`,
      "PUT",
      { packed: true, version: approved.version },
      admin,
    );
    assert.equal(await stageList("preparing"), false);
    assert.equal(await stageList("delivering"), true);
    const partial = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        version: packed.version,
        effectiveAt: new Date().toISOString(),
      },
      admin,
    );
    assert.equal(partial.order.status, "PARTIALLY_RECEIVED");
    assert.equal(await stageList("delivering"), true);
    const rest = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        version: partial.order.version,
        effectiveAt: new Date().toISOString(),
      },
      admin,
    );
    assert.equal(rest.order.status, "RECEIVED");
    assert.equal(await stageList("delivering"), false);
    assert.equal(
      (
        await request(
          "/orders?limit=200&stage=unknown",
          "GET",
          undefined,
          admin,
        )
      ).status,
      400,
    );
  });

  await t.test("KPI check totals every order in the week", async () => {
    const password = "kpi-total-2026";
    const totalMember = await repo.createUser(undefined, {
      username: "kpi_total",
      name: "KPI Tổng",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password: await bcrypt.hash(password, 4),
      createdAt: time(W1, 0),
    });
    const token = (
      await ok(
        "/auth/login",
        "POST",
        { username: "kpi_total", password },
        null,
      )
    ).token;
    const kpiProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm KPI tổng",
        price: 10000,
        unitCost: 6000,
        openingStock: 30,
      },
      admin,
    );
    await ok(
      "/periods/member",
      "POST",
      {
        memberId: totalMember.id,
        periodId: W2,
        targetRevenue: 100000,
        reason: "Kiểm tra tổng đơn KPI",
      },
      admin,
    );
    const first = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: kpiProduct.id, quantity: 6 }],
        intendedPeriodId: W2,
      },
      token,
    );
    const second = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: kpiProduct.id, quantity: 6 }],
        intendedPeriodId: W2,
      },
      token,
    );
    const firstApproved = await ok(
      `/orders/${first.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const secondApproved = await ok(
      `/orders/${second.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const weekStart = +bounds(W2).start;
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      first.id,
      new Date(weekStart + 10 * 3600000).toISOString(),
    ]);
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      second.id,
      new Date(weekStart + 2 * 86400000 + 10 * 3600000).toISOString(),
    ]);
    const firstReceived = await ok(
      `/orders/${first.id}/receipts`,
      "POST",
      {
        items: [{ productId: kpiProduct.id, quantity: 6 }],
        version: firstApproved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    const secondReceived = await ok(
      `/orders/${second.id}/receipts`,
      "POST",
      {
        items: [{ productId: kpiProduct.id, quantity: 6 }],
        version: secondApproved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    const mondayStats = await ok(
      `/orders/statistics?from=${W2}&to=${W2}&createdFrom=${W2}&createdTo=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const mondayCheck = mondayStats.weeks[0].kpiChecks.find(
      (item) => item.memberId === totalMember.id,
    );
    assert.equal(mondayCheck.orders, 1);
    assert.equal(mondayCheck.amount, 60000);
    assert.equal(mondayCheck.belowKpi, true);
    const stats = await ok(
      `/orders/statistics?from=${W2}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const check = stats.weeks[0].kpiChecks.find(
      (item) => item.memberId === totalMember.id,
    );
    assert.equal(check.orders, 2);
    assert.equal(check.pendingOrders, 0);
    assert.equal(check.amount, 120000);
    assert.equal(check.targetRevenue, 100000);
    assert.equal(check.achievement, 120);
    assert.equal(check.belowKpi, false);
    assert.equal(check.orderBreakdown.length, 2);
    assert.equal(
      check.orderBreakdown.reduce((sum, order) => sum + order.amount, 0),
      120000,
    );
    assert.equal(
      (
        await request(
          `/orders/statistics?from=${W2}&to=${W2}&createdFrom=${W2}`,
          "GET",
          undefined,
          admin,
        )
      ).status,
      400,
    );
  });

  await t.test("KPI range sums weekly orders before comparing", async () => {
    const password = "range-kpi-2026";
    const rangeMember = await repo.createUser(undefined, {
      username: "range_kpi",
      name: "KPI Khoảng",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password: await bcrypt.hash(password, 4),
      createdAt: time(W1, 0),
    });
    const token = (
      await ok(
        "/auth/login",
        "POST",
        { username: "range_kpi", password },
        null,
      )
    ).token;
    const rangeProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm KPI khoảng",
        price: 10000,
        unitCost: 6000,
        openingStock: 30,
      },
      admin,
    );
    for (const periodId of [W1, W2])
      await ok(
        "/periods/member",
        "POST",
        {
          memberId: rangeMember.id,
          periodId,
          targetRevenue: 60000,
          reason: "KPI khoảng",
        },
        admin,
      );
    const low = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: rangeProduct.id, quantity: 3 }],
        intendedPeriodId: W1,
      },
      token,
    );
    const high = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: rangeProduct.id, quantity: 9 }],
        intendedPeriodId: W2,
      },
      token,
    );
    const lowApproved = await ok(
      `/orders/${low.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const highApproved = await ok(
      `/orders/${high.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      low.id,
      time(W1, 1),
    ]);
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      high.id,
      time(W2, 1),
    ]);
    const lowReceived = await ok(
      `/orders/${low.id}/receipts`,
      "POST",
      {
        items: [{ productId: rangeProduct.id, quantity: 3 }],
        version: lowApproved.version,
        effectiveAt: time(W1, 1),
      },
      admin,
    );
    const highReceived = await ok(
      `/orders/${high.id}/receipts`,
      "POST",
      {
        items: [{ productId: rangeProduct.id, quantity: 9 }],
        version: highApproved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    const stats = await ok(
      `/orders/statistics?from=${W1}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const rangeCheck = stats.kpiRangeChecks.find(
      (check) => check.memberId === rangeMember.id,
    );
    assert.equal(rangeCheck.orders, 2);
    assert.equal(rangeCheck.amount, 120000);
    assert.equal(rangeCheck.targetRevenue, 120000);
    assert.equal(rangeCheck.belowKpi, false);
    const week1 = stats.weeks
      .find((week) => week.periodId === W1)
      .kpiChecks.find((check) => check.memberId === rangeMember.id);
    const week2 = stats.weeks
      .find((week) => week.periodId === W2)
      .kpiChecks.find((check) => check.memberId === rangeMember.id);
    assert.equal(week1.amount, 30000);
    assert.equal(week1.belowKpi, true);
    assert.equal(week2.amount, 90000);
    assert.equal(week2.belowKpi, false);
  });

  await t.test("KPI ignores pending orders until approved", async () => {
    const password = "pending-kpi-2026";
    const pendingMember = await repo.createUser(undefined, {
      username: "pending_kpi",
      name: "KPI Chờ Duyệt",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password: await bcrypt.hash(password, 4),
      createdAt: time(W1, 0),
    });
    const token = (
      await ok(
        "/auth/login",
        "POST",
        { username: "pending_kpi", password },
        null,
      )
    ).token;
    const pendingProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm KPI chờ duyệt",
        price: 10000,
        unitCost: 6000,
        openingStock: 30,
      },
      admin,
    );
    await ok(
      "/periods/member",
      "POST",
      {
        memberId: pendingMember.id,
        periodId: W2,
        targetRevenue: 100000,
        reason: "KPI chờ duyệt",
      },
      admin,
    );
    const makeOrder = () =>
      ok(
        "/orders",
        "POST",
        {
          items: [{ productId: pendingProduct.id, quantity: 6 }],
          intendedPeriodId: W2,
        },
        token,
      );
    const first = await makeOrder();
    const second = await makeOrder();
    const weekStart = +bounds(W2).start;
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      first.id,
      new Date(weekStart + 10 * 3600000).toISOString(),
    ]);
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      second.id,
      new Date(weekStart + 2 * 86400000 + 10 * 3600000).toISOString(),
    ]);
    const statsFor = async () => {
      const data = await ok(
        `/orders/statistics?from=${W2}&to=${W2}`,
        "GET",
        undefined,
        admin,
      );
      return data.kpiRangeChecks.find(
        (check) => check.memberId === pendingMember.id,
      );
    };
    let check = await statsFor();
    assert.equal(check.orders, 0);
    assert.equal(check.pendingOrders, 2);
    assert.equal(check.amount, 0);
    assert.equal(check.belowKpi, true);
    const firstApproved = await ok(
      `/orders/${first.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    check = await statsFor();
    assert.equal(check.orders, 1);
    assert.equal(check.pendingOrders, 1);
    assert.equal(check.amount, 0);
    assert.equal(check.belowKpi, true);
    const firstReceived = await ok(
      `/orders/${first.id}/receipts`,
      "POST",
      {
        items: [{ productId: pendingProduct.id, quantity: 6 }],
        version: firstApproved.version,
        effectiveAt: new Date().toISOString(),
      },
      admin,
    );
    check = await statsFor();
    assert.equal(check.orders, 1);
    assert.equal(check.pendingOrders, 1);
    assert.equal(check.amount, 60000);
    assert.equal(check.belowKpi, true);
    const secondApproved = await ok(
      `/orders/${second.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const secondReceived = await ok(
      `/orders/${second.id}/receipts`,
      "POST",
      {
        items: [{ productId: pendingProduct.id, quantity: 6 }],
        version: secondApproved.version,
        effectiveAt: new Date().toISOString(),
      },
      admin,
    );
    check = await statsFor();
    assert.equal(check.orders, 2);
    assert.equal(check.pendingOrders, 0);
    assert.equal(check.amount, 120000);
    assert.equal(check.belowKpi, false);
  });

  await t.test("KPI groups Saturday orders into the upcoming order week", async () => {
    const password = "sat-kpi-2026";
    const satMember = await repo.createUser(undefined, {
      username: "sat_kpi",
      name: "KPI Thứ Bảy",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password: await bcrypt.hash(password, 4),
      createdAt: time(W1, 0),
    });
    const token = (
      await ok(
        "/auth/login",
        "POST",
        { username: "sat_kpi", password },
        null,
      )
    ).token;
    const satProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm KPI thứ Bảy",
        price: 10000,
        unitCost: 6000,
        openingStock: 30,
      },
      admin,
    );
    await ok(
      "/periods/member",
      "POST",
      {
        memberId: satMember.id,
        periodId: W2,
        targetRevenue: 100000,
        reason: "KPI thứ Bảy",
      },
      admin,
    );
    const saturday = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: satProduct.id, quantity: 10 }],
        intendedPeriodId: W1,
      },
      token,
    );
    const monday = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: satProduct.id, quantity: 9 }],
        intendedPeriodId: W2,
      },
      token,
    );
    const weekStart = +bounds(W2).start;
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      saturday.id,
      new Date(weekStart - 2 * 86400000 + 15 * 3600000 + 49 * 60000).toISOString(),
    ]);
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      monday.id,
      new Date(weekStart + 10 * 3600000).toISOString(),
    ]);
    const satApproved = await ok(
      `/orders/${saturday.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const monApproved = await ok(
      `/orders/${monday.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const stats = await ok(
      `/orders/statistics?from=${W2}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const week2 = stats.weeks.find((week) => week.periodId === W2);
    assert.equal(
      week2.notOrderedMembers.some(
        (member) => member.memberId === satMember.id,
      ),
      false,
    );
    assert.equal(
      week2.products.find(
        (product) => product.productId === satProduct.id,
      ).quantity,
      19,
    );
    const satReceived = await ok(
      `/orders/${saturday.id}/receipts`,
      "POST",
      {
        items: [{ productId: satProduct.id, quantity: 10 }],
        version: satApproved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    const monReceived = await ok(
      `/orders/${monday.id}/receipts`,
      "POST",
      {
        items: [{ productId: satProduct.id, quantity: 9 }],
        version: monApproved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    const statsAfterReceipt = await ok(
      `/orders/statistics?from=${W2}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const check = statsAfterReceipt.kpiRangeChecks.find(
      (item) => item.memberId === satMember.id,
    );
    assert.equal(check.orders, 2);
    assert.equal(check.amount, 190000);
    assert.equal(check.targetRevenue, 100000);
    assert.equal(check.belowKpi, false);
    const outside = await ok(
      `/orders/statistics?from=${W1}&to=${W1}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      outside.kpiRangeChecks.some((item) => item.memberId === satMember.id),
      false,
    );
  });

  await t.test("account deletion blocks login and keeps referenced history", async () => {
    const empty = await ok(
      "/users",
      "POST",
      {
        username: "delete_empty",
        name: "Tài khoản trống",
        role: "DISTRIBUTOR",
        group: "",
        password: "delete-empty-2026",
      },
      admin,
    );
    const emptyDelete = await ok(
      `/users/${empty.id}`,
      "DELETE",
      { reason: "Tài khoản tạo thử" },
      admin,
    );
    assert.equal(emptyDelete.mode, "HARD");
    assert.equal(
      (
        await request(
          "/auth/login",
          "POST",
          { username: "delete_empty", password: "delete-empty-2026" },
          null,
        )
      ).status,
      401,
    );
    let users = await ok("/users?limit=200", "GET", undefined, admin);
    assert.equal(users.items.some((item) => item.id === empty.id), false);
    const reused = await ok(
      "/users",
      "POST",
      {
        username: "delete_empty",
        name: "Tài khoản dùng lại tên",
        role: "DISTRIBUTOR",
        group: "",
        password: "reuse-empty-2026",
      },
      admin,
    );
    assert.notEqual(reused.id, empty.id);
    await ok(
      `/users/${reused.id}`,
      "DELETE",
      { reason: "Dọn tài khoản thử" },
      admin,
    );

    const historyUser = await ok(
      "/users",
      "POST",
      {
        username: "delete_history",
        name: "Tài khoản có lịch sử",
        role: "DISTRIBUTOR",
        group: "",
        password: "delete-history-2026",
      },
      admin,
    );
    const historyToken = (
      await ok(
        "/auth/login",
        "POST",
        { username: "delete_history", password: "delete-history-2026" },
        null,
      )
    ).token;
    const historyOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        intendedPeriodId: W2,
      },
      historyToken,
    );
    const archived = await ok(
      `/users/${historyUser.id}`,
      "DELETE",
      { reason: "Nhân viên đã nghỉ" },
      admin,
    );
    assert.equal(archived.mode, "ARCHIVED");
    assert.ok(archived.retainedRecords >= 1);
    assert.equal(
      (await request("/auth/me", "GET", undefined, historyToken)).status,
      401,
    );
    users = await ok("/users?limit=200", "GET", undefined, admin);
    assert.equal(users.items.some((item) => item.id === historyUser.id), false);
    await query("UPDATE users SET deleted_at = $2 WHERE id = $1", [
      historyUser.id,
      time(W1, 0),
    ]);
    const analytics = await ok(
      `/analytics/weekly?from=${W2}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      analytics.rows.some((item) => item.memberId === historyUser.id),
      false,
    );
    const current = (await ok("/orders?limit=200", "GET", undefined, admin))
      .items.find((item) => item.id === historyOrder.id);
    await ok(
      `/orders/${historyOrder.id}/status`,
      "PUT",
      { status: "CANCELLED", version: current.version },
      admin,
    );
    const self = await ok("/auth/me", "GET", undefined, admin);
    assert.equal(
      (
        await request(
          `/users/${self.id}`,
          "DELETE",
          { reason: "Tự xóa" },
          admin,
        )
      ).status,
      409,
    );
  });

await t.test("admin accounts stay outside team groups", async () => {
    const created = await ok(
      "/users",
      "POST",
      {
        username: "admin_group_fixture",
        name: "Chủ cửa hàng thử",
        role: "ADMIN",
        group: "Tài Chính",
        password: "admin-group-2026",
      },
      admin,
    );
    assert.equal(created.role, "ADMIN");
    assert.equal(created.group, "");

    await query("UPDATE users SET group_name = $2 WHERE id = $1", [
      created.id,
      "Hậu Cần",
    ]);
    const updated = await ok(
      `/users/${created.id}`,
      "PUT",
      { name: "Chủ cửa hàng đã sửa" },
      admin,
    );
    assert.equal(updated.group, "");
    const listed = (
      await ok("/users?limit=200", "GET", undefined, admin)
    ).items.find((item) => item.id === created.id);
    assert.equal(listed.group, "");

    const deleted = await ok(
      `/users/${created.id}`,
      "DELETE",
      { reason: "Dọn tài khoản thử" },
      admin,
    );
    assert.equal(deleted.mode, "HARD");
  });

await t.test("tasks can assign one or many store owners", async () => {
      const me = await ok("/auth/me", "GET", undefined, admin);
      const alice = await ok("/auth/me", "GET", undefined, member);
      const owner = await ok(
        "/users",
      "POST",
        {
          username: "task_owner_fixture",
          name: "Chủ cửa hàng phụ trách",
          role: "ADMIN",
          group: "",
          password: "task-owner-2026",
        },
        admin,
      );
      const task = await ok(
        "/tasks",
        "POST",
        {
          title: "Đối soát nhiều chủ cửa hàng",
          assigneeIds: [me.id, owner.id],
        },
        admin,
      );
      assert.deepEqual(
        task.assignees.map((assignee) => assignee.id).sort(),
        [me.id, owner.id].sort(),
      );
      const listed = (
        await ok("/tasks?limit=200", "GET", undefined, admin)
      ).items.find((item) => item.id === task.id);
      assert.equal(listed.assignees.length, 2);

      const updated = await ok(
        `/tasks/${task.id}`,
        "PUT",
        { assigneeIds: [owner.id] },
        admin,
    );
      assert.deepEqual(
        updated.assignees.map((assignee) => assignee.id),
        [owner.id],
      );
      const cleared = await ok(
        `/tasks/${task.id}`,
        "PUT",
        { assigneeIds: [] },
        admin,
      );
      assert.deepEqual(cleared.assignees, []);
      assert.equal(
        (
          await request(
            `/tasks/${task.id}`,
            "PUT",
            { assigneeIds: [alice.id] },
            admin,
          )
        ).status,
        400,
      );
      await ok(`/tasks/${task.id}`, "PUT", { assigneeIds: [owner.id] }, admin);
      const archived = await ok(
        `/users/${owner.id}`,
        "DELETE",
        { reason: "Chủ cửa hàng đã nghỉ" },
        admin,
      );
      assert.equal(archived.mode, "ARCHIVED");
      const retained = (
        await ok("/tasks?limit=200", "GET", undefined, admin)
      ).items.find((item) => item.id === task.id);
      assert.equal(retained.assignees[0].name, "Chủ cửa hàng phụ trách");
    });

  await t.test("period close and reopen", async () => {
    const closed = await ok(
      "/periods/close",
      "POST",
      { periodId: W2, reason: "Chốt tuần" },
      admin,
    );
    assert.equal(closed.status, "CLOSED");
    const analytics = await ok(
      `/analytics/weekly?from=${W2}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      analytics.rows.find((r) => r.memberName === "Alice").periodStatus,
      "CLOSED",
    );
    const reopened = await ok(
      "/periods/reopen",
      "POST",
      { periodId: W2, reason: "Mở lại" },
      admin,
    );
    assert.equal(reopened.status, "OPEN");
    assert.ok(
      [404, 410].includes(
        (await request("/periods/complete", "POST", { periodId: W2 }, member))
          .status,
      ),
    );
  });

  await t.test("global weekly KPI phase, override and frozen snapshot", async () => {
    const alice = (await ok("/auth/me", "GET", undefined, member)).id;
    assert.equal(
      (
        await request(
          "/kpi/phases",
          "POST",
          { startPeriod: W1, endPeriod: W2, weeklyTarget: 200000, reason: "KPI chung" },
          member,
        )
      ).status,
      403,
    );
    const phase = await ok(
      "/kpi/phases",
      "POST",
      { startPeriod: W1, endPeriod: W2, weeklyTarget: 200000, reason: "KPI chung" },
      admin,
    );
    assert.equal(phase.weeklyTarget, 200000);
    assert.equal(
      (
        await request(
          "/kpi/phases",
          "POST",
          { startPeriod: W2, endPeriod: W2, weeklyTarget: 300000, reason: "Chồng lấn" },
          admin,
        )
      ).status,
      409,
    );
    const overview = await ok(`/kpi?from=${W1}&to=${W2}`, "GET", undefined, member);
    assert.equal(overview.phases.length, 1);
    assert.equal(overview.phases[0].weeklyTarget, 200000);

    let analytics = await ok(
      `/analytics/weekly?from=${W1}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    const find = (name, week) =>
      analytics.rows.find((r) => r.memberName === name && r.periodId === week);
    assert.equal(find("Alice", W2).targetRevenue, 50000);
    assert.equal(find("Alice", W2).targetSource, "MEMBER");
    assert.equal(find("Alice", W1).targetRevenue, 200000);
    assert.equal(find("Alice", W1).targetSource, "GLOBAL");
    assert.equal(find("Alice", W1).globalTargetRevenue, 200000);

    await ok(
      "/periods/member",
      "POST",
      {
        memberId: alice,
        periodId: W1,
        extensionUntil: new Date(Date.now() + 60000).toISOString(),
        reason: "Gia hạn chốt KPI",
      },
      admin,
    );
    await ok(
      `/kpi/phases/${phase.id}`,
      "PATCH",
      { version: 0, weeklyTarget: 300000, reason: "Tăng KPI" },
      admin,
    );

    analytics = await ok(
      `/analytics/weekly?from=${W1}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(find("Alice", W1).targetRevenue, 300000);
    assert.equal(find("Alice", W2).targetRevenue, 50000);
    const after = await ok(`/kpi?from=${W1}&to=${W2}`, "GET", undefined, admin);
    assert.equal(after.phases[0].weeklyTarget, 300000);
    assert.equal(after.phases[0].revision, 1);
  });

  await t.test("fundraising leaderboard is visible to members by week and phase", async () => {
    const phase = await ok(
      `/analytics/fundraising?from=${W1}&to=${W2}`,
      "GET",
      undefined,
      member,
    );
    const aliceMember = phase.members.find(
      (item) => item.memberName === "Alice",
    );
    assert.ok(aliceMember);
    assert.equal(aliceMember.revenue, 100000);
    assert.equal(aliceMember.group, "Tài Chính");
    assert.equal(aliceMember.activeWeeks, 1);
    assert.equal(aliceMember.eligibleWeeks, 2);
    assert.equal("contribution" in aliceMember, false);
    assert.equal("contribution" in phase.totals, false);
    const group = phase.groups.find((item) => item.group === "Tài Chính");
    assert.ok(group);
    assert.ok(group.revenue >= 100000);
    assert.equal("contribution" in group, false);
    const week2 = phase.weeks.find((item) => item.periodId === W2);
    assert.ok(week2.totals.revenue >= 100000);
    assert.equal("contribution" in week2.totals, false);
    assert.ok(week2.groups.every((item) => !("contribution" in item)));
    const adminPhase = await ok(
      `/analytics/fundraising?from=${W1}&to=${W2}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal("contribution" in adminPhase.totals, true);
    assert.ok(adminPhase.members.every((item) => "contribution" in item));
    const memberWeekly = await ok(
      `/analytics/weekly?from=${W1}&to=${W2}`,
      "GET",
      undefined,
      member,
    );
    assert.equal("contribution" in memberWeekly.totals, false);
    assert.ok(
      memberWeekly.rows.every(
        (row) =>
          !("contribution" in row) &&
          !("grossProfit" in row) &&
          !("cogs" in row),
      ),
    );

    const weekly = await ok(
      `/analytics/fundraising?from=${W2}&to=${W2}`,
      "GET",
      undefined,
      member,
    );
    assert.equal(weekly.weeks.length, 1);
    assert.ok(weekly.totals.revenue >= 100000);
    assert.equal(
      weekly.members.find((item) => item.memberName === "Alice").revenue,
      100000,
    );
    assert.equal(
      weekly.members.some((item) => item.memberName === "Bob"),
      false,
    );
    assert.equal(weekly.provisional, true);
  });

await t.test(
      "public fundraising leaderboard is read-only without a session",
      async () => {
        const anonymous = await request(
          `/public/fundraising?from=${W1}&to=${W2}`,
          "GET",
          undefined,
          null,
        );
        assert.equal(anonymous.status, 200);
        assert.ok(anonymous.data.totals.revenue >= 100000);
        assert.equal("contribution" in anonymous.data.totals, false);
        assert.ok(
          anonymous.data.members.every((item) => !("contribution" in item)),
        );
        assert.ok(
          anonymous.data.groups.every((item) => !("contribution" in item)),
        );
        assert.ok(
          anonymous.data.weeks.every(
            (week) =>
              !("contribution" in week.totals) &&
              week.groups.every((item) => !("contribution" in item)),
          ),
        );
        assert.equal(
          anonymous.data.members.find(
            (item) => item.memberName === "Alice",
          ).revenue,
          100000,
        );
        assert.equal(
          (
            await request(
              `/analytics/fundraising?from=${W1}&to=${W2}`,
              "GET",
              undefined,
              null,
            )
          ).status,
          401,
        );
      },
    );

  await t.test("cash statements deduplicate references", async () => {
    const tag = await ok(
      "/tags",
      "POST",
      { name: "Quỹ", color: "blue" },
      admin,
    );
    const statement = {
      transactionDate: new Date(Date.now() - 60000).toISOString(),
      type: "IN",
      amount: 20000,
      partnerName: "Nhà cung cấp",
      description: "Thu",
      reference: "REF-2026-001",
      tags: [tag.id],
    };
    await ok("/statements", "POST", statement, admin);
    assert.equal(
      (await request("/statements", "POST", statement, admin)).status,
      409,
    );
    const summary = await ok("/cash/summary", "GET", undefined, admin);
    assert.equal(summary.cashIn, 20000);
    assert.equal(summary.netCashFlow, 20000);
  });

  await t.test("cash statements generate references when omitted", async () => {
    const statement = await ok(
      "/statements",
      "POST",
      {
        transactionDate: new Date(Date.now() - 60000).toISOString(),
        type: "OUT",
        amount: 5000,
        partnerName: "Điện",
        description: "Tiền điện",
        tags: [],
      },
      admin,
    );
    assert.match(statement.reference, /^GD-\d{8}-[A-F0-9]{8}$/);
    const second = await ok(
      "/statements",
      "POST",
      {
        transactionDate: new Date(Date.now() - 60000).toISOString(),
        type: "OUT",
        amount: 6000,
        partnerName: "Nước",
        description: "Tiền nước",
        tags: [],
      },
      admin,
    );
    assert.notEqual(second.reference, statement.reference);
  });

  await t.test("cash tags can be renamed, archived and restored", async () => {
    const tag = await ok(
      "/tags",
      "POST",
      { name: "Quỹ tạm", color: "green" },
      admin,
    );
    const renamed = await ok(
      `/tags/${tag.id}`,
      "PUT",
      { name: "Quỹ dự phòng" },
      admin,
    );
    assert.equal(renamed.name, "Quỹ dự phòng");
    const archived = await ok(
      `/tags/${tag.id}`,
      "PUT",
      { active: false },
      admin,
    );
    assert.equal(archived.active, false);
    const activeList = await ok("/tags?limit=200", "GET", undefined, admin);
    assert.equal(
      activeList.items.some((item) => item.id === tag.id),
      false,
    );
    const allList = await ok(
      "/tags?limit=200&includeInactive=true",
      "GET",
      undefined,
      admin,
    );
    const archivedTag = allList.items.find((item) => item.id === tag.id);
    assert.equal(archivedTag.name, "Quỹ dự phòng");
    assert.equal(archivedTag.active, false);
    const restored = await ok(
      `/tags/${tag.id}`,
      "PUT",
      { active: true },
      admin,
    );
    assert.equal(restored.active, true);
  });

  await t.test("cleanup utility is dry-run by default", async () => {
    const output = execFileSync(
      process.execPath,
      [
        "scripts/cleanup-before.js",
        "--before=2099-01-01",
        "--scope=operational",
      ],
      {
        cwd: path.join(__dirname, ".."),
        env: { ...process.env, DATABASE_URL: TEST },
        encoding: "utf8",
      },
    );
    const report = JSON.parse(output);
    assert.equal(report.event, "cleanup-before");
    assert.equal(report.dryRun, true);
    assert.ok(report.before.statements.total >= 1);
  });

  await t.test("username uniqueness and migration status", async () => {
    assert.equal(
      (
        await request(
          "/users",
          "POST",
          {
            username: "alice",
            name: "Alice 2",
            role: "DISTRIBUTOR",
            password: "another-password-2026",
          },
          admin,
        )
      ).status,
      409,
    );
    const migration = await ok("/migration/status", "GET", undefined, admin);
    assert.deepEqual(migration, { products: 0, orders: 0, reports: 0 });
  });

  await t.test("orders with receipts are archived, not destroyed", async () => {
    const stocked = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm đơn có nhận",
        price: 2000,
        unitCost: 1000,
        openingStock: 5,
      },
      admin,
    );
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: stocked.id, quantity: 2 }],
        intendedPeriodId: W2,
      },
      member,
    );
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const received = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: stocked.id, quantity: 1 }],
        version: approved.version,
        effectiveAt: time(W2, 3),
      },
      admin,
    );
    const cancelled = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "CANCELLED", version: received.order.version },
      member,
    );
    assert.equal(cancelled.status, "CANCELLED");
    const archived = await ok(
      `/orders/${order.id}`,
      "DELETE",
      { reason: "Đơn cũ có phát sinh nhận hàng" },
      admin,
    );
    assert.equal(archived.mode, "ARCHIVED");
    assert.ok(archived.order.deletedAt);
    const receipts = await ok(
      `/orders/${order.id}/receipts`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(receipts.items.length, 1);
    const listed = await ok("/orders?limit=200", "GET", undefined, admin);
    assert.equal(listed.items.some((item) => item.id === order.id), false);
    const archivedList = await ok(
      "/orders/archived?limit=200",
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      archivedList.items.some((item) => item.id === order.id),
      true,
    );
    const restored = await ok(
      `/orders/${order.id}/restore`,
      "POST",
      { reason: "Đối soát xong" },
      admin,
    );
    assert.equal(restored.order.deletedAt, null);
    const afterRestore = await ok(
      `/orders/${order.id}/receipts`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(afterRestore.items.length, 1);
  });

  await t.test("order packing and name-grouped active order list", async () => {
    const groupedProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm đóng gói kiểm chứng",
        price: 1500,
        unitCost: 900,
        openingStock: 10,
      },
      admin,
    );
    const bobToken = (
      await ok(
        "/auth/login",
        "POST",
        { username: "bob", password: "fixture-password-2026" },
        null,
      )
    ).token;
    const aliceOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: groupedProduct.id, quantity: 2 }],
        intendedPeriodId: currentWeek,
      },
      member,
    );
    const bobOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: groupedProduct.id, quantity: 1 }],
        intendedPeriodId: currentWeek,
      },
      bobToken,
    );
    assert.equal(
      (
        await request(
          `/orders/${aliceOrder.id}/packing`,
          "PUT",
          { packed: true, version: 0 },
          member,
        )
      ).status,
      403,
    );
    const aliceApproved = await ok(
      `/orders/${aliceOrder.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const bobApproved = await ok(
      `/orders/${bobOrder.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    assert.equal(bobApproved.status, "APPROVED");

    const packed = await ok(
      `/orders/${aliceOrder.id}/packing`,
      "PUT",
      { packed: true, version: aliceApproved.version },
      admin,
    );
    assert.ok(packed.packedAt);
    assert.equal(packed.packedBy, (await ok("/auth/me", "GET", undefined, admin)).id);
    assert.equal(packed.version, aliceApproved.version + 1);

    const detail = await ok(
      `/orders/${aliceOrder.id}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(detail.id, aliceOrder.id);
    assert.equal(detail.packedAt, packed.packedAt);
    assert.equal(
      (await ok(`/orders/${aliceOrder.id}`, "GET", undefined, member)).packedAt,
      packed.packedAt,
    );
    assert.equal(
      (
        await request(
          `/orders/${aliceOrder.id}`,
          "GET",
          undefined,
          bobToken,
        )
      ).status,
      403,
    );

    const list = await ok("/orders?limit=200", "GET", undefined, admin);
    const seen = new Set();
    let previous = null;
    for (const item of list.items) {
      if (item.memberId === previous) continue;
      assert.equal(
        seen.has(item.memberId),
        false,
        `Đơn của ${item.memberName} không nằm liền nhau`,
      );
      if (previous) seen.add(previous);
      previous = item.memberId;
    }
    const listedAlice = list.items.find((item) => item.id === aliceOrder.id);
    assert.equal(listedAlice.packedAt, packed.packedAt);

    const unpacked = await ok(
      `/orders/${aliceOrder.id}/packing`,
      "PUT",
      { packed: false, version: packed.version },
      admin,
    );
    assert.equal(unpacked.packedAt, null);
    assert.equal(unpacked.packedBy, null);

    const pendingOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: groupedProduct.id, quantity: 1 }],
        intendedPeriodId: currentWeek,
      },
      member,
    );
    assert.equal(
      (
        await request(
          `/orders/${pendingOrder.id}/packing`,
          "PUT",
          { packed: true, version: 0 },
          admin,
        )
      ).status,
      409,
    );
  });

  await t.test("configured order weeks drive order selection and all projections", async () => {
    const plusDays = (iso, days) =>
      new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000)
        .toISOString()
        .slice(0, 10);
    const weekStart = currentWeek;
    const nextStart = plusDays(weekStart, 7);
    const afterNextStart = plusDays(weekStart, 14);
    const memberView = await ok("/order-weeks", "GET", undefined, member);
    assert.deepEqual(memberView.items, []);
    assert.equal(
      (
        await request(
          "/order-weeks",
          "POST",
          {
            weekNumber: 1,
            startDate: weekStart,
            endDate: plusDays(weekStart, 6),
          },
          member,
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await request(
          "/order-weeks",
          "POST",
          {
            weekNumber: 1,
            startDate: plusDays(weekStart, 1),
            endDate: plusDays(weekStart, 7),
          },
          admin,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          "/order-weeks",
          "POST",
          {
            weekNumber: 1,
            startDate: weekStart,
            endDate: plusDays(weekStart, 5),
          },
          admin,
        )
      ).status,
      400,
    );
    const week1 = await ok(
      "/order-weeks",
      "POST",
      {
        weekNumber: 1,
        startDate: weekStart,
        endDate: plusDays(weekStart, 6),
      },
      admin,
    );
    assert.equal(week1.weekNumber, 1);
    assert.equal(week1.startDate, weekStart);
    assert.equal(week1.endDate, plusDays(weekStart, 6));
    const week2 = await ok(
      "/order-weeks",
      "POST",
      {
        weekNumber: 2,
        startDate: nextStart,
        endDate: plusDays(nextStart, 6),
      },
      admin,
    );
    assert.equal(
      (
        await request(
          "/order-weeks",
          "POST",
          {
            weekNumber: 0,
            startDate: afterNextStart,
            endDate: plusDays(afterNextStart, 6),
          },
          admin,
        )
      ).status,
      400,
    );
    assert.equal(
      (
        await request(
          "/order-weeks",
          "POST",
          {
            weekNumber: 1,
            startDate: afterNextStart,
            endDate: plusDays(afterNextStart, 6),
          },
          admin,
        )
      ).status,
      409,
    );
    // Week numbers must follow chronological start dates.
    assert.equal(
      (
        await request(
          "/order-weeks",
          "POST",
          {
            weekNumber: 1,
            startDate: afterNextStart,
            endDate: plusDays(afterNextStart, 6),
          },
          admin,
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await request(
          "/order-weeks",
          "POST",
          {
            weekNumber: 3,
            startDate: weekStart,
            endDate: plusDays(weekStart, 6),
          },
          admin,
        )
      ).status,
      409,
    );
    const disposable = await ok(
      "/order-weeks",
      "POST",
      {
        weekNumber: 3,
        startDate: afterNextStart,
        endDate: plusDays(afterNextStart, 6),
      },
      admin,
    );
    const updatedDisposable = await ok(
      `/order-weeks/${disposable.id}`,
      "PATCH",
      {
        version: disposable.revision,
        weekNumber: 4,
        startDate: plusDays(weekStart, 21),
        endDate: plusDays(weekStart, 27),
      },
      admin,
    );
    assert.equal(updatedDisposable.weekNumber, 4);
    assert.equal(updatedDisposable.revision, 1);
    assert.equal(
      (
        await request(
          `/order-weeks/${disposable.id}`,
          "PATCH",
          { version: 0, weekNumber: 5 },
          admin,
        )
      ).status,
      409,
    );
    await ok(
      `/order-weeks/${disposable.id}`,
      "DELETE",
      { version: updatedDisposable.revision },
      admin,
    );

    const password = "week-config-2026";
    const weekMember = await repo.createUser(undefined, {
      username: "week_config_member",
      name: "Thành viên chọn tuần",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password: await bcrypt.hash(password, 4),
      createdAt: time(weekStart, 0),
    });
    const token = (
      await ok(
        "/auth/login",
        "POST",
        { username: "week_config_member", password },
        null,
      )
    ).token;
    const weekProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm tuần cấu hình",
        price: 10000,
        unitCost: 6000,
        openingStock: 30,
      },
      admin,
    );
    await ok(
      "/periods/member",
      "POST",
      {
        memberId: weekMember.id,
        periodId: weekStart,
        targetRevenue: 100000,
        reason: "KPI tuần cấu hình",
      },
      admin,
    );
    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: weekProduct.id, quantity: 10 }],
        orderWeekId: week1.id,
      },
      token,
    );
    assert.equal(order.orderWeekId, week1.id);
    assert.equal(order.orderWeekNumber, 1);
    assert.equal(order.orderWeekStart, weekStart);
    assert.equal(order.orderWeekEnd, plusDays(weekStart, 6));
    assert.equal(order.intendedPeriodId, weekStart);
    // Simulate Saturday placement before the chosen week: explicit week wins.
    const saturday = new Date(+bounds(weekStart).start - 2 * 86400000 + 9 * 3600000);
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      order.id,
      saturday.toISOString(),
    ]);
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    assert.equal(
      (
        await request(
          "/orders",
          "POST",
          {
            items: [{ productId: weekProduct.id, quantity: 1 }],
            orderWeekId: week2.id,
          },
          admin,
        )
      ).status,
      403,
    );
    const listedByWeek = await ok(
      `/orders?limit=200&orderWeekFrom=${weekStart}&orderWeekTo=${weekStart}`,
      "GET",
      undefined,
      admin,
    );
    const listed = listedByWeek.items.find((item) => item.id === order.id);
    assert.ok(listed);
    assert.equal(listed.orderWeekNumber, 1);
    const listedNext = await ok(
      `/orders?limit=200&orderWeekFrom=${nextStart}&orderWeekTo=${nextStart}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      listedNext.items.some((item) => item.id === order.id),
      false,
    );
    const stats = await ok(
      `/orders/statistics?from=${weekStart}&to=${weekStart}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(stats.weeks[0].weekNumber, 1);
    assert.equal(stats.weeks[0].weekStartDate, weekStart);
    assert.equal(stats.weeks[0].weekEndDate, plusDays(weekStart, 6));
    assert.equal(
      stats.weeks[0].products.find(
        (item) => item.productId === weekProduct.id,
      ).quantity,
      10,
    );
    const kpiCheck = stats.kpiRangeChecks.find(
      (item) => item.memberId === weekMember.id,
    );
    assert.equal(kpiCheck.amount, 0);
    assert.equal(kpiCheck.belowKpi, true);
    const weekReceived = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: weekProduct.id, quantity: 10 }],
        version: approved.version,
        effectiveAt: time(weekStart, 1),
      },
      admin,
    );
    const statsAfterReceipt = await ok(
      `/orders/statistics?from=${weekStart}&to=${weekStart}`,
      "GET",
      undefined,
      admin,
    );
    const kpiCheckAfter = statsAfterReceipt.kpiRangeChecks.find(
      (item) => item.memberId === weekMember.id,
    );
    assert.equal(kpiCheckAfter.amount, 100000);
    assert.equal(kpiCheckAfter.belowKpi, false);
    assert.equal(kpiCheckAfter.orderBreakdown[0].weekNumber, 1);
    const fundraising = await ok(
      `/analytics/fundraising?from=${weekStart}&to=${weekStart}`,
      "GET",
      undefined,
      member,
    );
    assert.equal(fundraising.weeks[0].weekNumber, 1);
    assert.equal(
      fundraising.orderWeeks.some((item) => item.id === week1.id),
      true,
    );
    assert.equal(
      fundraising.members.find((item) => item.memberId === weekMember.id)
        .kpiAmount,
      100000,
    );
    const weekMemberRow = fundraising.weeks[0].members.find(
      (item) => item.memberId === weekMember.id,
    );
    assert.equal(weekMemberRow.revenue, 100000);
    assert.equal(weekMemberRow.orderCount, 1);
    const nextWeekOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: weekProduct.id, quantity: 3 }],
        orderWeekId: week2.id,
      },
      token,
    );
    const nextApproved = await ok(
      `/orders/${nextWeekOrder.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    // Approved in the current week, but revenue follows the chosen week 2.
    await ok(
      `/orders/${nextWeekOrder.id}/receipts`,
      "POST",
      {
        items: [{ productId: weekProduct.id, quantity: 3 }],
        version: nextApproved.version,
        effectiveAt: time(weekStart, 1),
      },
      admin,
    );
    const nextWeek = await ok(
      `/analytics/fundraising?from=${nextStart}&to=${nextStart}`,
      "GET",
      undefined,
      token,
    );
    const nextMemberRow = nextWeek.weeks[0].members.find(
      (item) => item.memberId === weekMember.id,
    );
    assert.equal(nextMemberRow.revenue, 30000);
    assert.equal(nextMemberRow.orderCount, 1);
    const myOrders = await ok(
      `/analytics/fundraising/member-orders?memberId=${weekMember.id}&from=${weekStart}&to=${weekStart}`,
      "GET",
      undefined,
      token,
    );
    assert.equal(myOrders.totals.revenue, 100000);
    assert.equal(myOrders.totals.orderCount, 1);
    assert.equal(myOrders.orders.length, 1);
    assert.equal(myOrders.orders[0].revenue, 100000);
    assert.equal(myOrders.orders[0].items[0].productName, "Sản phẩm tuần cấu hình");
    assert.equal(myOrders.orders[0].items[0].receivedQuantity, 10);
    assert.equal("contribution" in myOrders.orders[0], false);
    assert.equal(
      (
        await request(
          `/analytics/fundraising/member-orders?memberId=${weekMember.id}&from=${weekStart}&to=${weekStart}`,
          "GET",
          undefined,
          member,
        )
      ).status,
      403,
    );
    const pending = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: weekProduct.id, quantity: 1 }],
        orderWeekId: week1.id,
      },
      token,
    );
    const amended = await ok(
      `/orders/${pending.id}`,
      "PUT",
      {
        items: [{ productId: weekProduct.id, quantity: 2 }],
        orderWeekId: week2.id,
        version: pending.version,
      },
      token,
    );
    assert.equal(amended.orderWeekNumber, 2);
    assert.equal(amended.orderWeekStart, nextStart);
    assert.equal(amended.intendedPeriodId, nextStart);
    await ok(
      `/orders/${pending.id}/status`,
      "PUT",
      { status: "CANCELLED", version: amended.version },
      token,
    );
    assert.equal(
      (
        await request(
          `/order-weeks/${week1.id}`,
          "DELETE",
          { version: week1.revision },
          admin,
        )
      ).status,
      409,
    );
    assert.equal(weekReceived.order.status, "RECEIVED");
  });

  await t.test("locked order weeks reject new orders and members can include received history", async () => {
    const weeks = await ok("/order-weeks", "GET", undefined, admin);
    const targetWeek = weeks.items.find((week) => !week.locked);
    assert.ok(targetWeek);
    assert.equal(
      (
        await request(
          `/order-weeks/${targetWeek.id}/lock`,
          "POST",
          { locked: true, version: targetWeek.revision },
          member,
        )
      ).status,
      403,
    );
    const locked = await ok(
      `/order-weeks/${targetWeek.id}/lock`,
      "POST",
      { locked: true, version: targetWeek.revision },
      admin,
    );
    assert.equal(locked.locked, true);
    assert.equal(locked.revision, targetWeek.revision + 1);
    assert.equal(
      (
        await request(
          `/order-weeks/${targetWeek.id}/lock`,
          "POST",
          { locked: false, version: 0 },
          admin,
        )
      ).status,
      409,
    );
    const lockProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm khóa tuần",
        price: 5000,
        unitCost: 3000,
        openingStock: 5,
      },
      admin,
    );
    const blocked = await request(
      "/orders",
      "POST",
      {
        items: [{ productId: lockProduct.id, quantity: 1 }],
        orderWeekId: targetWeek.id,
      },
      member,
    );
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, "ORDER_WEEK_LOCKED");
    const unlocked = await ok(
      `/order-weeks/${targetWeek.id}/lock`,
      "POST",
      { locked: false, version: locked.revision },
      admin,
    );
    assert.equal(unlocked.locked, false);
    const historyOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: lockProduct.id, quantity: 1 }],
        orderWeekId: targetWeek.id,
      },
      member,
    );
    const historyApproved = await ok(
      `/orders/${historyOrder.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    const historyReceived = await ok(
      `/orders/${historyOrder.id}/receipts`,
      "POST",
      {
        items: [{ productId: lockProduct.id, quantity: 1 }],
        version: historyApproved.version,
        effectiveAt: new Date().toISOString(),
      },
      admin,
    );
    assert.equal(historyReceived.order.status, "RECEIVED");
    const active = await ok("/orders?limit=200", "GET", undefined, member);
    assert.equal(active.items.some((item) => item.id === historyOrder.id), false);
    const history = await ok(
      "/orders?limit=200&includeReceived=true",
      "GET",
      undefined,
      member,
    );
    const listedHistory = history.items.find(
      (item) => item.id === historyOrder.id,
    );
    assert.ok(listedHistory);
    assert.equal(listedHistory.status, "RECEIVED");
  });

  await t.test("ended order weeks auto-lock, reopen with logged lock/unlock and order changes", async () => {
    const plusDays = (iso, days) =>
      new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000)
        .toISOString()
        .slice(0, 10);
    const oldId = randomUUID().replace(/-/g, "").slice(0, 24);
    const oldStart = plusDays(currentWeek, -7);
    const oldEnd = plusDays(currentWeek, -1);
    await query(
      `INSERT INTO order_weeks
         (id, week_number, start_date, end_date, revision, locked)
       VALUES ($1, 99, $2::date, $3::date, 0, false)`,
      [oldId, oldStart, oldEnd],
    );
    const weeks = await ok("/order-weeks", "GET", undefined, admin);
    const oldWeek = weeks.items.find((week) => week.id === oldId);
    assert.ok(oldWeek);
    assert.equal(oldWeek.locked, true);
    assert.equal(oldWeek.autoLocked, true);
    assert.equal(oldWeek.reopened, false);
    const oldProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm tuần cũ",
        price: 5000,
        unitCost: 3000,
        openingStock: 5,
      },
      admin,
    );
    const blocked = await request(
      "/orders",
      "POST",
      {
        items: [{ productId: oldProduct.id, quantity: 1 }],
        orderWeekId: oldId,
      },
      member,
    );
    assert.equal(blocked.status, 409);
    assert.equal(blocked.data.code, "ORDER_WEEK_LOCKED");
    assert.equal(
      (await request("/order-weeks/logs", "GET", undefined, member)).status,
      403,
    );
    const reopened = await ok(
      `/order-weeks/${oldId}/lock`,
      "POST",
      {
        locked: false,
        version: oldWeek.revision,
        reason: "Mở lại tuần cũ để bổ sung đơn",
      },
      admin,
    );
    assert.equal(reopened.locked, false);
    assert.equal(reopened.autoLocked, false);
    assert.equal(reopened.reopened, true);
    assert.equal(reopened.revision, oldWeek.revision + 1);
    const reopenedList = await ok("/order-weeks", "GET", undefined, admin);
    const listedOld = reopenedList.items.find((week) => week.id === oldId);
    assert.equal(listedOld.locked, false);
    assert.equal(listedOld.autoLocked, false);
    assert.equal(listedOld.reopened, true);
    const oldOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: oldProduct.id, quantity: 1 }],
        orderWeekId: oldId,
      },
      member,
    );
    assert.equal(oldOrder.orderWeekId, oldId);
    const oldAmended = await ok(
      `/orders/${oldOrder.id}`,
      "PUT",
      {
        items: [{ productId: oldProduct.id, quantity: 2 }],
        orderWeekId: oldId,
        version: oldOrder.version,
      },
      member,
    );
    assert.equal(oldAmended.items[0].quantity, 2);
    const oldApproved = await ok(
      `/orders/${oldOrder.id}/status`,
      "PUT",
      { status: "APPROVED", version: oldAmended.version },
      admin,
    );
    assert.equal(oldApproved.status, "APPROVED");
    const logs = await ok("/order-weeks/logs?limit=200", "GET", undefined, admin);
    const unlockLog = logs.items.find(
      (log) =>
        log.weekId === oldId &&
        log.action === "UNLOCK" &&
        log.actorName === "Admin" &&
        log.reason === "Mở lại tuần cũ để bổ sung đơn",
    );
    assert.ok(unlockLog);
    assert.equal(unlockLog.before.locked, true);
    assert.equal(unlockLog.after.reopened, true);
    const createLog = logs.items.find(
      (log) =>
        log.weekId === oldId &&
        log.action === "ORDER_CREATE" &&
        log.orderId === oldOrder.id,
    );
    assert.ok(createLog);
    assert.equal(createLog.actorName, "Alice");
    assert.equal(createLog.memberName, "Alice");
    assert.equal(createLog.before, null);
    assert.equal(createLog.after.items[0].quantity, 1);
    const amendLog = logs.items.find(
      (log) =>
        log.weekId === oldId &&
        log.action === "ORDER_AMEND" &&
        log.orderId === oldOrder.id,
    );
    assert.ok(amendLog);
    assert.equal(amendLog.actorName, "Alice");
    assert.equal(amendLog.before.items[0].quantity, 1);
    assert.equal(amendLog.after.items[0].quantity, 2);
    const statusLog = logs.items.find(
      (log) =>
        log.weekId === oldId &&
        log.action === "ORDER_STATUS" &&
        log.orderId === oldOrder.id,
    );
    assert.ok(statusLog);
    assert.equal(statusLog.actorName, "Admin");
    assert.equal(statusLog.after.status, "APPROVED");
    const filteredLogs = await ok(
      `/order-weeks/logs?weekId=${oldId}&limit=200`,
      "GET",
      undefined,
      admin,
    );
    assert.ok(filteredLogs.items.length >= 4);
    assert.ok(filteredLogs.items.every((log) => log.weekId === oldId));
    const relocked = await ok(
      `/order-weeks/${oldId}/lock`,
      "POST",
      {
        locked: true,
        version: reopened.revision,
        reason: "Khóa lại sau khi bổ sung",
      },
      admin,
    );
    assert.equal(relocked.locked, true);
    assert.equal(relocked.reopened, false);
    const blockedAgain = await request(
      "/orders",
      "POST",
      {
        items: [{ productId: oldProduct.id, quantity: 1 }],
        orderWeekId: oldId,
      },
      member,
    );
    assert.equal(blockedAgain.status, 409);
    assert.equal(blockedAgain.data.code, "ORDER_WEEK_LOCKED");
    const finalLogs = await ok(
      `/order-weeks/logs?weekId=${oldId}&limit=200`,
      "GET",
      undefined,
      admin,
    );
    const lockLog = finalLogs.items.find(
      (log) =>
        log.action === "LOCK" &&
        log.actorName === "Admin" &&
        log.reason === "Khóa lại sau khi bổ sung",
    );
    assert.ok(lockLog);
  });

  await t.test("admin can toggle the Noel seasonal effect used by public config", async () => {
    const initial = await ok("/settings/features", "GET", undefined, admin);
    assert.equal(initial.noel.enabled, true);
    assert.equal(initial.noel.revision, 0);
    const forbidden = await request("/settings/features", "GET", undefined, member);
    assert.equal(forbidden.status, 403);
    const forbiddenWrite = await request(
      "/settings/noel",
      "PUT",
      { enabled: false, version: 0 },
      member,
    );
    assert.equal(forbiddenWrite.status, 403);

    const disabled = await ok(
      "/settings/noel",
      "PUT",
      { enabled: false, version: 0 },
      admin,
    );
    assert.equal(disabled.noel.enabled, false);
    assert.equal(disabled.noel.revision, 1);
    assert.equal(disabled.noel.updatedBy, "Admin");
    let publicConfig = await ok("/public/config", "GET", undefined, null);
    assert.equal(publicConfig.features.noel, false);
    assert.equal(publicConfig.features.gifts, true);

    const stale = await request(
      "/settings/noel",
      "PUT",
      { enabled: true, version: 0 },
      admin,
    );
    assert.equal(stale.status, 409);
    assert.equal(stale.data.code, "VERSION_CONFLICT");

    const enabled = await ok(
      "/settings/noel",
      "PUT",
      { enabled: true, version: 1 },
      admin,
    );
    assert.equal(enabled.noel.enabled, true);
    assert.equal(enabled.noel.revision, 2);
    publicConfig = await ok("/public/config", "GET", undefined, null);
    assert.equal(publicConfig.features.noel, true);
  });

  await t.test("gift catalog, order gifts and weekly gift summary respect the feature toggle", async () => {
    const publicConfig = await ok("/public/config", "GET", undefined, null);
    assert.equal(publicConfig.features.gifts, true);
    const weeks = await ok("/order-weeks", "GET", undefined, admin);
    const week = weeks.items.find((item) => !item.locked);
    assert.ok(week);
    const product = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm kèm quà",
        price: 10000,
        unitCost: 6000,
        openingStock: 50,
      },
      admin,
    );

    const memberGift = await ok(
      "/gift-items",
      "POST",
      { name: "Móc khóa" },
      member,
    );
    assert.equal(memberGift.active, true);
    assert.equal(memberGift.revision, 1);
    assert.ok(memberGift.createdBy);
    const adminGift = await ok(
      "/gift-items",
      "POST",
      { name: "Túi vải" },
      admin,
    );
    const pausedGift = await ok(
      "/gift-items",
      "POST",
      { name: "Quà tạm ngừng" },
      admin,
    );
    assert.equal(
      (
        await request(
          `/gift-items/${memberGift.id}`,
          "PUT",
          { name: "Không được sửa", version: memberGift.revision },
          member,
        )
      ).status,
      403,
    );
    const renamed = await ok(
      `/gift-items/${memberGift.id}`,
      "PUT",
      { name: "Móc khóa in logo", version: memberGift.revision },
      admin,
    );
    assert.equal(renamed.name, "Móc khóa in logo");
    assert.equal(renamed.revision, 2);
    const paused = await ok(
      `/gift-items/${pausedGift.id}`,
      "PUT",
      { active: false, version: pausedGift.revision },
      admin,
    );
    assert.equal(paused.active, false);
    const activeCatalog = await ok(
      "/gift-items",
      "GET",
      undefined,
      member,
    );
    assert.equal(
      activeCatalog.items.some((item) => item.id === pausedGift.id),
      false,
    );
    const adminCatalog = await ok(
      "/gift-items?includeInactive=true",
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      adminCatalog.items.some((item) => item.id === pausedGift.id),
      true,
    );

    const rejectedPaused = await request(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftItemId: pausedGift.id, quantity: 1 }],
      },
      member,
    );
    assert.equal(rejectedPaused.status, 409);
    assert.equal(rejectedPaused.data.code, "GIFT_ITEM_INACTIVE");

    const invalidQuantity = await request(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftName: "Quà lỗi", quantity: 0 }],
      },
      member,
    );
    assert.equal(invalidQuantity.status, 400);

    const rejectedCustom = await request(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftName: "Sticker tự tạo", quantity: 3 }],
      },
      member,
    );
    assert.equal(rejectedCustom.status, 400);
    assert.equal(rejectedCustom.data.code, "INVALID_GIFT_ITEM");

    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 2 }],
        orderWeekId: week.id,
        gifts: [
          { giftItemId: memberGift.id, quantity: 2 },
          { giftItemId: adminGift.id, quantity: 4 },
        ],
      },
      member,
    );
    assert.equal(order.totalAmount, 20000);
    assert.equal(order.gifts.length, 2);
    assert.deepEqual(
      order.gifts.find((gift) => gift.giftItemId === memberGift.id),
      {
        giftItemId: memberGift.id,
        giftName: "Móc khóa in logo",
        quantity: 2,
      },
    );
    assert.deepEqual(
      order.gifts.find((gift) => gift.giftItemId === adminGift.id),
      { giftItemId: adminGift.id, giftName: "Túi vải", quantity: 4 },
    );

    const second = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftItemId: adminGift.id, quantity: 1 }],
      },
      member,
    );
    const bobToken = (
      await ok(
        "/auth/login",
        "POST",
        { username: "bob", password: "fixture-password-2026" },
        null,
      )
    ).token;
    const third = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftItemId: adminGift.id, quantity: 5 }],
      },
      bobToken,
    );
    const cancelled = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftItemId: memberGift.id, quantity: 9 }],
      },
      member,
    );
    await ok(
      `/orders/${cancelled.id}/status`,
      "PUT",
      { status: "CANCELLED", version: cancelled.version },
      member,
    );

    const rejectedCustomAmend = await request(
      `/orders/${second.id}`,
      "PUT",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftName: "Băng rôn", quantity: 1 }],
        version: second.version,
      },
      member,
    );
    assert.equal(rejectedCustomAmend.status, 400);
    assert.equal(rejectedCustomAmend.data.code, "INVALID_GIFT_ITEM");
    const amended = await ok(
      `/orders/${second.id}`,
      "PUT",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftItemId: memberGift.id, quantity: 2 }],
        version: second.version,
      },
      member,
    );
    assert.equal(amended.gifts.length, 1);
    assert.equal(
      amended.gifts.find((gift) => gift.giftItemId === memberGift.id).quantity,
      2,
    );

    const stats = await ok(
      `/orders/statistics?from=${week.startDate}&to=${week.startDate}`,
      "GET",
      undefined,
      admin,
    );
    const statWeek = stats.weeks.find(
      (item) => item.periodId === week.startDate,
    );
    assert.ok(statWeek);
    const chain = statWeek.gifts.find(
      (gift) => gift.giftItemId === memberGift.id,
    );
    assert.equal(chain.giftName, "Móc khóa in logo");
    assert.equal(chain.quantity, 4);
    assert.equal(statWeek.gifts.some((gift) => gift.custom), false);
    assert.equal(statWeek.giftQuantity, 13);
    assert.equal(statWeek.giftOrders, 3);
    assert.equal(statWeek.giftMembers, 2);
    assert.equal(stats.totals.giftQuantity, 13);
    assert.equal(stats.totals.giftOrders, 3);
    assert.equal(stats.totals.giftMembers, 2);
    assert.equal(
      statWeek.gifts.find((gift) => gift.giftItemId === adminGift.id).quantity,
      9,
    );
    const today = new Date(Date.now() + 7 * 3600000)
      .toISOString()
      .slice(0, 10);
    const filteredStats = await ok(
      `/orders/statistics?from=${week.startDate}&to=${week.startDate}&createdFrom=${today}&createdTo=${today}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(filteredStats.totals.giftQuantity, 13);

    const renamedAgain = await ok(
      `/gift-items/${memberGift.id}`,
      "PUT",
      { name: "Móc khóa đổi tên", version: renamed.revision },
      admin,
    );
    const statsRenamed = await ok(
      `/orders/statistics?from=${week.startDate}&to=${week.startDate}`,
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      statsRenamed.weeks
        .find((item) => item.periodId === week.startDate)
        .gifts.find((gift) => gift.giftItemId === memberGift.id).giftName,
      "Móc khóa đổi tên",
    );
    const disabledGift = await ok(
      `/gift-items/${memberGift.id}`,
      "PUT",
      { active: false, version: renamedAgain.revision },
      admin,
    );
    assert.equal(disabledGift.active, false);
    const keptExistingGift = await ok(
      `/orders/${order.id}`,
      "PUT",
      {
        items: [{ productId: product.id, quantity: 3 }],
        orderWeekId: week.id,
        gifts: [
          { giftItemId: memberGift.id, quantity: 2 },
          { giftItemId: adminGift.id, quantity: 4 },
        ],
        version: order.version,
      },
      member,
    );
    assert.equal(keptExistingGift.items[0].quantity, 3);
    const rejectedNewInactive = await request(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [{ giftItemId: memberGift.id, quantity: 1 }],
      },
      member,
    );
    assert.equal(rejectedNewInactive.status, 409);
    assert.equal(rejectedNewInactive.data.code, "GIFT_ITEM_INACTIVE");

    const deleted = await ok(
      `/gift-items/${adminGift.id}`,
      "DELETE",
      { version: adminGift.revision, reason: "Thử xóa quà" },
      admin,
    );
    assert.equal(deleted.deleted, true);
    assert.ok(deleted.deletedAt);
    const deletedListing = await ok(
      "/gift-items?includeInactive=true&includeDeleted=true",
      "GET",
      undefined,
      admin,
    );
    assert.equal(
      deletedListing.items.some((item) => item.id === adminGift.id),
      true,
    );
    const normalListing = await ok("/gift-items", "GET", undefined, member);
    assert.equal(
      normalListing.items.some((item) => item.id === adminGift.id),
      false,
    );
    const restored = await ok(
      `/gift-items/${adminGift.id}/restore`,
      "POST",
      { version: deleted.revision },
      admin,
    );
    assert.equal(restored.restored, true);
    assert.equal(restored.deletedAt, null);
    assert.equal(
      (
        await request(
          `/gift-items/${adminGift.id}/restore`,
          "POST",
          { version: restored.revision },
          admin,
        )
      ).status,
      409,
    );

    const disabledServer = createApp({
      jwtSecret: "fixture-secret-that-is-more-than-32-characters",
      inviteCode: null,
      origins: ["http://127.0.0.1:5173"],
      logRequests: false,
      features: { gifts: false },
    }).listen(0, "127.0.0.1");
    await new Promise((resolve) =>
      disabledServer.once("listening", resolve),
    );
    const disabledBase = `http://127.0.0.1:${disabledServer.address().port}`;
    try {
      const configResponse = await fetch(`${disabledBase}/api/v1/public/config`);
      const disabledConfig = await configResponse.json();
      assert.equal(disabledConfig.features.gifts, false);
      const catalogResponse = await fetch(`${disabledBase}/api/v1/gift-items`, {
        headers: { Authorization: `Bearer ${admin}` },
      });
      assert.equal(catalogResponse.status, 403);
      assert.equal((await catalogResponse.json()).code, "FEATURE_DISABLED");
      const disabledOrder = await fetch(`${disabledBase}/api/v1/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${member}`,
          "Idempotency-Key": randomUUID(),
        },
        body: JSON.stringify({
          items: [],
          orderWeekId: week.id,
          gifts: [{ giftItemId: adminGift.id, quantity: 1 }],
        }),
      });
      assert.equal(disabledOrder.status, 403);
      assert.equal((await disabledOrder.json()).code, "FEATURE_DISABLED");
      const disabledPlainOrder = await fetch(`${disabledBase}/api/v1/orders`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${member}`,
          "Idempotency-Key": randomUUID(),
        },
        body: JSON.stringify({
          items: [{ productId: product.id, quantity: 1 }],
          orderWeekId: week.id,
        }),
      });
      assert.equal(disabledPlainOrder.status, 200);
      const plainOrder = await disabledPlainOrder.json();
      assert.deepEqual(plainOrder.gifts, []);
    } finally {
      disabledServer.closeAllConnections?.();
      await new Promise((resolve) => disabledServer.close(resolve));
    }
  });

  await t.test("gift-only orders can be created, amended and handed over without products", async () => {
    const giftOnlyToken = (
      await ok(
        "/auth/login",
        "POST",
        { username: "alice", password: "fixture-password-2026" },
        null,
      )
    ).token;
    const weeks = await ok("/order-weeks", "GET", undefined, admin);
    const week = weeks.items.find((item) => !item.locked);
    assert.ok(week);
    const giftOnlyItem = await ok(
      "/gift-items",
      "POST",
      { name: "Quà chỉ tặng" },
      admin,
    );
    const giftOnly = await ok(
      "/orders",
      "POST",
      {
        items: [],
        orderWeekId: week.id,
        gifts: [{ giftItemId: giftOnlyItem.id, quantity: 2 }],
      },
      giftOnlyToken,
    );
    assert.deepEqual(giftOnly.items, []);
    assert.equal(giftOnly.totalAmount, 0);
    assert.deepEqual(giftOnly.gifts, [
      { giftItemId: giftOnlyItem.id, giftName: "Quà chỉ tặng", quantity: 2 },
    ]);
    const emptyOrder = await request(
      "/orders",
      "POST",
      { items: [], orderWeekId: week.id },
      giftOnlyToken,
    );
    assert.equal(emptyOrder.status, 400);
    assert.equal(emptyOrder.data.code, "EMPTY_ORDER");
    const emptiedAmend = await request(
      `/orders/${giftOnly.id}`,
      "PUT",
      {
        items: [],
        gifts: [],
        orderWeekId: week.id,
        version: giftOnly.version,
      },
      giftOnlyToken,
    );
    assert.equal(emptiedAmend.status, 400);
    assert.equal(emptiedAmend.data.code, "EMPTY_ORDER");
    const approved = await ok(
      `/orders/${giftOnly.id}/status`,
      "PUT",
      { status: "APPROVED", version: giftOnly.version },
      admin,
    );
    const received = await ok(
      `/orders/${giftOnly.id}/receipts`,
      "POST",
      {
        items: [],
        version: approved.version,
        effectiveAt: new Date().toISOString(),
      },
      admin,
    );
    assert.equal(received.order.status, "RECEIVED");
    assert.deepEqual(received.receipts, []);
    const stats = await ok(
      `/orders/statistics?from=${week.startDate}&to=${week.startDate}`,
      "GET",
      undefined,
      admin,
    );
    const weekStats = stats.weeks.find(
      (item) => item.periodId === week.startDate,
    );
    const giftOnlySummary = weekStats.gifts.find(
      (gift) => gift.giftName === "Quà chỉ tặng",
    );
    assert.ok(giftOnlySummary);
    assert.equal(giftOnlySummary.quantity, 2);

    const product = await ok(
      "/products",
      "POST",
      { name: "Sản phẩm nhận lỗi rỗng", price: 5000, openingStock: 2 },
      admin,
    );
    const normalOrder = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: product.id, quantity: 1 }],
        orderWeekId: week.id,
        gifts: [],
      },
      giftOnlyToken,
    );
    const normalApproved = await ok(
      `/orders/${normalOrder.id}/status`,
      "PUT",
      { status: "APPROVED", version: normalOrder.version },
      admin,
    );
    const emptyReceipt = await request(
      `/orders/${normalOrder.id}/receipts`,
      "POST",
      {
        items: [],
        version: normalApproved.version,
        effectiveAt: new Date().toISOString(),
      },
      admin,
    );
    assert.equal(emptyReceipt.status, 400);
    assert.equal(emptyReceipt.data.code, "RECEIPT_EMPTY");
  });

  await t.test("legacy custom gift snapshots stay amendable but no new custom gift is accepted", async () => {
    const weeks = await ok("/order-weeks", "GET", undefined, admin);
    const week = weeks.items.find((item) => !item.locked);
    assert.ok(week);
    const [{ id: aliceId, name: aliceName }] = (
      await query("SELECT id, name FROM users WHERE username = 'alice'")
    ).rows;
    const legacy = await repo.createOrder(undefined, {
      memberId: aliceId,
      memberName: aliceName,
      intendedPeriodId: week.startDate,
      orderWeekId: week.id,
      orderWeekNumber: week.weekNumber,
      orderWeekStart: week.startDate,
      orderWeekEnd: week.endDate,
      orderWeekSelected: true,
      items: [],
      gifts: [{ giftItemId: null, giftName: "Quà cũ", quantity: 1 }],
      totalAmount: 0,
    });
    const rejectedNewCustom = await request(
      `/orders/${legacy.id}`,
      "PUT",
      {
        items: [],
        orderWeekId: week.id,
        gifts: [{ giftName: "Quà mới", quantity: 1 }],
        version: legacy.version,
      },
      member,
    );
    assert.equal(rejectedNewCustom.status, 400);
    assert.equal(rejectedNewCustom.data.code, "INVALID_GIFT_ITEM");
    const kept = await ok(
      `/orders/${legacy.id}`,
      "PUT",
      {
        items: [],
        orderWeekId: week.id,
        gifts: [{ giftName: "Quà cũ", quantity: 2 }],
        version: legacy.version,
      },
      member,
    );
    assert.deepEqual(kept.gifts, [
      { giftItemId: null, giftName: "Quà cũ", quantity: 2 },
    ]);
  });

  await t.test("partial receipts can be topped up or short-closed with logged corrections", async () => {
    const password = "receipt-adjust-2026";
    const adjustMember = await repo.createUser(undefined, {
      username: "receipt_adjust",
      name: "Thành viên nhận thiếu",
      role: "DISTRIBUTOR",
      group: "Tài Chính",
      password: await bcrypt.hash(password, 4),
      createdAt: time(W1, 0),
    });
    const token = (
      await ok(
        "/auth/login",
        "POST",
        { username: "receipt_adjust", password },
        null,
      )
    ).token;
    const adjustProduct = await ok(
      "/products",
      "POST",
      {
        name: "Sản phẩm nhận thiếu",
        price: 10000,
        unitCost: 6000,
        openingStock: 20,
      },
      admin,
    );
    const warehouseOf = async () =>
      (await ok("/inventory", "GET", undefined, admin)).warehouse.find(
        (item) => item.id === adjustProduct.id,
      );
    const revenueOf = async () => {
      const analytics = await ok(
        `/analytics/weekly?from=${W2}&to=${W2}`,
        "GET",
        undefined,
        admin,
      );
      return analytics.rows.find(
        (row) =>
          row.memberId === adjustMember.id && row.periodId === W2,
      );
    };
    const kpiOf = async () => {
      const stats = await ok(
        `/orders/statistics?from=${W2}&to=${W2}`,
        "GET",
        undefined,
        admin,
      );
      return stats.kpiRangeChecks.find(
        (check) => check.memberId === adjustMember.id,
      );
    };

    const order = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: adjustProduct.id, quantity: 10 }],
        intendedPeriodId: W2,
      },
      token,
    );
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      order.id,
      time(W2, 1),
    ]);
    const approved = await ok(
      `/orders/${order.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    await query("UPDATE orders SET approved_at = $2 WHERE id = $1", [
      order.id,
      time(W2, 1),
    ]);
    const partial = await ok(
      `/orders/${order.id}/receipts`,
      "POST",
      {
        items: [{ productId: adjustProduct.id, quantity: 8 }],
        version: approved.version,
        effectiveAt: time(W2, 1),
      },
      admin,
    );
    assert.equal(partial.order.status, "PARTIALLY_RECEIVED");
    assert.equal(partial.order.orderedQuantity, 10);
    assert.equal(partial.order.receivedQuantity, 8);
    assert.equal(partial.order.receivedAmount, 80000);
    assert.equal((await revenueOf()).revenue, 0);
    let kpi = await kpiOf();
    assert.equal(kpi.amount, 80000);
    assert.equal(kpi.quantity, 8);
    let warehouse = await warehouseOf();
    assert.equal(warehouse.onHand, 12);
    assert.equal(warehouse.reserved, 2);
    assert.equal(warehouse.available, 10);

    const shortClosed = await ok(
      `/orders/${order.id}/short-close`,
      "POST",
      { version: partial.order.version, reason: "Khách chốt nhận thiếu" },
      admin,
    );
    assert.equal(shortClosed.order.status, "RECEIVED_SHORT");
    assert.equal(shortClosed.order.receivedQuantity, 8);
    assert.equal(shortClosed.order.receivedAmount, 80000);
    assert.match(shortClosed.log.actorName, /Admin/);
    warehouse = await warehouseOf();
    assert.equal(warehouse.onHand, 12);
    assert.equal(warehouse.reserved, 0);
    assert.equal(warehouse.available, 12);
    const shortRevenue = await revenueOf();
    assert.equal(shortRevenue.revenue, 80000);
    assert.equal(shortRevenue.sold, 8);
    assert.equal(shortRevenue.contribution, 32000);
    kpi = await kpiOf();
    assert.equal(kpi.amount, 80000);
    assert.equal(kpi.quantity, 8);
    const activeList = await ok("/orders?limit=200", "GET", undefined, admin);
    assert.equal(
      activeList.items.some((item) => item.id === order.id),
      false,
    );
    const memberHistory = await ok(
      "/orders?limit=200&includeReceived=true",
      "GET",
      undefined,
      token,
    );
    const historyOrder = memberHistory.items.find(
      (item) => item.id === order.id,
    );
    assert.equal(historyOrder.status, "RECEIVED_SHORT");
    assert.equal(historyOrder.items[0].quantity, 10);
    assert.equal(historyOrder.items[0].receivedQuantity, 8);
    assert.equal(historyOrder.receivedAmount, 80000);

    let logs = await ok(
      "/orders/receipt-logs?limit=50&offset=0",
      "GET",
      undefined,
      admin,
    );
    assert.ok(logs.total >= 1);
    assert.equal(
      (
        await request(
          "/orders/receipt-logs?limit=50&offset=0",
          "GET",
          undefined,
          token,
        )
      ).status,
      403,
    );
    const orderLogs = () =>
      ok(
        "/orders/receipt-logs?limit=50&offset=0",
        "GET",
        undefined,
        admin,
      ).then((response) =>
        response.items.filter((log) => log.orderId === order.id),
      );
    let ownLogs = await orderLogs();
    assert.equal(ownLogs.length, 1);
    assert.equal(ownLogs[0].action, "SHORT_CLOSE");
    assert.equal(ownLogs[0].reason, "Khách chốt nhận thiếu");
    assert.equal(ownLogs[0].actorName, "Admin");
    assert.equal(ownLogs[0].before.status, "PARTIALLY_RECEIVED");
    assert.equal(ownLogs[0].after.status, "RECEIVED_SHORT");

    const toppedUp = await ok(
      `/orders/${order.id}/receipts/adjustments`,
      "POST",
      {
        items: [{ productId: adjustProduct.id, receivedQuantity: 10 }],
        version: shortClosed.order.version,
        reason: "Khách nhận bù 2 sản phẩm",
        closeShort: false,
        effectiveAt: time(W2, 2),
      },
      admin,
    );
    assert.equal(toppedUp.order.status, "RECEIVED");
    assert.equal(toppedUp.order.receivedQuantity, 10);
    assert.equal(toppedUp.order.receivedAmount, 100000);
    assert.equal(toppedUp.receipts.length, 1);
    assert.equal(toppedUp.receipts[0].quantity, 2);
    warehouse = await warehouseOf();
    assert.equal(warehouse.onHand, 10);
    assert.equal(warehouse.reserved, 0);
    const fullRevenue = await revenueOf();
    assert.equal(fullRevenue.revenue, 100000);
    assert.equal(fullRevenue.sold, 10);
    assert.equal(fullRevenue.contribution, 40000);
    ownLogs = await orderLogs();
    assert.equal(ownLogs.length, 2);
    assert.equal(ownLogs[0].action, "ADJUST_RECEIPT");
    assert.equal(ownLogs[0].before.receivedQuantity, 8);
    assert.equal(ownLogs[0].after.receivedQuantity, 10);

    const mistake = await ok(
      "/orders",
      "POST",
      {
        items: [{ productId: adjustProduct.id, quantity: 5 }],
        intendedPeriodId: W2,
      },
      token,
    );
    await query("UPDATE orders SET created_at = $2 WHERE id = $1", [
      mistake.id,
      time(W2, 2),
    ]);
    const mistakeApproved = await ok(
      `/orders/${mistake.id}/status`,
      "PUT",
      { status: "APPROVED", version: 0 },
      admin,
    );
    await query("UPDATE orders SET approved_at = $2 WHERE id = $1", [
      mistake.id,
      time(W2, 2),
    ]);
    const mistakenFull = await ok(
      `/orders/${mistake.id}/receipts`,
      "POST",
      {
        items: [{ productId: adjustProduct.id, quantity: 5 }],
        version: mistakeApproved.version,
        effectiveAt: time(W2, 2),
      },
      admin,
    );
    assert.equal(mistakenFull.order.status, "RECEIVED");
    assert.equal((await revenueOf()).revenue, 150000);
    const correctedShort = await ok(
      `/orders/${mistake.id}/receipts/adjustments`,
      "POST",
      {
        items: [{ productId: adjustProduct.id, receivedQuantity: 3 }],
        version: mistakenFull.order.version,
        reason: "Bấm nhầm xác nhận đủ, thực nhận 3",
        closeShort: true,
      },
      admin,
    );
    assert.equal(correctedShort.order.status, "RECEIVED_SHORT");
    assert.equal(correctedShort.order.receivedQuantity, 3);
    assert.equal(correctedShort.order.receivedAmount, 30000);
    warehouse = await warehouseOf();
    assert.equal(warehouse.onHand, 7);
    assert.equal(warehouse.reserved, 0);
    const correctedRevenue = await revenueOf();
    assert.equal(correctedRevenue.revenue, 130000);
    assert.equal(correctedRevenue.sold, 13);
    const correctedLogs = (
      await ok(
        "/orders/receipt-logs?limit=50&offset=0",
        "GET",
        undefined,
        admin,
      )
    ).items.filter((log) => log.orderId === mistake.id);
    assert.equal(correctedLogs.length, 1);
    assert.equal(correctedLogs[0].action, "ADJUST_RECEIPT");
    assert.equal(correctedLogs[0].before.receivedQuantity, 5);
    assert.equal(correctedLogs[0].after.receivedQuantity, 3);
    assert.equal(correctedLogs[0].after.status, "RECEIVED_SHORT");
    assert.equal(correctedLogs[0].actorName, "Admin");

    const reopened = await ok(
      `/orders/${mistake.id}/receipts/adjustments`,
      "POST",
      {
        items: [{ productId: adjustProduct.id, receivedQuantity: 4 }],
        version: correctedShort.order.version,
        reason: "Mở lại chờ nhận bù 1 sản phẩm",
        closeShort: false,
        effectiveAt: time(W2, 3),
      },
      admin,
    );
    assert.equal(reopened.order.status, "PARTIALLY_RECEIVED");
    assert.equal(reopened.order.receivedQuantity, 4);
    warehouse = await warehouseOf();
    assert.equal(warehouse.onHand, 6);
    assert.equal(warehouse.reserved, 1);
    assert.equal((await revenueOf()).revenue, 100000);
    kpi = await kpiOf();
    assert.equal(kpi.amount, 140000);
    assert.equal(kpi.quantity, 14);
    const finalReceipt = await ok(
      `/orders/${mistake.id}/receipts`,
      "POST",
      {
        items: [{ productId: adjustProduct.id, quantity: 1 }],
        version: reopened.order.version,
        effectiveAt: time(W2, 3),
      },
      admin,
    );
    assert.equal(finalReceipt.order.status, "RECEIVED");
    warehouse = await warehouseOf();
    assert.equal(warehouse.onHand, 5);
    assert.equal(warehouse.reserved, 0);
    assert.equal((await revenueOf()).revenue, 150000);
    kpi = await kpiOf();
    assert.equal(kpi.amount, 150000);
    assert.equal(kpi.quantity, 15);
    logs = await ok(
      "/orders/receipt-logs?limit=50&offset=0",
      "GET",
      undefined,
      admin,
    );
    assert.ok(
      logs.items.filter((log) => log.orderId === mistake.id).length >= 2,
    );
  });
});
