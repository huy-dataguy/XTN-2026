require("dotenv").config({ quiet: true });
const fs = require("node:fs");
const { withTransaction, many, disconnect } = require("../src/infrastructure/db");

const args = new Map();
for (const arg of process.argv.slice(2)) {
  const [key, ...rest] = arg.split("=");
  args.set(key, rest.length ? rest.join("=") : true);
}
const before = String(args.get("--before") || "");
const scope = String(args.get("--scope") || "operational");
const apply = args.has("--apply");
const force = args.has("--force");
const noBackup = args.has("--no-backup");
const backupPath = args.get("--backup");
if (!/^\d{4}-\d{2}-\d{2}$/.test(before))
  fail("Dùng --before=YYYY-MM-DD (ngày Việt Nam, không tính ngày đó)");
if (!["operational", "ledger"].includes(scope))
  fail("--scope phải là operational hoặc ledger");
if (apply && !noBackup && !backupPath)
  fail("Cần --backup=/đường/dẫn.json hoặc --no-backup trước khi ghi");
const cutoff = new Date(`${before}T00:00:00+07:00`);
const [year, month, day] = before.split("-").map(Number);
const calendar = new Date(Date.UTC(year, month - 1, day));
if (
  Number.isNaN(cutoff.getTime()) ||
  calendar.getUTCFullYear() !== year ||
  calendar.getUTCMonth() !== month - 1 ||
  calendar.getUTCDate() !== day
)
  fail("Ngày không hợp lệ");

const operationalTables = ["statements", "tasks", "audit_events", "commands"];
const ledgerTables = [
  "orders",
  "receipts",
  "receipt_voids",
  "order_receipt_logs",
  "reports",
  "movements",
  "periods",
  "member_periods",
  "kpi_phases",
  "kpi_snapshots",
];
const tables =
  scope === "ledger"
    ? [...ledgerTables, ...operationalTables]
    : operationalTables;

function fail(message) {
  console.error(message);
  process.exit(1);
}

async function counts(tx) {
  const result = {};
  for (const table of tables) {
    const row = await many(
      tx,
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE created_at < $1)::int AS before_cutoff,
              count(*) FILTER (WHERE created_at >= $1)::int AS after_cutoff
         FROM ${table}`,
      [cutoff],
    );
    result[table] = row[0];
  }
  return result;
}

async function backup(tx) {
  const payload = {
    before: cutoff.toISOString(),
    exportedAt: new Date().toISOString(),
    tables: {},
  };
  for (const table of tables) {
    const rows = await many(
      tx,
      `SELECT row_to_json(t) AS row FROM ${table} t WHERE created_at < $1`,
      [cutoff],
    );
    payload.tables[table] = rows.map((row) => row.row);
  }
  fs.writeFileSync(backupPath, JSON.stringify(payload, null, 2), {
    flag: "wx",
  });
  return Object.fromEntries(
    Object.entries(payload.tables).map(([table, rows]) => [table, rows.length]),
  );
}

async function releaseReservations(tx) {
  return many(
    tx,
    `WITH removed AS (
       SELECT item->>'productId' AS product_id,
              sum(
                GREATEST(
                  (item->>'quantity')::int
                    - COALESCE((item->>'receivedQuantity')::int, 0),
                  0
                )
              )::int AS quantity
         FROM orders o
         CROSS JOIN LATERAL jsonb_array_elements(o.items) item
        WHERE o.created_at < $1
          AND o.schema_version = 1
          AND o.status IN ('PENDING', 'APPROVED', 'PARTIALLY_RECEIVED')
          AND jsonb_typeof(item) = 'object'
          AND item ? 'productId'
          AND (item->>'quantity') ~ '^[0-9]{1,9}$'
          AND COALESCE(item->>'receivedQuantity', '0') ~ '^[0-9]{1,9}$'
        GROUP BY item->>'productId'
     )
     UPDATE products p
        SET reserved = GREATEST(p.reserved - removed.quantity, 0),
            updated_at = now()
       FROM removed
      WHERE p.id = removed.product_id
      RETURNING p.id, p.reserved`,
    [cutoff],
  );
}

async function deleteLedger(tx) {
  await many(
    tx,
    `DELETE FROM movements
      WHERE created_at < $1
         OR source_id IN (SELECT id FROM reports WHERE created_at < $1)
         OR source_id IN (SELECT id FROM receipts WHERE created_at < $1)
         OR source_id IN (
              SELECT r.id FROM receipts r
               WHERE r.order_id IN (SELECT id FROM orders WHERE created_at < $1)
            )`,
    [cutoff],
  );
  await many(
    tx,
    `DELETE FROM receipt_voids
      WHERE created_at < $1
         OR order_id IN (SELECT id FROM orders WHERE created_at < $1)
         OR receipt_id IN (SELECT id FROM receipts WHERE created_at < $1)`,
    [cutoff],
  );
  await many(
    tx,
    `DELETE FROM order_receipt_logs
      WHERE created_at < $1
         OR order_id IN (SELECT id FROM orders WHERE created_at < $1)`,
    [cutoff],
  );
  await many(
    tx,
    `DELETE FROM receipts
      WHERE created_at < $1
         OR order_id IN (SELECT id FROM orders WHERE created_at < $1)`,
    [cutoff],
  );
  await many(tx, "DELETE FROM reports WHERE created_at < $1", [cutoff]);
  await many(tx, "DELETE FROM orders WHERE created_at < $1", [cutoff]);
  await many(tx, "DELETE FROM member_periods WHERE created_at < $1", [cutoff]);
  await many(tx, "DELETE FROM periods WHERE created_at < $1", [cutoff]);
  await many(tx, "DELETE FROM kpi_snapshots WHERE created_at < $1", [cutoff]);
  await many(tx, "DELETE FROM kpi_phases WHERE created_at < $1", [cutoff]);
}

async function deleteOperational(tx) {
  await many(tx, "DELETE FROM statements WHERE created_at < $1", [cutoff]);
  await many(
    tx,
    `DELETE FROM task_assignees
      WHERE task_id IN (SELECT id FROM tasks WHERE created_at < $1)`,
    [cutoff],
  );
  await many(tx, "DELETE FROM tasks WHERE created_at < $1", [cutoff]);
  await many(tx, "DELETE FROM audit_events WHERE created_at < $1", [cutoff]);
  await many(tx, "DELETE FROM commands WHERE created_at < $1", [cutoff]);
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  await withTransaction(async (tx) => {
    const report = {
      event: "cleanup-before",
      before,
      scope,
      apply,
      cutoff: cutoff.toISOString(),
    };
    const beforeCounts = await counts(tx);
    report.before = beforeCounts;
    report.info = (
      await many(
        tx,
        `SELECT
           (SELECT count(*)::int FROM users
             WHERE created_at < $1 AND deleted_at IS NULL) AS users_before,
           (SELECT count(*)::int FROM users
             WHERE created_at >= $1 AND deleted_at IS NULL) AS users_after,
           (SELECT count(*)::int FROM products
             WHERE created_at < $1) AS products_before,
           (SELECT count(*)::int FROM products
             WHERE created_at >= $1) AS products_after`,
        [cutoff],
      )
    )[0];
    report.infoNote =
      "Script không xóa users/products; dùng số liệu này để quyết định xử lý riêng.";
    if (scope === "ledger") {
      const postCutoff = Object.fromEntries(
        Object.entries(beforeCounts)
          .filter(([table]) => ledgerTables.includes(table))
          .map(([table, value]) => [table, value.after_cutoff]),
      );
      report.postCutoffLedgerRows = postCutoff;
      if (!force && Object.values(postCutoff).some((value) => value > 0)) {
        report.blocked =
          "Có dữ liệu sổ kho/đơn/báo cáo từ ngày cắt trở đi; " +
          "xóa dữ liệu trước ngày cắt có thể làm lệch tồn và lịch sử.";
        console.log(JSON.stringify(report, null, 2));
        throw new Error(
          `${report.blocked} Chạy lại với --force sau khi đã đối soát, ` +
            "hoặc dùng --scope=operational.",
        );
      }
    }
    if (!apply) {
      report.dryRun = true;
      console.log(JSON.stringify(report, null, 2));
      return;
    }
    if (!noBackup) report.backup = await backup(tx);
    if (scope === "ledger") {
      report.releasedReservations = await releaseReservations(tx);
      await deleteLedger(tx);
    }
    await deleteOperational(tx);
    report.after = await counts(tx);
    console.log(JSON.stringify(report, null, 2));
  });
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
