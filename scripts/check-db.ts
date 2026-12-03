import dotenv from "dotenv";
import { sql } from "drizzle-orm";
import { closeDb, getDb } from "../src/db";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function main() {
  const db = getDb();
  const res = await db.execute(sql`
    SELECT
      current_database() AS database,
      version() AS pg_version,
      (SELECT count(*)::int FROM information_schema.tables WHERE table_schema = 'public') AS public_tables
  `);
  console.log("Database connectivity verified:", res.rows[0]);

  const tables = await db.execute(sql`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
    ORDER BY table_name
  `);
  console.log(
    "Tables in public schema:",
    tables.rows.map((r) => (r as { table_name: string }).table_name),
  );
  await closeDb();
}

main().catch((err) => {
  console.error("Database connectivity check failed:", err);
  process.exit(1);
});
