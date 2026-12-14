/** Applies the SQL migrations in ./drizzle to DATABASE_URL. Run with `pnpm db:migrate`. */
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDatabase } from "../src/db/client";
import { join } from "node:path";
import { loadEnv } from "./env";

loadEnv();

async function main() {
  const { db, pool } = createDatabase();
  try {
    await migrate(db, { migrationsFolder: join(__dirname, "../drizzle") });
    console.log("Migrations applied.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
