const { objectId, one, many } = require("./db");

const number = (value) => (value == null ? null : Number(value));
const json = (value) => (value == null ? null : JSON.stringify(value));
const dateKey = (value) => {
  if (value == null) return null;
  if (typeof value === "string") return value.slice(0, 10);
  const d = new Date(value);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
// Orders placed with an explicit configured week keep that snapshot forever.
// Legacy orders without an explicit week fall back to the original
// Saturday-before through Friday order-placement window.
const orderWeekSql = (alias = "o") =>
  `to_char(COALESCE(${alias}.order_week_start, date_trunc('week', (${alias}.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '2 days')::date), 'YYYY-MM-DD')`;

function userRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    username: r.username,
    password: r.password,
    name: r.name,
    role: r.role,
    group: r.group_name,
    active: r.active,
    inventoryRevision: r.inventory_revision,
    tokenVersion: r.token_version,
    deletedAt: r.deleted_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function productRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    price: number(r.price),
    unitCost: number(r.unit_cost),
    onHand: r.on_hand,
    damagedOnHand: r.damaged_on_hand,
    reserved: r.reserved,
    active: r.active,
    inventoryVersion: r.inventory_version,
    category: r.category,
    image: r.image,
    stock: r.stock,
    revision: r.revision,
    deletedAt: r.deleted_at,
    deletedBy: r.deleted_by,
    deleteReason: r.delete_reason,
    receiptCount: r.receipt_count == null ? null : Number(r.receipt_count),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function productRevisionRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    productId: r.product_id,
    revision: r.revision,
    action: r.action,
    actorId: r.actor_id,
    actorName: r.actor_name || null,
    reason: r.reason,
    snapshot: r.snapshot,
    createdAt: r.created_at,
  };
}
function giftItemRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    active: !!r.active,
    revision: r.revision,
    deletedAt: r.deleted_at || null,
    deletedBy: r.deleted_by || null,
    deleteReason: r.delete_reason || null,
    createdBy: r.created_by || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function appSettingRow(r) {
  if (!r) return null;
  return {
    key: r.key,
    value: r.value,
    revision: r.revision ?? 0,
    updatedBy: r.updated_by || null,
    updatedAt: r.updated_at || null,
  };
}
async function getAppSetting(executor, key) {
  return appSettingRow(
    await one(executor, "SELECT * FROM app_settings WHERE key = $1", [key]),
  );
}
async function saveAppSetting(executor, data) {
  return appSettingRow(
    await one(
      executor,
      `INSERT INTO app_settings (key, value, revision, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, $4, now())
       ON CONFLICT (key) DO UPDATE
         SET value = EXCLUDED.value,
             revision = EXCLUDED.revision,
             updated_by = EXCLUDED.updated_by,
             updated_at = now()
       RETURNING *`,
      [
        data.key,
        JSON.stringify(data.value),
        data.revision,
        data.updatedBy || null,
      ],
    ),
  );
}
function orderRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    memberId: r.member_id,
    memberName: r.member_name,
    intendedPeriodId: r.intended_period_id,
    orderWeekId: r.order_week_id || null,
    orderWeekNumber: r.order_week_number == null ? null : Number(r.order_week_number),
    orderWeekStart: dateKey(r.order_week_start),
    orderWeekEnd: dateKey(r.order_week_end),
    orderWeekSelected: !!r.order_week_selected,
    items: r.items || [],
    gifts: Array.isArray(r.gifts) ? r.gifts : [],
    totalAmount: number(r.total_amount),
    status: r.status,
    version: r.version,
    packedAt: r.packed_at,
    packedBy: r.packed_by,
    approvedAt: r.approved_at,
    schemaVersion: r.schema_version,
    deletedAt: r.deleted_at,
    deletedBy: r.deleted_by,
    deleteReason: r.delete_reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function orderWeekRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    weekNumber: Number(r.week_number),
    startDate: dateKey(r.start_date),
    endDate: dateKey(r.end_date),
    revision: r.revision,
    locked: !!r.locked,
    lockedAt: r.locked_at || null,
    lockedBy: r.locked_by || null,
    lockReason: r.lock_reason || null,
    reopened: !!r.reopened,
    reopenedAt: r.reopened_at || null,
    reopenedBy: r.reopened_by || null,
    reopenReason: r.reopen_reason || null,
    createdBy: r.created_by || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function orderWeekLogRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    weekId: r.week_id,
    weekNumber: Number(r.week_number),
    weekStart: dateKey(r.week_start),
    weekEnd: dateKey(r.week_end),
    action: r.action,
    actorId: r.actor_id || null,
    actorName: r.actor_name || "",
    reason: r.reason || null,
    orderId: r.order_id || null,
    memberId: r.member_id || null,
    memberName: r.member_name || "",
    before: r.before || null,
    after: r.after || null,
    createdAt: r.created_at,
  };
}
function receiptRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    orderId: r.order_id,
    memberId: r.member_id,
    productId: r.product_id,
    productName: r.product_name,
    quantity: r.quantity,
    price: number(r.price),
    unitCost: number(r.unit_cost),
    effectiveAt: r.effective_at,
    createdAt: r.created_at,
  };
}
function receiptVoidRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    receiptId: r.receipt_id,
    orderId: r.order_id,
    memberId: r.member_id,
    productId: r.product_id,
    quantity: r.quantity,
    reason: r.reason,
    actorId: r.actor_id,
    effectiveAt: r.effective_at,
    createdAt: r.created_at,
  };
}
function orderReceiptLogRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    orderId: r.order_id,
    memberId: r.member_id,
    memberName: r.member_name || "",
    actorId: r.actor_id || null,
    actorName: r.actor_name || "",
    action: r.action,
    reason: r.reason,
    before: r.before || null,
    after: r.after || null,
    orderWeekNumber:
      r.order_week_number == null ? null : Number(r.order_week_number),
    orderWeekStart: dateKey(r.order_week_start),
    orderWeekEnd: dateKey(r.order_week_end),
    createdAt: r.created_at,
  };
}
function reportRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    memberId: r.member_id,
    memberName: r.member_name,
    periodId: r.period_id,
    lines: r.lines || [],
    notes: r.notes,
    status: r.status,
    version: r.version,
    replacesId: r.replaces_id,
    submittedAt: r.submitted_at,
    approvedAt: r.approved_at,
    schemaVersion: r.schema_version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function movementRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    productId: r.product_id,
    lotId: r.lot_id,
    memberId: r.member_id,
    sourceId: r.source_id,
    kind: r.kind,
    sellableDelta: r.sellable_delta,
    damagedDelta: r.damaged_delta,
    sold: r.sold,
    damaged: r.damaged,
    giftGood: r.gift_good,
    giftDamaged: r.gift_damaged,
    revenue: number(r.revenue),
    cogs: number(r.cogs),
    damageCost: number(r.damage_cost),
    giftCost: number(r.gift_cost),
    effectiveAt: r.effective_at,
    periodId: r.period_id,
    actorId: r.actor_id,
    createdAt: r.created_at,
  };
}
function periodRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    status: r.status,
    revision: r.revision,
    closedAt: r.closed_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function memberPeriodRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    memberId: r.member_id,
    periodId: r.period_id,
    extensionUntil: r.extension_until,
    extensionReason: r.extension_reason,
    complete: r.complete,
    completedAt: r.completed_at,
    targetRevenue: number(r.target_revenue),
    group: r.group_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function kpiPhaseRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    startPeriod: r.start_period,
    endPeriod: r.end_period,
    weeklyTarget: number(r.weekly_target),
    reason: r.reason,
    createdBy: r.created_by,
    revision: r.revision,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}
function kpiSnapshotRow(r) {
  if (!r) return null;
  return {
    periodId: r.period_id,
    weeklyTarget: number(r.weekly_target),
    phaseId: r.phase_id,
    createdAt: r.created_at,
  };
}
function statementRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    transactionDate: r.transaction_date,
    type: r.type,
    amount: number(r.amount),
    partnerName: r.partner_name,
    description: r.description,
    reference: r.reference,
    tags: r.tags || [],
    voided: r.voided,
    createdAt: r.created_at,
  };
}
function tagRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    color: r.color,
    active: r.active,
    createdAt: r.created_at,
  };
}
function groupRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    color: r.color,
    active: r.active,
    createdAt: r.created_at,
  };
}
function taskRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    assignees: r.assignees || [],
    creator: r.creator_id,
    status: r.status,
    priority: r.priority,
    dueDate: r.due_date,
    active: r.active,
    createdAt: r.created_at,
  };
}
function auditRow(r) {
  if (!r) return null;
  return {
    id: r.id,
    actorId: r.actor_id,
    action: r.action,
    sourceId: r.source_id,
    reason: r.reason,
    after: r.after,
    createdAt: r.created_at,
  };
}

async function getUserById(executor, id) {
  return userRow(await one(executor, "SELECT * FROM users WHERE id = $1", [id]));
}
async function getUserForUpdate(executor, id) {
  return userRow(
    await one(executor, "SELECT * FROM users WHERE id = $1 FOR UPDATE", [id]),
  );
}
async function getUserByUsername(executor, username) {
  return userRow(
    await one(
      executor,
      "SELECT * FROM users WHERE username = $1 AND deleted_at IS NULL",
      [username],
    ),
  );
}
async function countUsers(executor) {
  const row = await one(
    executor,
    "SELECT count(*)::int AS count FROM users WHERE deleted_at IS NULL",
  );
  return row.count;
}
async function countActiveAdmins(executor) {
  const row = await one(
    executor,
    "SELECT count(*)::int AS count FROM users WHERE role = 'ADMIN' AND active = true AND deleted_at IS NULL",
  );
  return row.count;
}
async function releaseUsernameClaim(executor, username) {
  await many(executor, "DELETE FROM commands WHERE id = $1", [
    `username:${username}`,
  ]);
}
async function countUserHistory(executor, id) {
  const row = await one(
    executor,
    `SELECT (
       (SELECT count(*) FROM orders WHERE member_id = $1) +
       (SELECT count(*) FROM receipts WHERE member_id = $1) +
       (SELECT count(*) FROM reports WHERE member_id = $1) +
       (SELECT count(*) FROM movements WHERE member_id = $1) +
       (SELECT count(*) FROM member_periods WHERE member_id = $1) +
       (SELECT count(*) FROM tasks WHERE assignee_id = $1 OR creator_id = $1) +
       (SELECT count(*) FROM task_assignees WHERE user_id = $1)
     )::int AS count`,
    [id],
  );
  return row.count;
}
async function usernameExists(executor, username) {
  return !!(await one(
    executor,
    "SELECT 1 AS found FROM users WHERE username = $1",
    [username],
  ));
}
async function createUser(executor, data) {
  const id = data.id || objectId();
  const row = await one(
    executor,
    `INSERT INTO users (id, username, password, name, role, group_name, active, inventory_revision, token_version, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, now())) RETURNING *`,
    [
      id,
      data.username,
      data.password,
      data.name,
      data.role,
      data.role === "ADMIN" ? "" : data.group || "",
      data.active !== false,
      data.inventoryRevision || 0,
      data.tokenVersion || 0,
      data.createdAt || null,
    ],
  );
  return userRow(row);
}
async function updateUser(executor, id, patch) {
  const sets = [],
    values = [id];
  const add = (column, value) => {
    values.push(value);
    sets.push(`${column} = $${values.length}`);
  };
  if (patch.name !== undefined) add("name", patch.name);
  if (patch.group !== undefined) add("group_name", patch.group);
  if (patch.active !== undefined) add("active", patch.active);
  if (patch.password !== undefined) add("password", patch.password);
  if (patch.tokenVersion !== undefined) add("token_version", patch.tokenVersion);
  if (patch.inventoryRevision !== undefined)
    add("inventory_revision", patch.inventoryRevision);
  if (!sets.length) return getUserById(executor, id);
  sets.push("updated_at = now()");
  const row = await one(
    executor,
    `UPDATE users SET ${sets.join(", ")} WHERE id = $1 RETURNING *`,
    values,
  );
  return userRow(row);
}
async function archiveUser(executor, id, username) {
  const row = await one(
    executor,
    `UPDATE users
        SET username = $2, active = false, deleted_at = now(),
            token_version = token_version + 1, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, username],
  );
  return userRow(row);
}
async function deleteUserHard(executor, id) {
  return userRow(
    await one(executor, "DELETE FROM users WHERE id = $1 RETURNING *", [id]),
  );
}
async function bumpTokenVersion(executor, id) {
  const row = await one(
    executor,
    "UPDATE users SET token_version = token_version + 1, updated_at = now() WHERE id = $1 RETURNING *",
    [id],
  );
  return userRow(row);
}
async function bumpInventoryRevision(executor, id) {
  const row = await one(
    executor,
    "UPDATE users SET inventory_revision = inventory_revision + 1, updated_at = now() WHERE id = $1 RETURNING *",
    [id],
  );
  return userRow(row);
}
async function listUsers(executor, { limit, offset }) {
  const rows = await many(
    executor,
    `SELECT * FROM users WHERE deleted_at IS NULL
      ORDER BY created_at DESC, id DESC OFFSET $1 LIMIT $2`,
    [offset, limit],
  );
  return rows.map(userRow);
}
async function listMembers(
  executor,
  { createdBefore, memberId, activeOnly = false },
) {
  const rows = await many(
    executor,
    `SELECT * FROM users WHERE role = 'DISTRIBUTOR'
      ${activeOnly ? "AND active = true" : ""}
      AND created_at < $1 ${memberId ? "AND id = $2" : ""}
      ORDER BY created_at ASC, id ASC`,
    memberId ? [createdBefore, memberId] : [createdBefore],
  );
  return rows.map(userRow);
}

async function getProduct(executor, id) {
  return productRow(await one(executor, "SELECT * FROM products WHERE id = $1", [id]));
}
async function getProductForUpdate(executor, id) {
  return productRow(
    await one(executor, "SELECT * FROM products WHERE id = $1 FOR UPDATE", [id]),
  );
}
async function listProducts(
  executor,
  { limit, offset, includeDeleted = false } = {},
) {
  const where = includeDeleted ? "" : "WHERE p.deleted_at IS NULL";
  const rows = await many(
    executor,
    limit == null
      ? `SELECT p.*, (
           SELECT count(*)::int FROM receipts r WHERE r.product_id = p.id
         ) AS receipt_count
         FROM products p ${where} ORDER BY p.id`
      : `SELECT p.*, (
           SELECT count(*)::int FROM receipts r WHERE r.product_id = p.id
         ) AS receipt_count
         FROM products p ${where}
          ORDER BY p.created_at DESC, p.id DESC OFFSET $1 LIMIT $2`,
    limit == null ? [] : [offset, limit],
  );
  return rows.map(productRow);
}
async function listDeletedProducts(executor, { limit, offset } = {}) {
  const rows = await many(
    executor,
    `SELECT p.*, (
       SELECT count(*)::int FROM receipts r WHERE r.product_id = p.id
     ) AS receipt_count
       FROM products p WHERE p.deleted_at IS NOT NULL
      ORDER BY p.deleted_at DESC, p.id DESC OFFSET $1 LIMIT $2`,
    [offset, limit],
  );
  return rows.map(productRow);
}
async function countLegacyProducts(executor) {
  const row = await one(
    executor,
    `SELECT count(*)::int AS count FROM products
      WHERE deleted_at IS NULL AND inventory_version IS DISTINCT FROM 1`,
  );
  return row.count;
}
async function createProduct(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO products (id, name, price, unit_cost, on_hand, damaged_on_hand, reserved, active, inventory_version, category, image, revision)
     VALUES ($1, $2, $3, $4, $5, 0, 0, true, 1, $6, $7, 1) RETURNING *`,
    [
      objectId(),
      data.name,
      data.price,
      data.unitCost,
      data.openingStock,
      data.category || "",
      data.image || "",
    ],
  );
  return productRow(row);
}
async function saveProduct(executor, product) {
  const row = await one(
    executor,
    `UPDATE products SET name = $2, price = $3, unit_cost = $4, on_hand = $5,
       damaged_on_hand = $6, reserved = $7, active = $8, inventory_version = $9,
       category = $10, image = $11, stock = $12, revision = $13, updated_at = now()
     WHERE id = $1 RETURNING *`,
    [
      product.id,
      product.name,
      product.price,
      product.unitCost,
      product.onHand || 0,
      product.damagedOnHand || 0,
      product.reserved || 0,
      product.active !== false,
      product.inventoryVersion,
      product.category || "",
      product.image || "",
      product.stock ?? null,
      product.revision || 0,
    ],
  );
  return productRow(row);
}
async function archiveProduct(executor, id, { actorId, reason, revision }) {
  const row = await one(
    executor,
    `UPDATE products
        SET deleted_at = now(), deleted_by = $2, delete_reason = $3,
            revision = $4, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, actorId || null, reason || null, revision],
  );
  return productRow(row);
}
async function restoreProduct(executor, id, { revision }) {
  const row = await one(
    executor,
    `UPDATE products
        SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
            revision = $2, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, revision],
  );
  return productRow(row);
}
async function createProductRevision(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO product_revisions (id, product_id, revision, action, actor_id, reason, snapshot)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [
      objectId(),
      data.productId,
      data.revision,
      data.action,
      data.actorId || null,
      data.reason || null,
      json(data.snapshot),
    ],
  );
  return productRevisionRow(row);
}
async function listProductRevisions(executor, productId, { limit = 100 } = {}) {
  const rows = await many(
    executor,
    `SELECT revisions.*, users.name AS actor_name
       FROM product_revisions revisions
       LEFT JOIN users ON users.id = revisions.actor_id
      WHERE revisions.product_id = $1
      ORDER BY revisions.revision DESC, revisions.id DESC
      LIMIT $2`,
    [productId, limit],
  );
  return rows.map(productRevisionRow);
}
async function countReceiptsByProduct(executor, productId) {
  const row = await one(
    executor,
    "SELECT count(*)::int AS count FROM receipts WHERE product_id = $1",
    [productId],
  );
  return row.count;
}

async function listGiftItems(
  executor,
  { includeInactive = false, includeDeleted = false } = {},
) {
  const where = [];
  if (!includeDeleted) where.push("deleted_at IS NULL");
  if (!includeInactive) where.push("active = true");
  const rows = await many(
    executor,
    `SELECT * FROM gift_items
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY (deleted_at IS NOT NULL) ASC, active DESC, name ASC, id ASC`,
  );
  return rows.map(giftItemRow);
}
async function getGiftItem(executor, id) {
  return giftItemRow(
    await one(executor, "SELECT * FROM gift_items WHERE id = $1", [id]),
  );
}
async function getGiftItemForUpdate(executor, id) {
  return giftItemRow(
    await one(
      executor,
      "SELECT * FROM gift_items WHERE id = $1 FOR UPDATE",
      [id],
    ),
  );
}
async function createGiftItem(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO gift_items (id, name, active, revision, created_by)
     VALUES ($1, $2, true, 1, $3) RETURNING *`,
    [objectId(), data.name, data.createdBy || null],
  );
  return giftItemRow(row);
}
async function saveGiftItem(executor, item) {
  const row = await one(
    executor,
    `UPDATE gift_items
        SET name = $2, active = $3, revision = $4, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [item.id, item.name, item.active !== false, item.revision],
  );
  return giftItemRow(row);
}
async function deleteGiftItem(executor, id, { actorId, reason, revision }) {
  const row = await one(
    executor,
    `UPDATE gift_items
        SET deleted_at = now(), deleted_by = $2, delete_reason = $3,
            revision = $4, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, actorId || null, reason || null, revision],
  );
  return giftItemRow(row);
}
async function restoreGiftItem(executor, id, { revision }) {
  const row = await one(
    executor,
    `UPDATE gift_items
        SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
            revision = $2, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [id, revision],
  );
  return giftItemRow(row);
}

async function listOrderWeeks(executor) {
  const rows = await many(
    executor,
    "SELECT * FROM order_weeks ORDER BY week_number ASC, start_date ASC",
  );
  return rows.map(orderWeekRow);
}
async function getOrderWeek(executor, id) {
  return orderWeekRow(
    await one(executor, "SELECT * FROM order_weeks WHERE id = $1", [id]),
  );
}
async function getOrderWeekForUpdate(executor, id) {
  return orderWeekRow(
    await one(executor, "SELECT * FROM order_weeks WHERE id = $1 FOR UPDATE", [
      id,
    ]),
  );
}
async function getOrderWeekByStart(executor, startDate) {
  return orderWeekRow(
    await one(
      executor,
      "SELECT * FROM order_weeks WHERE start_date = $1::date",
      [startDate],
    ),
  );
}
async function createOrderWeek(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO order_weeks
       (id, week_number, start_date, end_date, revision, created_by)
     VALUES ($1, $2, $3::date, $4::date, $5, $6) RETURNING *`,
    [
      data.id,
      data.weekNumber,
      data.startDate,
      data.endDate,
      data.revision || 0,
      data.createdBy || null,
    ],
  );
  return orderWeekRow(row);
}
async function saveOrderWeek(executor, week) {
  const row = await one(
    executor,
    `UPDATE order_weeks
        SET week_number = $2, start_date = $3::date, end_date = $4::date,
            reopened = CASE
              WHEN $4::date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                THEN reopened
              ELSE false
            END,
            reopened_at = CASE
              WHEN $4::date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                THEN reopened_at
              ELSE NULL
            END,
            reopened_by = CASE
              WHEN $4::date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                THEN reopened_by
              ELSE NULL
            END,
            reopen_reason = CASE
              WHEN $4::date < (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                THEN reopen_reason
              ELSE NULL
            END,
            revision = $5, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [
      week.id,
      week.weekNumber,
      week.startDate,
      week.endDate,
      week.revision,
    ],
  );
  return orderWeekRow(row);
}
async function deleteOrderWeek(executor, id) {
  return orderWeekRow(
    await one(executor, "DELETE FROM order_weeks WHERE id = $1 RETURNING *", [
      id,
    ]),
  );
}
async function setOrderWeekLock(executor, id, data) {
  const row = await one(
    executor,
    `UPDATE order_weeks
        SET locked = $2, locked_at = CASE WHEN $2 THEN now() ELSE NULL END,
            locked_by = CASE WHEN $2 THEN $3::text ELSE NULL END,
            lock_reason = CASE WHEN $2 THEN $4::text ELSE NULL END,
            reopened = $5::boolean,
            reopened_at = CASE WHEN $5::boolean THEN now() ELSE NULL END,
            reopened_by = CASE WHEN $5::boolean THEN $3::text ELSE NULL END,
            reopen_reason = CASE WHEN $5::boolean THEN $4::text ELSE NULL END,
            revision = $6, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [
      id,
      data.locked === true,
      data.actorId || null,
      data.reason || null,
      data.reopened === true,
      data.revision,
    ],
  );
  return orderWeekRow(row);
}
async function createOrderWeekLog(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO order_week_logs
       (id, week_id, week_number, week_start, week_end, action, actor_id,
        actor_name, reason, order_id, member_id, member_name, before, after)
     VALUES ($1, $2, $3, $4::date, $5::date, $6, $7, $8, $9, $10, $11, $12,
             $13, $14) RETURNING *`,
    [
      data.id || objectId(),
      data.weekId,
      data.weekNumber,
      data.weekStart,
      data.weekEnd,
      data.action,
      data.actorId || null,
      data.actorName || "",
      data.reason || null,
      data.orderId || null,
      data.memberId || null,
      data.memberName || "",
      json(data.before),
      json(data.after),
    ],
  );
  return orderWeekLogRow(row);
}
function weekLogFilter(filters, params) {
  const clauses = [];
  if (filters.weekId) {
    params.push(filters.weekId);
    clauses.push(`week_id = $${params.length}`);
  }
  if (filters.action) {
    params.push(filters.action);
    clauses.push(`action = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${filters.search}%`);
    const idx = params.length;
    clauses.push(
      `(actor_name ILIKE $${idx} OR member_name ILIKE $${idx} OR COALESCE(reason, '') ILIKE $${idx} OR COALESCE(order_id, '') ILIKE $${idx} OR COALESCE(before::text, '') ILIKE $${idx} OR COALESCE(after::text, '') ILIKE $${idx})`,
    );
  }
  if (filters.fromDate) {
    params.push(filters.fromDate);
    clauses.push(
      `created_at >= ($${params.length}::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`,
    );
  }
  if (filters.toDate) {
    params.push(filters.toDate);
    clauses.push(
      `created_at < (($${params.length}::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`,
    );
  }
  return clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
}
async function listOrderWeekLogs(executor, { limit, offset, ...filters }) {
  const params = [];
  const where = weekLogFilter(filters, params);
  params.push(limit, offset);
  const rows = await many(
    executor,
    `SELECT * FROM order_week_logs
     ${where}
     ORDER BY created_at DESC, id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return rows.map(orderWeekLogRow);
}
async function countOrderWeekLogs(executor, filters = {}) {
  const params = [];
  const where = weekLogFilter(filters, params);
  const row = await one(
    executor,
    `SELECT count(*)::int AS count FROM order_week_logs ${where}`,
    params,
  );
  return row.count;
}
async function countOrdersByOrderWeek(executor, id) {
  const row = await one(
    executor,
    "SELECT count(*)::int AS count FROM orders WHERE order_week_id = $1",
    [id],
  );
  return row.count;
}
async function createOrder(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO orders
       (id, member_id, member_name, intended_period_id, order_week_id,
        order_week_number, order_week_start, order_week_end,
        order_week_selected, items, gifts, total_amount, status, version,
        schema_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7::date, $8::date, $9::boolean, $10,
             $11, $12, 'PENDING', 0, 1)
     RETURNING *`,
    [
      objectId(),
      data.memberId,
      data.memberName,
      data.intendedPeriodId,
      data.orderWeekId || null,
      data.orderWeekNumber ?? null,
      data.orderWeekStart || null,
      data.orderWeekEnd || null,
      !!data.orderWeekSelected,
      json(data.items),
      json(data.gifts || []),
      data.totalAmount,
    ],
  );
  return orderRow(row);
}
async function getOrder(executor, id) {
  return orderRow(await one(executor, "SELECT * FROM orders WHERE id = $1", [id]));
}
async function getOrderForUpdate(executor, id) {
  return orderRow(
    await one(executor, "SELECT * FROM orders WHERE id = $1 FOR UPDATE", [id]),
  );
}
async function saveOrder(executor, order) {
  const row = await one(
    executor,
    `UPDATE orders
        SET member_name = $2, intended_period_id = $3, items = $4,
            gifts = $5, total_amount = $6, status = $7, version = $8,
            packed_at = $9, packed_by = $10, approved_at = $11,
            order_week_id = $12, order_week_number = $13,
            order_week_start = $14::date, order_week_end = $15::date,
            order_week_selected = $16::boolean, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [
      order.id,
      order.memberName,
      order.intendedPeriodId || null,
      json(order.items),
      json(order.gifts || []),
      order.totalAmount,
      order.status,
      order.version,
      order.packedAt || null,
      order.packedBy || null,
      order.approvedAt || null,
      order.orderWeekId || null,
      order.orderWeekNumber ?? null,
      order.orderWeekStart || null,
      order.orderWeekEnd || null,
      !!order.orderWeekSelected,
    ],
  );
  return orderRow(row);
}
async function archiveOrder(executor, id, { actorId, reason }) {
  return orderRow(
    await one(
      executor,
      `UPDATE orders
          SET deleted_at = now(), deleted_by = $2, delete_reason = $3,
              updated_at = now()
        WHERE id = $1 RETURNING *`,
      [id, actorId || null, reason || null],
    ),
  );
}
async function restoreOrder(executor, id) {
  return orderRow(
    await one(
      executor,
      `UPDATE orders
          SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL,
              updated_at = now()
        WHERE id = $1 RETURNING *`,
      [id],
    ),
  );
}
async function listOrders(
  executor,
  {
    memberId,
    limit,
    offset,
    from,
    to,
    orderWeekFrom,
    orderWeekTo,
    stage,
    search,
    includeReceived = false,
  },
) {
  const orderBy = memberId
    ? "o.created_at DESC, o.id DESC"
    : "o.member_name ASC, o.created_at DESC, o.id DESC";
  const where = ["o.schema_version = 1", "o.deleted_at IS NULL"];
  if (!includeReceived) where.push("o.status NOT IN ('RECEIVED', 'RECEIVED_SHORT')");
  const params = [];
  if (memberId) {
    params.push(memberId);
    where.push(`o.member_id = $${params.length}`);
  }
  if (search) {
    params.push(search.toLowerCase());
    where.push(`strpos(lower(o.member_name), $${params.length}) > 0`);
  }
  if (stage === "pending") where.push("o.status = 'PENDING'");
  else if (stage === "preparing")
    where.push("o.status = 'APPROVED' AND o.packed_at IS NULL");
  else if (stage === "delivering")
    where.push(
      "(o.status = 'PARTIALLY_RECEIVED' OR (o.status = 'APPROVED' AND o.packed_at IS NOT NULL))",
    );
  if (from && to) {
    params.push(new Date(`${from}T00:00:00+07:00`).toISOString());
    where.push(`o.created_at >= $${params.length}`);
    const end = new Date(`${to}T00:00:00+07:00`);
    params.push(new Date(+end + 86400000).toISOString());
    where.push(`o.created_at < $${params.length}`);
  }
  if (orderWeekFrom && orderWeekTo) {
    params.push(orderWeekFrom);
    where.push(`${orderWeekSql("o")} >= $${params.length}`);
    params.push(orderWeekTo);
    where.push(`${orderWeekSql("o")} <= $${params.length}`);
  }
  params.push(limit, offset);
  const rows = await many(
    executor,
    `SELECT o.* FROM orders o WHERE ${where.join(" AND ")}
     ORDER BY ${orderBy} OFFSET $${params.length} LIMIT $${params.length - 1}`,
    params,
  );
  return rows.map(orderRow);
}
async function listArchivedOrders(executor, { limit, offset }) {
  const rows = await many(
    executor,
    `SELECT * FROM orders WHERE schema_version = 1 AND deleted_at IS NOT NULL
     ORDER BY deleted_at DESC, id DESC OFFSET $1 LIMIT $2`,
    [offset, limit],
  );
  return rows.map(orderRow);
}
async function countLegacyOrders(executor) {
  const row = await one(
    executor,
    "SELECT count(*)::int AS count FROM orders WHERE schema_version IS DISTINCT FROM 1",
  );
  return row.count;
}
async function approvedOrderStats(executor, periodIds, createdRange = {}) {
  const rows = await many(
    executor,
    `WITH lines AS (
       SELECT ${orderWeekSql("o")} AS period_id, o.id AS order_id,
              o.member_id, o.member_name,
              item->>'productId' AS product_id,
              item->>'productName' AS snapshot_name,
              (item->>'quantity')::int AS quantity,
              COALESCE((item->>'receivedQuantity')::int, 0) AS received_quantity,
              (item->>'price')::bigint AS price
         FROM orders o
         CROSS JOIN LATERAL jsonb_array_elements(o.items) item
        WHERE o.schema_version = 1
          AND o.status IN ('APPROVED', 'PARTIALLY_RECEIVED')
          AND ${orderWeekSql("o")} = ANY($1)
          AND ($2::timestamptz IS NULL OR o.created_at >= $2)
          AND ($3::timestamptz IS NULL OR o.created_at < $3)
          AND jsonb_typeof(item) = 'object'
          AND item ? 'productId'
          AND (item->>'quantity') ~ '^[0-9]{1,9}$'
          AND COALESCE(item->>'receivedQuantity', '0') ~ '^[0-9]{1,9}$'
          AND (item->>'price') ~ '^[0-9]{1,15}$'
     )
     SELECT l.period_id, l.member_id,
            COALESCE(NULLIF(l.member_name, ''), u.name, 'Khách đã xóa') AS member_name,
            l.product_id,
            COALESCE(p.name, NULLIF(max(l.snapshot_name), ''), 'Sản phẩm đã xóa') AS product_name,
            sum(GREATEST(l.quantity - l.received_quantity, 0))::int AS quantity,
            sum(GREATEST(l.quantity - l.received_quantity, 0) * l.price)::bigint AS amount,
            count(DISTINCT l.order_id)::int AS order_count,
            array_agg(DISTINCT l.order_id) AS order_ids
       FROM lines l
       LEFT JOIN products p ON p.id = l.product_id
       LEFT JOIN users u ON u.id = l.member_id
      GROUP BY l.period_id, l.member_id, u.name, l.member_name, l.product_id, p.name
     HAVING sum(GREATEST(l.quantity - l.received_quantity, 0)) > 0
      ORDER BY l.period_id, product_name, member_name`,
    [periodIds, createdRange?.start || null, createdRange?.end || null],
  );
  return rows.map((row) => ({
    periodId: row.period_id,
    memberId: row.member_id,
    memberName: row.member_name,
    productId: row.product_id,
    productName: row.product_name,
    quantity: row.quantity,
    amount: Number(row.amount),
    orderCount: row.order_count,
    orderIds: row.order_ids || [],
  }));
}
async function orderTotalsByWeek(executor, periodIds, createdRange = {}) {
  const rows = await many(
    executor,
    `WITH lines AS (
       SELECT ${orderWeekSql("o")} AS period_id, o.id AS order_id,
              o.member_id, o.member_name, o.status,
              (item->>'quantity')::int AS quantity,
              (item->>'price')::bigint AS price
         FROM orders o
         CROSS JOIN LATERAL jsonb_array_elements(o.items) item
        WHERE o.schema_version = 1
          AND ${orderWeekSql("o")} = ANY($1)
          AND o.status NOT IN ('REJECTED', 'CANCELLED')
          AND ($2::timestamptz IS NULL OR o.created_at >= $2)
          AND ($3::timestamptz IS NULL OR o.created_at < $3)
          AND jsonb_typeof(item) = 'object'
          AND item ? 'productId'
          AND (item->>'quantity') ~ '^[0-9]{1,9}$'
          AND (item->>'price') ~ '^[0-9]{1,15}$'
     )
     SELECT l.period_id, l.member_id,
            COALESCE(NULLIF(max(l.member_name), ''), max(u.name), 'Khách đã xóa') AS member_name,
            COALESCE(u.group_name, '') AS group_name,
            count(DISTINCT l.order_id)::int AS order_count,
            count(DISTINCT l.order_id) FILTER (WHERE l.status = 'PENDING')::int AS pending_order_count,
            sum(l.quantity)::int AS quantity,
            sum(l.quantity * l.price)::bigint AS amount
       FROM lines l
       LEFT JOIN users u ON u.id = l.member_id
      GROUP BY l.period_id, l.member_id, u.group_name
      ORDER BY l.period_id, amount DESC, member_name`,
    [periodIds, createdRange?.start || null, createdRange?.end || null],
  );
  return rows.map((row) => ({
    periodId: row.period_id,
    memberId: row.member_id,
    memberName: row.member_name,
    group: row.group_name,
    orderCount: row.order_count,
    pendingOrderCount: row.pending_order_count,
    quantity: row.quantity,
    amount: Number(row.amount),
  }));
}
async function kpiOrdersByWeek(executor, periodIds, createdRange = {}) {
  const rows = await many(
    executor,
    `WITH kpi_orders AS (
       SELECT o.id AS order_id, o.member_id, o.member_name, o.status,
              o.total_amount, o.created_at,
              COALESCE(u.group_name, '') AS group_name,
              ${orderWeekSql("o")} AS period_id,
              COALESCE(lines.quantity, 0)::int AS quantity,
              COALESCE(lines.received_quantity, 0)::int AS received_quantity,
              COALESCE(lines.received_amount, 0)::bigint AS received_amount
         FROM orders o
         LEFT JOIN users u ON u.id = o.member_id
         LEFT JOIN LATERAL (
           SELECT sum((item->>'quantity')::int) AS quantity,
                  sum(COALESCE((item->>'receivedQuantity')::int, 0)) AS received_quantity,
                  sum(COALESCE((item->>'receivedQuantity')::int, 0) * (item->>'price')::bigint) AS received_amount
             FROM jsonb_array_elements(o.items) item
            WHERE jsonb_typeof(item) = 'object'
              AND (item->>'quantity') ~ '^[0-9]{1,9}$'
              AND (item->>'price') ~ '^[0-9]{1,15}$'
              AND COALESCE(item->>'receivedQuantity', '0') ~ '^[0-9]{1,9}$'
         ) lines ON true
        WHERE o.schema_version = 1
          AND o.deleted_at IS NULL
          AND o.status NOT IN ('REJECTED', 'CANCELLED')
          AND ($2::timestamptz IS NULL OR o.created_at >= $2)
          AND ($3::timestamptz IS NULL OR o.created_at < $3)
     )
     SELECT period_id, member_id, member_name, group_name, order_id,
            status, total_amount, created_at, quantity, received_quantity,
            received_amount
       FROM kpi_orders
      WHERE period_id = ANY($1)
      ORDER BY period_id, member_id, created_at, order_id`,
    [periodIds, createdRange?.start || null, createdRange?.end || null],
  );
  return rows.map((row) => ({
    periodId: row.period_id,
    memberId: row.member_id,
    memberName: row.member_name,
    group: row.group_name,
    orderId: row.order_id,
    status: row.status,
    amount: Number(row.received_amount),
    receivedAmount: Number(row.received_amount),
    orderedAmount: Number(row.total_amount),
    quantity: row.received_quantity,
    receivedQuantity: row.received_quantity,
    orderedQuantity: row.quantity,
    createdAt: row.created_at,
  }));
}
async function weeklyOrderRevenue(
  executor,
  periodIds,
  memberIds = null,
  approvedRange = null,
) {
  const rows = await many(
    executor,
    `WITH lines AS (
       SELECT o.id AS order_id, o.member_id,
              COALESCE(
                to_char(o.order_week_start, 'YYYY-MM-DD'),
                to_char(
                  date_trunc(
                    'week',
                    COALESCE(o.approved_at, o.created_at)
                      AT TIME ZONE 'Asia/Ho_Chi_Minh'
                  ),
                  'YYYY-MM-DD'
                )
              ) AS period_id,
              COALESCE((item->>'receivedQuantity')::int, 0) AS quantity,
              (item->>'price')::bigint AS price,
              (item->>'unitCost')::bigint AS unit_cost
         FROM orders o
         CROSS JOIN LATERAL jsonb_array_elements(o.items) item
        WHERE o.schema_version = 1
          AND o.deleted_at IS NULL
          AND o.status IN ('RECEIVED', 'RECEIVED_SHORT')
          AND ($2::text[] IS NULL OR o.member_id = ANY($2))
          AND ($3::timestamptz IS NULL OR COALESCE(o.approved_at, o.created_at) >= $3)
          AND ($4::timestamptz IS NULL OR COALESCE(o.approved_at, o.created_at) < $4)
          AND jsonb_typeof(item) = 'object'
          AND item ? 'productId'
          AND (item->>'quantity') ~ '^[0-9]{1,9}$'
          AND COALESCE(item->>'receivedQuantity', '0') ~ '^[0-9]{1,9}$'
          AND (item->>'price') ~ '^[0-9]{1,15}$'
     ),
     received_lines AS (
       SELECT * FROM lines WHERE quantity > 0
     ),
     per_order AS (
       SELECT order_id, member_id, period_id,
              sum(quantity)::int AS quantity,
              sum(quantity * price)::bigint AS revenue,
              CASE
                WHEN count(*) FILTER (WHERE unit_cost IS NULL) > 0 THEN NULL
                ELSE sum(quantity * unit_cost)::bigint
              END AS cogs
         FROM received_lines
        GROUP BY order_id, member_id, period_id
     )
     SELECT member_id, period_id,
            count(*)::int AS order_count,
            sum(quantity)::int AS quantity,
            sum(revenue)::bigint AS revenue,
            sum(cogs)::bigint AS cogs,
            count(*) FILTER (WHERE cogs IS NULL)::int AS missing_cost_orders
       FROM per_order
      WHERE period_id = ANY($1)
      GROUP BY member_id, period_id
      ORDER BY member_id, period_id`,
    [
      periodIds,
      memberIds,
      approvedRange?.start || null,
      approvedRange?.end || null,
    ],
  );
  return rows.map((row) => ({
    memberId: row.member_id,
    periodId: row.period_id,
    orderCount: row.order_count,
    quantity: row.quantity,
    revenue: Number(row.revenue),
    cogs: row.cogs == null ? null : Number(row.cogs),
    missingCostOrders: row.missing_cost_orders,
  }));
}
async function memberOrderRevenueDetails(
  executor,
  periodIds,
  memberId,
  approvedRange = null,
) {
  const rows = await many(
    executor,
    `WITH lines AS (
       SELECT o.id AS order_id, o.member_id, o.member_name, o.status,
              o.created_at, o.approved_at, o.order_week_number,
              COALESCE(
                to_char(o.order_week_start, 'YYYY-MM-DD'),
                to_char(
                  date_trunc(
                    'week',
                    COALESCE(o.approved_at, o.created_at)
                      AT TIME ZONE 'Asia/Ho_Chi_Minh'
                  ),
                  'YYYY-MM-DD'
                )
              ) AS period_id,
              item->>'productId' AS product_id,
              COALESCE(NULLIF(item->>'productName', ''), 'Sản phẩm đã xóa') AS product_name,
              COALESCE((item->>'receivedQuantity')::int, 0) AS quantity,
              COALESCE((item->>'quantity')::int, 0) AS ordered_quantity,
              (item->>'price')::bigint AS price,
              (item->>'unitCost')::bigint AS unit_cost
         FROM orders o
         CROSS JOIN LATERAL jsonb_array_elements(o.items) item
        WHERE o.schema_version = 1
          AND o.deleted_at IS NULL
          AND o.status IN ('RECEIVED', 'RECEIVED_SHORT')
          AND o.member_id = $2
          AND ($3::timestamptz IS NULL OR COALESCE(o.approved_at, o.created_at) >= $3)
          AND ($4::timestamptz IS NULL OR COALESCE(o.approved_at, o.created_at) < $4)
          AND jsonb_typeof(item) = 'object'
          AND item ? 'productId'
          AND (item->>'quantity') ~ '^[0-9]{1,9}$'
          AND COALESCE(item->>'receivedQuantity', '0') ~ '^[0-9]{1,9}$'
          AND (item->>'price') ~ '^[0-9]{1,15}$'
     )
     SELECT order_id, member_id, member_name, period_id, status,
            created_at, approved_at, order_week_number,
            product_id, product_name,
            sum(quantity)::int AS quantity,
            sum(ordered_quantity)::int AS ordered_quantity,
            price,
            sum(quantity * price)::bigint AS amount,
            CASE
              WHEN count(*) FILTER (WHERE quantity > 0 AND unit_cost IS NULL) > 0 THEN NULL
              ELSE sum(quantity * unit_cost)::bigint
            END AS cogs
       FROM lines
      WHERE period_id = ANY($1)
      GROUP BY order_id, member_id, member_name, period_id, status,
               created_at, approved_at, order_week_number,
               product_id, product_name, price
      ORDER BY period_id, created_at, order_id, product_name`,
    [
      periodIds,
      memberId,
      approvedRange?.start || null,
      approvedRange?.end || null,
    ],
  );
  return rows.map((row) => ({
    orderId: row.order_id,
    memberId: row.member_id,
    memberName: row.member_name,
    periodId: row.period_id,
    status: row.status,
    createdAt: row.created_at,
    approvedAt: row.approved_at,
    orderWeekNumber: row.order_week_number,
    productId: row.product_id,
    productName: row.product_name,
    quantity: row.quantity,
    orderedQuantity: row.ordered_quantity,
    price: Number(row.price),
    amount: Number(row.amount),
    cogs: row.cogs == null ? null : Number(row.cogs),
  }));
}
async function orderMemberIdsByWeek(executor, periodIds, createdRange = {}) {
  const rows = await many(
    executor,
    `SELECT DISTINCT ${orderWeekSql("o")} AS period_id, o.member_id
       FROM orders o
      WHERE o.schema_version = 1
        AND ${orderWeekSql("o")} = ANY($1)
        AND o.status NOT IN ('REJECTED', 'CANCELLED')
        AND ($2::timestamptz IS NULL OR o.created_at >= $2)
        AND ($3::timestamptz IS NULL OR o.created_at < $3)`,
    [periodIds, createdRange?.start || null, createdRange?.end || null],
  );
  return rows.map((row) => ({
    periodId: row.period_id,
    memberId: row.member_id,
  }));
}
async function unreceivedOrdersByWeek(executor, periodIds, createdRange = {}) {
  const rows = await many(
    executor,
    `WITH lines AS (
       SELECT o.id AS order_id, ${orderWeekSql("o")} AS period_id,
              o.member_id, o.member_name, o.status, o.created_at,
              item->>'productId' AS product_id,
              item->>'productName' AS snapshot_name,
              (item->>'quantity')::int AS quantity,
              COALESCE((item->>'receivedQuantity')::int, 0) AS received_quantity
         FROM orders o
         CROSS JOIN LATERAL jsonb_array_elements(o.items) item
        WHERE o.schema_version = 1
          AND o.status IN ('APPROVED', 'PARTIALLY_RECEIVED')
          AND ${orderWeekSql("o")} = ANY($1)
          AND ($2::timestamptz IS NULL OR o.created_at >= $2)
          AND ($3::timestamptz IS NULL OR o.created_at < $3)
          AND jsonb_typeof(item) = 'object'
          AND item ? 'productId'
          AND (item->>'quantity') ~ '^[0-9]{1,9}$'
          AND COALESCE(item->>'receivedQuantity', '0') ~ '^[0-9]{1,9}$'
     )
     SELECT l.period_id, l.order_id, l.member_id,
            COALESCE(NULLIF(l.member_name, ''), u.name, 'Khách đã xóa') AS member_name,
            COALESCE(u.group_name, '') AS group_name,
            l.status, l.created_at,
            sum(l.quantity)::int AS ordered_quantity,
            sum(l.received_quantity)::int AS received_quantity,
            sum(GREATEST(l.quantity - l.received_quantity, 0))::int AS remaining_quantity,
            jsonb_agg(
              jsonb_build_object(
                'productId', l.product_id,
                'productName', COALESCE(p.name, NULLIF(l.snapshot_name, ''), 'Sản phẩm đã xóa'),
                'quantity', l.quantity,
                'receivedQuantity', l.received_quantity,
                'remainingQuantity', GREATEST(l.quantity - l.received_quantity, 0)
              )
              ORDER BY COALESCE(p.name, l.snapshot_name, ''), l.product_id
            ) AS lines
       FROM lines l
       LEFT JOIN products p ON p.id = l.product_id
       LEFT JOIN users u ON u.id = l.member_id
      GROUP BY l.period_id, l.order_id, l.member_id, u.name, u.group_name,
               l.member_name, l.status, l.created_at
     HAVING sum(GREATEST(l.quantity - l.received_quantity, 0)) > 0
      ORDER BY l.period_id, member_name, l.created_at, l.order_id`,
    [periodIds, createdRange?.start || null, createdRange?.end || null],
  );
  return rows.map((row) => ({
    periodId: row.period_id,
    orderId: row.order_id,
    memberId: row.member_id,
    memberName: row.member_name,
    group: row.group_name,
    status: row.status,
    createdAt: row.created_at,
    orderedQuantity: row.ordered_quantity,
    receivedQuantity: row.received_quantity,
    remainingQuantity: row.remaining_quantity,
    lines: row.lines || [],
  }));
}
async function receivedOrdersByWeek(executor, periodIds, createdRange = {}) {
  const rows = await many(
    executor,
    `WITH lines AS (
       SELECT o.id AS order_id, ${orderWeekSql("o")} AS period_id,
              o.member_id, o.member_name, o.status, o.created_at, o.deleted_at,
              item->>'productId' AS product_id,
              item->>'productName' AS snapshot_name,
              (item->>'quantity')::int AS quantity,
              COALESCE((item->>'receivedQuantity')::int, 0) AS received_quantity
         FROM orders o
         CROSS JOIN LATERAL jsonb_array_elements(o.items) item
        WHERE o.schema_version = 1
          AND ${orderWeekSql("o")} = ANY($1)
          AND ($2::timestamptz IS NULL OR o.created_at >= $2)
          AND ($3::timestamptz IS NULL OR o.created_at < $3)
          AND jsonb_typeof(item) = 'object'
          AND item ? 'productId'
          AND (item->>'quantity') ~ '^[0-9]{1,9}$'
          AND COALESCE(item->>'receivedQuantity', '0') ~ '^[0-9]{1,9}$'
     ),
     received_orders AS (
       SELECT l.period_id, l.order_id, l.member_id,
              max(l.member_name) AS member_name,
              max(l.status) AS status,
              max(l.created_at) AS created_at,
              max(l.deleted_at) AS deleted_at,
              sum(l.quantity)::int AS ordered_quantity,
              sum(l.received_quantity)::int AS received_quantity
         FROM lines l
        GROUP BY l.period_id, l.order_id, l.member_id
       HAVING sum(l.received_quantity) > 0
     ),
     receipt_info AS (
       SELECT r.order_id,
              count(*)::int AS receipt_count,
              min(r.effective_at) AS first_received_at,
              max(r.effective_at) AS last_received_at,
              array_agg(
                DISTINCT to_char(
                  date_trunc(
                    'week',
                    r.effective_at AT TIME ZONE 'Asia/Ho_Chi_Minh'
                  ),
                  'YYYY-MM-DD'
                )
              ) AS received_weeks
         FROM receipts r
         JOIN received_orders ro ON ro.order_id = r.order_id
        WHERE NOT EXISTS (
                SELECT 1 FROM receipt_voids v WHERE v.receipt_id = r.id
              )
        GROUP BY r.order_id
     )
     SELECT ro.period_id, ro.order_id, ro.member_id,
            COALESCE(NULLIF(ro.member_name, ''), u.name, 'Khách đã xóa') AS member_name,
            COALESCE(u.group_name, '') AS group_name,
            ro.status, ro.created_at, ro.deleted_at,
            ro.ordered_quantity, ro.received_quantity,
            ri.receipt_count, ri.first_received_at, ri.last_received_at,
            ri.received_weeks,
            jsonb_agg(
              jsonb_build_object(
                'productId', l.product_id,
                'productName', COALESCE(p.name, NULLIF(l.snapshot_name, ''), 'Sản phẩm đã xóa'),
                'quantity', l.quantity,
                'receivedQuantity', l.received_quantity
              )
              ORDER BY COALESCE(p.name, l.snapshot_name, ''), l.product_id
            ) AS lines
       FROM received_orders ro
       JOIN lines l ON l.order_id = ro.order_id
       JOIN receipt_info ri ON ri.order_id = ro.order_id
       LEFT JOIN products p ON p.id = l.product_id
       LEFT JOIN users u ON u.id = ro.member_id
      GROUP BY ro.period_id, ro.order_id, ro.member_id, ro.member_name,
               ro.status, ro.created_at, ro.deleted_at, ro.ordered_quantity,
               ro.received_quantity, u.name, u.group_name, ri.receipt_count,
               ri.first_received_at, ri.last_received_at, ri.received_weeks
      ORDER BY ro.period_id, member_name, ro.created_at, ro.order_id`,
    [periodIds, createdRange?.start || null, createdRange?.end || null],
  );
  return rows.map((row) => ({
    periodId: row.period_id,
    orderId: row.order_id,
    memberId: row.member_id,
    memberName: row.member_name,
    group: row.group_name,
    status: row.status,
    archived: !!row.deleted_at,
    createdAt: row.created_at,
    receiptCount: row.receipt_count,
    firstReceivedAt: row.first_received_at,
    lastReceivedAt: row.last_received_at,
    receivedWeeks: (row.received_weeks || []).sort(),
    orderedQuantity: row.ordered_quantity,
    receivedQuantity: row.received_quantity,
    remainingQuantity: ["APPROVED", "PARTIALLY_RECEIVED"].includes(row.status)
      ? Math.max(row.ordered_quantity - row.received_quantity, 0)
      : 0,
    shortfallQuantity:
      row.status === "RECEIVED_SHORT"
        ? Math.max(row.ordered_quantity - row.received_quantity, 0)
        : 0,
    lines: row.lines || [],
  }));
}
async function giftSummaryByWeek(executor, periodIds, createdRange = {}) {
  const rows = await many(
    executor,
    `WITH lines AS (
       SELECT ${orderWeekSql("o")} AS period_id, o.id AS order_id,
              o.member_id, o.member_name, o.created_at,
              NULLIF(g.value->>'giftItemId', '') AS gift_item_id,
              NULLIF(btrim(g.value->>'giftName'), '') AS snapshot_name,
              (g.value->>'quantity')::int AS quantity
         FROM orders o
         CROSS JOIN LATERAL jsonb_array_elements(
           COALESCE(o.gifts, '[]'::jsonb)
         ) g(value)
        WHERE o.schema_version = 1
          AND o.deleted_at IS NULL
          AND o.status NOT IN ('REJECTED', 'CANCELLED')
          AND ${orderWeekSql("o")} = ANY($1)
          AND ($2::timestamptz IS NULL OR o.created_at >= $2)
          AND ($3::timestamptz IS NULL OR o.created_at < $3)
          AND jsonb_typeof(g.value) = 'object'
          AND (g.value->>'quantity') ~ '^[0-9]{1,9}$'
          AND (g.value->>'quantity')::int > 0
          AND (
            NULLIF(g.value->>'giftItemId', '') IS NOT NULL
            OR NULLIF(btrim(g.value->>'giftName'), '') IS NOT NULL
          )
     )
     SELECT l.period_id, l.order_id, l.member_id,
            COALESCE(NULLIF(l.member_name, ''), u.name, 'Khách đã xóa') AS member_name,
            COALESCE(u.group_name, '') AS group_name,
            l.gift_item_id, l.snapshot_name,
            COALESCE(gi.name, NULLIF(l.snapshot_name, ''), 'Quà tặng đã xóa') AS gift_name,
            l.quantity
       FROM lines l
       LEFT JOIN gift_items gi ON gi.id = l.gift_item_id
       LEFT JOIN users u ON u.id = l.member_id
      ORDER BY l.period_id, gift_name, l.order_id, l.member_id`,
    [periodIds, createdRange?.start || null, createdRange?.end || null],
  );
  return rows.map((row) => ({
    periodId: row.period_id,
    orderId: row.order_id,
    memberId: row.member_id,
    memberName: row.member_name,
    group: row.group_name || "",
    giftItemId: row.gift_item_id || null,
    snapshotName: row.snapshot_name || "",
    giftName: row.gift_name,
    quantity: Number(row.quantity),
  }));
}
async function syncOrderItemProductName(executor, { productId, productName }) {
  const rows = await many(
    executor,
    `UPDATE orders o
        SET items = (
              SELECT jsonb_agg(
                       CASE
                         WHEN item->>'productId' = $1::text
                           THEN jsonb_set(item, '{productName}', to_jsonb($2::text), false)
                         ELSE item
                       END
                       ORDER BY ordinality
                     )
                FROM jsonb_array_elements(o.items)
                     WITH ORDINALITY AS line(item, ordinality)
            ),
            version = version + 1,
            updated_at = now()
      WHERE o.schema_version = 1
        AND o.status IN ('PENDING', 'APPROVED', 'PARTIALLY_RECEIVED')
        AND o.items @> jsonb_build_array(jsonb_build_object('productId', $1::text))
      RETURNING o.id`,
    [productId, productName],
  );
  return rows.length;
}

async function createReceipt(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO receipts (id, order_id, member_id, product_id, product_name, quantity, price, unit_cost, effective_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [
      objectId(),
      data.orderId,
      data.memberId,
      data.productId,
      data.productName,
      data.quantity,
      data.price,
      data.unitCost,
      data.effectiveAt,
    ],
  );
  return receiptRow(row);
}
async function getReceiptForUpdate(executor, id) {
  return receiptRow(
    await one(executor, "SELECT * FROM receipts WHERE id = $1 FOR UPDATE", [id]),
  );
}
async function listReceiptsByMember(executor, memberId) {
  const rows = await many(
    executor,
    `SELECT r.* FROM receipts r
      WHERE r.member_id = $1
        AND NOT EXISTS (SELECT 1 FROM receipt_voids v WHERE v.receipt_id = r.id)
      ORDER BY r.effective_at, r.id`,
    [memberId],
  );
  return rows.map(receiptRow);
}
async function listReceiptsByOrder(executor, orderId) {
  const rows = await many(
    executor,
    `SELECT r.*, v.id AS void_id, v.reason AS void_reason,
       v.effective_at AS void_effective_at, v.created_at AS voided_at
     FROM receipts r
     LEFT JOIN receipt_voids v ON v.receipt_id = r.id
     WHERE r.order_id = $1
     ORDER BY r.effective_at, r.id`,
    [orderId],
  );
  return rows.map((row) => ({
    ...receiptRow(row),
    voided: !!row.void_id,
    voidReason: row.void_reason,
    voidEffectiveAt: row.void_effective_at,
    voidedAt: row.voided_at,
  }));
}
async function getReceiptVoid(executor, receiptId) {
  return receiptVoidRow(
    await one(executor, "SELECT * FROM receipt_voids WHERE receipt_id = $1", [
      receiptId,
    ]),
  );
}
async function createReceiptVoid(executor, data) {
  return receiptVoidRow(
    await one(
      executor,
      `INSERT INTO receipt_voids (id, receipt_id, order_id, member_id, product_id,
         quantity, reason, actor_id, effective_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
      [
        objectId(),
        data.receiptId,
        data.orderId,
        data.memberId,
        data.productId,
        data.quantity,
        data.reason,
        data.actorId || null,
        data.effectiveAt,
      ],
    ),
  );
}
async function listActiveReceiptBalancesForAdjustment(
  executor,
  orderId,
  productId,
) {
  const rows = await many(
    executor,
    `SELECT r.*,
            COALESCE(sum(m.sellable_delta), 0)::int AS adjustment_delta
       FROM receipts r
       LEFT JOIN movements m
         ON m.lot_id = r.id AND m.kind = 'RECEIPT_ADJUSTMENT'
      WHERE r.order_id = $1
        AND r.product_id = $2
        AND NOT EXISTS (SELECT 1 FROM receipt_voids v WHERE v.receipt_id = r.id)
      GROUP BY r.id
      ORDER BY r.effective_at DESC, r.id DESC`,
    [orderId, productId],
  );
  return rows.map((row) => ({
    ...receiptRow(row),
    adjustmentDelta: Number(row.adjustment_delta || 0),
  }));
}
async function countReceiptAdjustments(executor, receiptId) {
  const row = await one(
    executor,
    `SELECT count(*)::int AS count
       FROM movements
      WHERE lot_id = $1 AND kind = 'RECEIPT_ADJUSTMENT'`,
    [receiptId],
  );
  return row.count;
}
async function createOrderReceiptLog(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO order_receipt_logs
       (id, order_id, member_id, member_name, actor_id, actor_name, action,
        reason, before, after)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
    [
      data.id || objectId(),
      data.orderId,
      data.memberId,
      data.memberName || "",
      data.actorId || null,
      data.actorName || "",
      data.action,
      data.reason,
      json(data.before),
      json(data.after),
    ],
  );
  return orderReceiptLogRow(row);
}
function receiptLogFilter(filters, params) {
  const clauses = [];
  if (filters.weekId) {
    params.push(filters.weekId);
    clauses.push(`o.order_week_id = $${params.length}`);
  }
  if (filters.action) {
    params.push(filters.action);
    clauses.push(`l.action = $${params.length}`);
  }
  if (filters.search) {
    params.push(`%${filters.search}%`);
    const idx = params.length;
    clauses.push(
      `(l.actor_name ILIKE $${idx} OR l.member_name ILIKE $${idx} OR l.reason ILIKE $${idx} OR l.order_id ILIKE $${idx} OR l.before::text ILIKE $${idx} OR l.after::text ILIKE $${idx})`,
    );
  }
  if (filters.fromDate) {
    params.push(filters.fromDate);
    clauses.push(
      `l.created_at >= ($${params.length}::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`,
    );
  }
  if (filters.toDate) {
    params.push(filters.toDate);
    clauses.push(
      `l.created_at < (($${params.length}::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')`,
    );
  }
  return clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
}
async function listOrderReceiptLogs(executor, { limit, offset, ...filters }) {
  const params = [];
  const where = receiptLogFilter(filters, params);
  params.push(offset, limit);
  const rows = await many(
    executor,
    `SELECT l.*, o.order_week_number, o.order_week_start, o.order_week_end
       FROM order_receipt_logs l
       LEFT JOIN orders o ON o.id = l.order_id
      ${where}
      ORDER BY l.created_at DESC, l.id DESC
      OFFSET $${params.length - 1} LIMIT $${params.length}`,
    params,
  );
  return rows.map(orderReceiptLogRow);
}
async function countOrderReceiptLogs(executor, filters = {}) {
  const params = [];
  const where = receiptLogFilter(filters, params);
  const row = await one(
    executor,
    `SELECT count(*)::int AS count
       FROM order_receipt_logs l
       LEFT JOIN orders o ON o.id = l.order_id
      ${where}`,
    params,
  );
  return row.count;
}
async function activeReportReferencesLot(executor, lotId) {
  return reportRow(
    await one(
      executor,
      `SELECT * FROM reports
       WHERE status IN ('PENDING', 'APPROVED')
         AND lines @> jsonb_build_array(jsonb_build_object('lotId', $1::text))
       ORDER BY created_at, id LIMIT 1`,
      [lotId],
    ),
  );
}

async function createReport(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO reports (id, member_id, member_name, period_id, lines, notes, status, version, replaces_id, submitted_at, approved_at, schema_version)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1) RETURNING *`,
    [
      objectId(),
      data.memberId,
      data.memberName,
      data.periodId,
      json(data.lines),
      data.notes || "",
      data.status || "PENDING",
      data.version || 0,
      data.replacesId || null,
      data.submittedAt || null,
      data.approvedAt || null,
    ],
  );
  return reportRow(row);
}
async function getReportForUpdate(executor, id) {
  return reportRow(
    await one(executor, "SELECT * FROM reports WHERE id = $1 FOR UPDATE", [id]),
  );
}
async function saveReport(executor, report) {
  const row = await one(
    executor,
    `UPDATE reports SET lines = $2, notes = $3, status = $4, version = $5,
       approved_at = $6, updated_at = now() WHERE id = $1 RETURNING *`,
    [
      report.id,
      json(report.lines),
      report.notes,
      report.status,
      report.version,
      report.approvedAt || null,
    ],
  );
  return reportRow(row);
}
async function listReports(executor, { memberId, limit, offset }) {
  const rows = await many(
    executor,
    `SELECT * FROM reports WHERE schema_version = 1 ${memberId ? "AND member_id = $3" : ""}
     ORDER BY created_at DESC, id DESC OFFSET $1 LIMIT $2`,
    memberId ? [offset, limit, memberId] : [offset, limit],
  );
  return rows.map(reportRow);
}
async function countLegacyReports(executor) {
  const row = await one(
    executor,
    "SELECT count(*)::int AS count FROM reports WHERE schema_version IS DISTINCT FROM 1",
  );
  return row.count;
}
async function pendingReportExists(executor, { periodId, memberId }) {
  const clauses = ["status = 'PENDING'", "schema_version = 1"];
  const params = [];
  if (periodId) {
    params.push(periodId);
    clauses.push(`period_id = $${params.length}`);
  }
  if (memberId) {
    params.push(memberId);
    clauses.push(`member_id = $${params.length}`);
  }
  const row = await one(
    executor,
    `SELECT 1 AS found FROM reports WHERE ${clauses.join(" AND ")} LIMIT 1`,
    params,
  );
  return !!row;
}

async function createMovement(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO movements (id, product_id, lot_id, member_id, source_id, kind,
       sellable_delta, damaged_delta, sold, damaged, gift_good, gift_damaged,
       revenue, cogs, damage_cost, gift_cost, effective_at, period_id, actor_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) RETURNING *`,
    [
      objectId(),
      data.productId || null,
      data.lotId || null,
      data.memberId || null,
      data.sourceId || null,
      data.kind,
      data.sellableDelta || 0,
      data.damagedDelta || 0,
      data.sold || 0,
      data.damaged || 0,
      data.giftGood || 0,
      data.giftDamaged || 0,
      data.revenue || 0,
      data.cogs ?? null,
      data.damageCost ?? null,
      data.giftCost ?? null,
      data.effectiveAt,
      data.periodId || null,
      data.actorId || null,
    ],
  );
  return movementRow(row);
}
async function listMovementsByMember(executor, memberId) {
  const rows = await many(
    executor,
    "SELECT * FROM movements WHERE member_id = $1 ORDER BY effective_at, id",
    [memberId],
  );
  return rows.map(movementRow);
}
async function listMovementsBySourceKind(executor, sourceId, kind) {
  const rows = await many(
    executor,
    "SELECT * FROM movements WHERE source_id = $1 AND kind = $2 ORDER BY effective_at, id",
    [sourceId, kind],
  );
  return rows.map(movementRow);
}
async function countMovementsBySource(executor, sourceId) {
  const row = await one(
    executor,
    "SELECT count(*)::int AS count FROM movements WHERE source_id = $1",
    [sourceId],
  );
  return row.count;
}
async function listWarehouseCostMovements(executor, first, last) {
  const rows = await many(
    executor,
    `SELECT sold, damaged, gift_good, gift_damaged, revenue, cogs, damage_cost, gift_cost
     FROM movements WHERE member_id IS NULL AND kind = 'WAREHOUSE_ACTIVITY'
       AND effective_at >= $1 AND effective_at < $2`,
    [first, last],
  );
  return rows.map(movementRow);
}

async function openPeriod(executor, key) {
  const row = await one(
    executor,
    `INSERT INTO periods (id, status, revision) VALUES ($1, 'OPEN', 1)
     ON CONFLICT (id) DO UPDATE SET revision = periods.revision + 1, updated_at = now()
     RETURNING *`,
    [key],
  );
  return periodRow(row);
}
async function getPeriod(executor, id) {
  return periodRow(await one(executor, "SELECT * FROM periods WHERE id = $1", [id]));
}
async function getPeriodForUpdate(executor, id) {
  return periodRow(
    await one(executor, "SELECT * FROM periods WHERE id = $1 FOR UPDATE", [id]),
  );
}
async function getPeriods(executor, keys) {
  const rows = await many(executor, "SELECT * FROM periods WHERE id = ANY($1)", [
    keys,
  ]);
  return rows.map(periodRow);
}
async function savePeriod(executor, period) {
  const row = await one(
    executor,
    "UPDATE periods SET status = $2, revision = $3, closed_at = $4, updated_at = now() WHERE id = $1 RETURNING *",
    [period.id, period.status, period.revision, period.closedAt || null],
  );
  return periodRow(row);
}
async function laterClosedPeriodExists(executor, key) {
  return !!(await one(
    executor,
    "SELECT 1 AS found FROM periods WHERE id > $1 AND status = 'CLOSED' LIMIT 1",
    [key],
  ));
}

async function upsertMemberPeriod(executor, { memberId, key, group }) {
  const id = `${memberId}:${key}`;
  await many(
    executor,
    `INSERT INTO member_periods (id, member_id, period_id, complete, target_revenue, group_name)
     VALUES ($1, $2, $3, false, NULL, $4) ON CONFLICT (id) DO NOTHING`,
    [id, memberId, key, group || "Chưa phân nhóm"],
  );
  return memberPeriodRow(
    await one(executor, "SELECT * FROM member_periods WHERE id = $1 FOR UPDATE", [
      id,
    ]),
  );
}
async function getMemberPeriods(executor, { memberIds, keys }) {
  const rows = await many(
    executor,
    "SELECT * FROM member_periods WHERE member_id = ANY($1) AND period_id = ANY($2)",
    [memberIds, keys],
  );
  return rows.map(memberPeriodRow);
}
async function saveMemberPeriod(executor, state) {
  const row = await one(
    executor,
    `UPDATE member_periods SET extension_until = $2, extension_reason = $3,
       complete = $4, completed_at = $5, target_revenue = $6, group_name = $7, updated_at = now()
     WHERE id = $1 RETURNING *`,
    [
      state.id,
      state.extensionUntil || null,
      state.extensionReason || null,
      state.complete === true,
      state.completedAt || null,
      state.targetRevenue ?? null,
      state.group || "Chưa phân nhóm",
    ],
  );
  return memberPeriodRow(row);
}
async function invalidateMemberPeriodsAfter(executor, { memberId, key }) {
  await many(
    executor,
    "UPDATE member_periods SET complete = false, completed_at = NULL, updated_at = now() WHERE member_id = $1 AND period_id > $2",
    [memberId, key],
  );
}

async function listKpiPhases(executor, { limit = 200, offset = 0 } = {}) {
  const rows = await many(
    executor,
    `SELECT * FROM kpi_phases ORDER BY start_period DESC, id DESC LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return rows.map(kpiPhaseRow);
}
async function getKpiPhaseForUpdate(executor, id) {
  return kpiPhaseRow(
    await one(executor, "SELECT * FROM kpi_phases WHERE id = $1 FOR UPDATE", [id]),
  );
}
async function listKpiPhasesOverlapping(executor, { start, end, excludeId }) {
  const rows = await many(
    executor,
    `SELECT * FROM kpi_phases
      WHERE start_period <= $2 AND end_period >= $1
        AND ($3::text IS NULL OR id <> $3)
      ORDER BY start_period`,
    [start, end, excludeId || null],
  );
  return rows.map(kpiPhaseRow);
}
async function createKpiPhase(executor, phase) {
  await many(
    executor,
    `INSERT INTO kpi_phases
       (id, start_period, end_period, weekly_target, reason, created_by, revision)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      phase.id,
      phase.startPeriod,
      phase.endPeriod,
      phase.weeklyTarget,
      phase.reason,
      phase.createdBy || null,
      phase.revision || 0,
    ],
  );
  return getKpiPhaseForUpdate(executor, phase.id);
}
async function saveKpiPhase(executor, phase) {
  const row = await one(
    executor,
    `UPDATE kpi_phases SET start_period = $2, end_period = $3, weekly_target = $4,
       reason = $5, revision = $6, updated_at = now()
     WHERE id = $1 RETURNING *`,
    [
      phase.id,
      phase.startPeriod,
      phase.endPeriod,
      phase.weeklyTarget,
      phase.reason,
      phase.revision,
    ],
  );
  return kpiPhaseRow(row);
}
async function getKpiSnapshots(executor, keys) {
  const rows = await many(
    executor,
    "SELECT * FROM kpi_snapshots WHERE period_id = ANY($1)",
    [keys],
  );
  return rows.map(kpiSnapshotRow);
}
async function insertKpiSnapshots(executor, entries) {
  if (!entries.length) return [];
  await many(
    executor,
    `INSERT INTO kpi_snapshots (period_id, weekly_target, phase_id)
     SELECT * FROM UNNEST($1::text[], $2::bigint[], $3::text[])
     ON CONFLICT (period_id) DO NOTHING`,
    [
      entries.map((e) => e.periodId),
      entries.map((e) => e.weeklyTarget),
      entries.map((e) => e.phaseId),
    ],
  );
  return getKpiSnapshots(
    executor,
    entries.map((e) => e.periodId),
  );
}

async function bumpGuard(executor, id) {
  return one(
    executor,
    `INSERT INTO system_guards (id, revision) VALUES ($1, 1)
     ON CONFLICT (id) DO UPDATE SET revision = system_guards.revision + 1, updated_at = now()
     RETURNING *`,
    [id],
  );
}

async function claimCommand(executor, { id, requestHash }) {
  return one(
    executor,
    `INSERT INTO commands (id, request_hash) VALUES ($1, $2)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [id, requestHash],
  );
}
async function getCommand(executor, id) {
  return one(executor, "SELECT * FROM commands WHERE id = $1", [id]);
}
async function saveCommandResult(executor, id, result) {
  return one(
    executor,
    "UPDATE commands SET result = $2 WHERE id = $1 RETURNING id",
    [id, result == null ? null : JSON.stringify(result)],
  );
}
async function insertAudit(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO audit_events (id, actor_id, action, source_id, reason, after)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [
      objectId(),
      data.actorId || null,
      data.action || null,
      data.sourceId || null,
      data.reason || null,
      data.after == null ? null : JSON.stringify(data.after),
    ],
  );
  return auditRow(row);
}
async function listAudit(executor, { limit, offset }) {
  const rows = await many(
    executor,
    "SELECT * FROM audit_events ORDER BY created_at DESC, id DESC OFFSET $1 LIMIT $2",
    [offset, limit],
  );
  return rows.map(auditRow);
}

async function listStatements(executor, { tagId, limit, offset }) {
  const rows = await many(
    executor,
    `SELECT * FROM statements WHERE voided = false ${tagId ? "AND $3 = ANY(tags)" : ""}
     ORDER BY created_at DESC, id DESC OFFSET $1 LIMIT $2`,
    tagId ? [offset, limit, tagId] : [offset, limit],
  );
  return rows.map(statementRow);
}
async function getStatementByReference(executor, reference) {
  return statementRow(
    await one(executor, "SELECT * FROM statements WHERE reference = $1", [reference]),
  );
}
async function createStatement(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO statements (id, transaction_date, type, amount, partner_name, description, reference, tags)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
    [
      objectId(),
      data.transactionDate,
      data.type,
      data.amount,
      data.partnerName,
      data.description || "",
      data.reference,
      data.tags || [],
    ],
  );
  return statementRow(row);
}
async function voidStatement(executor, id) {
  return statementRow(
    await one(
      executor,
      "UPDATE statements SET voided = true, updated_at = now() WHERE id = $1 AND voided = false RETURNING *",
      [id],
    ),
  );
}
async function cashSummary(executor, tagId) {
  const row = await one(
    executor,
    `SELECT coalesce(sum(amount) FILTER (WHERE type = 'IN'), 0)::bigint AS cash_in,
            coalesce(sum(amount) FILTER (WHERE type = 'OUT'), 0)::bigint AS cash_out
     FROM statements WHERE voided = false ${tagId ? "AND $1 = ANY(tags)" : ""}`,
    tagId ? [tagId] : [],
  );
  return { cashIn: Number(row.cash_in), cashOut: Number(row.cash_out) };
}

async function listTags(executor, { limit, offset, includeInactive = false }) {
  const rows = await many(
    executor,
    `SELECT * FROM tags ${includeInactive ? "" : "WHERE active = true"}
     ORDER BY active DESC, created_at DESC, id DESC OFFSET $1 LIMIT $2`,
    [offset, limit],
  );
  return rows.map(tagRow);
}
async function activeTagExists(executor, id) {
  return !!(await one(
    executor,
    "SELECT 1 AS found FROM tags WHERE id = $1 AND active = true",
    [id],
  ));
}
async function createTag(executor, data) {
  return tagRow(
    await one(
      executor,
      "INSERT INTO tags (id, name, color) VALUES ($1, $2, $3) RETURNING *",
      [objectId(), data.name, data.color || "green"],
    ),
  );
}
async function updateTag(executor, id, patch) {
  return tagRow(
    await one(
      executor,
      `UPDATE tags SET name = COALESCE($2, name), active = COALESCE($3, active), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, patch.name ?? null, patch.active ?? null],
    ),
  );
}
async function listGroups(executor, { limit, offset }) {
  const rows = await many(
    executor,
    "SELECT * FROM groups WHERE active = true ORDER BY created_at DESC, id DESC OFFSET $1 LIMIT $2",
    [offset, limit],
  );
  return rows.map(groupRow);
}
async function createGroup(executor, data) {
  return groupRow(
    await one(
      executor,
      `INSERT INTO groups (id, name, color) VALUES ($1, $2, $3)
       ON CONFLICT (name) DO UPDATE
         SET color = EXCLUDED.color, active = true, updated_at = now()
       RETURNING *`,
      [objectId(), data.name, data.color || "green"],
    ),
  );
}
async function updateGroup(executor, id, patch) {
  return groupRow(
    await one(
      executor,
      `UPDATE groups SET name = COALESCE($2, name), active = COALESCE($3, active), updated_at = now()
       WHERE id = $1 RETURNING *`,
      [id, patch.name ?? null, patch.active ?? null],
    ),
  );
}

async function listTaskAssignees(executor, taskId) {
  return many(
    executor,
    `SELECT u.id, u.name
       FROM task_assignees ta
       JOIN users u ON u.id = ta.user_id
      WHERE ta.task_id = $1
      ORDER BY u.name ASC, u.id ASC`,
    [taskId],
  );
}
async function replaceTaskAssignees(executor, taskId, userIds = []) {
  await many(executor, "DELETE FROM task_assignees WHERE task_id = $1", [
    taskId,
  ]);
  if (userIds.length) {
    await many(
      executor,
      `INSERT INTO task_assignees (task_id, user_id)
       SELECT $1, assignee_id FROM unnest($2::text[]) AS assignee(assignee_id)
       ON CONFLICT DO NOTHING`,
      [taskId, userIds],
    );
  }
  return listTaskAssignees(executor, taskId);
}
async function listTasks(executor, { limit, offset }) {
  const rows = await many(
    executor,
    `SELECT t.*, COALESCE((
       SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name) ORDER BY u.name ASC, u.id ASC)
         FROM task_assignees ta
         JOIN users u ON u.id = ta.user_id
        WHERE ta.task_id = t.id
     ), '[]'::jsonb) AS assignees
       FROM tasks t
      WHERE t.active = true
      ORDER BY t.created_at DESC, t.id DESC OFFSET $1 LIMIT $2`,
    [offset, limit],
  );
  return rows.map(taskRow);
}
async function createTask(executor, data) {
  const row = await one(
    executor,
    `INSERT INTO tasks (id, title, description, creator_id, status, priority, due_date)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [
      objectId(),
      data.title,
      data.description || "",
      data.creator || null,
      data.status || "TODO",
      data.priority || "MEDIUM",
      data.dueDate || null,
    ],
  );
  const assignees = await replaceTaskAssignees(
    executor,
    row.id,
    data.assignees || [],
  );
  return taskRow({ ...row, assignees });
}
async function updateTask(executor, id, patch) {
  const row = await one(
    executor,
    `UPDATE tasks SET status = COALESCE($2, status), active = COALESCE($3, active), updated_at = now()
     WHERE id = $1 RETURNING *`,
    [id, patch.status ?? null, patch.active ?? null],
  );
  if (!row) return null;
  const assignees =
    patch.assignees === undefined
      ? await listTaskAssignees(executor, id)
      : await replaceTaskAssignees(executor, id, patch.assignees);
  return taskRow({ ...row, assignees });
}

async function ping(executor) {
  await executor.query("SELECT 1");
}

module.exports = {
  ping,
  getUserById,
  getUserForUpdate,
  getUserByUsername,
  countUsers,
  countActiveAdmins,
  countUserHistory,
  releaseUsernameClaim,
  usernameExists,
  createUser,
  updateUser,
  archiveUser,
  deleteUserHard,
  bumpTokenVersion,
  bumpInventoryRevision,
  listUsers,
  listMembers,
  getProduct,
  getProductForUpdate,
  listProducts,
  listDeletedProducts,
  countLegacyProducts,
  createProduct,
  saveProduct,
  archiveProduct,
  restoreProduct,
  createProductRevision,
  listProductRevisions,
  countReceiptsByProduct,
  listGiftItems,
  getGiftItem,
  getGiftItemForUpdate,
  createGiftItem,
  saveGiftItem,
  deleteGiftItem,
  restoreGiftItem,
  getAppSetting,
  saveAppSetting,
  listOrderWeeks,
  getOrderWeek,
  getOrderWeekForUpdate,
  getOrderWeekByStart,
  createOrderWeek,
  saveOrderWeek,
  setOrderWeekLock,
  deleteOrderWeek,
  countOrdersByOrderWeek,
  createOrderWeekLog,
  listOrderWeekLogs,
  countOrderWeekLogs,
  createOrder,
  getOrder,
  getOrderForUpdate,
  saveOrder,
  archiveOrder,
  restoreOrder,
  listOrders,
  listArchivedOrders,
  countLegacyOrders,
  approvedOrderStats,
  orderTotalsByWeek,
  kpiOrdersByWeek,
  weeklyOrderRevenue,
  memberOrderRevenueDetails,
  orderMemberIdsByWeek,
  unreceivedOrdersByWeek,
  receivedOrdersByWeek,
  giftSummaryByWeek,
  syncOrderItemProductName,
  createReceipt,
  getReceiptForUpdate,
  listReceiptsByMember,
  listReceiptsByOrder,
  getReceiptVoid,
  createReceiptVoid,
  listActiveReceiptBalancesForAdjustment,
  countReceiptAdjustments,
  createOrderReceiptLog,
  listOrderReceiptLogs,
  countOrderReceiptLogs,
  activeReportReferencesLot,
  createReport,
  getReportForUpdate,
  saveReport,
  listReports,
  countLegacyReports,
  pendingReportExists,
  createMovement,
  listMovementsByMember,
  listMovementsBySourceKind,
  countMovementsBySource,
  listWarehouseCostMovements,
  openPeriod,
  getPeriod,
  getPeriodForUpdate,
  getPeriods,
  savePeriod,
  laterClosedPeriodExists,
  upsertMemberPeriod,
  getMemberPeriods,
  saveMemberPeriod,
  invalidateMemberPeriodsAfter,
  listKpiPhases,
  getKpiPhaseForUpdate,
  listKpiPhasesOverlapping,
  createKpiPhase,
  saveKpiPhase,
  getKpiSnapshots,
  insertKpiSnapshots,
  bumpGuard,
  claimCommand,
  getCommand,
  saveCommandResult,
  insertAudit,
  listAudit,
  listStatements,
  getStatementByReference,
  createStatement,
  voidStatement,
  cashSummary,
  listTags,
  activeTagExists,
  createTag,
  updateTag,
  listGroups,
  createGroup,
  updateGroup,
  listTasks,
  createTask,
  updateTask,
  many,
  one,
};
