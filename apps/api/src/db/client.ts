import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";
import * as relations from "./relations";

export const fullSchema = { ...schema, ...relations };
export type Database = NodePgDatabase<typeof fullSchema>;
/** A database handle or an open transaction; services accept either. */
export type DbOrTx = Database | Parameters<Parameters<Database["transaction"]>[0]>[0];

export function createDatabase(connectionString = process.env.DATABASE_URL): { db: Database; pool: Pool } {
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env.");
  }
  const pool = new Pool({ connectionString, max: 10 });
  // Postgres restarting (Docker restart, laptop sleep, failover) drops idle connections. Without a
  // listener that 'error' event crashes the whole API; the pool replaces the connection instead.
  pool.on("error", (error) => {
    console.error(`[database] Lost a database connection; it will reconnect: ${error.message}`);
  });
  const db = drizzle(pool, { schema: fullSchema, casing: "snake_case" });
  return { db, pool };
}
