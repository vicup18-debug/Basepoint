import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import type { Pool } from "pg";
import { createDatabase, type Database } from "./client";

export const DB = Symbol("DB");
const POOL = Symbol("POOL");

/** Inject the Drizzle database: `constructor(@InjectDb() private readonly db: Database) {}` */
export const InjectDb = () => Inject(DB);

const connection = { instance: null as ReturnType<typeof createDatabase> | null };
const getConnection = () => (connection.instance ??= createDatabase());

class PoolCloser implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly pool: Pool) {}

  async onApplicationShutdown() {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    { provide: DB, useFactory: (): Database => getConnection().db },
    { provide: POOL, useFactory: (): Pool => getConnection().pool },
    PoolCloser,
  ],
  exports: [DB],
})
export class DatabaseModule {}
