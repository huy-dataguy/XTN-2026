require("dotenv").config({ quiet: true });

const { query, withTransaction, disconnect } = require("../src/infrastructure/db");

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const reports = await query("SELECT count(*)::int AS count FROM reports");
  const declarations = await query(
    "SELECT count(*)::int AS count FROM movements WHERE kind IN ('DECLARATION', 'REVERSAL')",
  );
  await withTransaction(async (tx) => {
    await tx.query(
      "DELETE FROM movements WHERE kind IN ('DECLARATION', 'REVERSAL')",
    );
    await tx.query("DELETE FROM reports");
  });
  console.log(
    JSON.stringify({
      event: "reports-removed",
      reports: reports.rows[0]?.count || 0,
      movements: declarations.rows[0]?.count || 0,
    }),
  );
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => disconnect());
