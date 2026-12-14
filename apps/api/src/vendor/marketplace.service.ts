import { Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import { settings } from "../db/schema";

const KEY = "marketplace";
const CACHE_MS = 5_000;

/** The marketplace's switch and rules, kept in settings so changing them needs no deploy. */
export interface MarketplaceConfig {
  /** Master switch: while off, approved vendor products stay hidden from shoppers. */
  live: boolean;
  /** Platform commission when no commission rule applies (1000 = 10%). */
  defaultCommissionBps: number;
  /** One delivery fee for each shop's parcel (kobo): the dispatch companies are paid out of it. */
  deliveryFeeKobo: number;
  /** An unpaid marketplace order is cancelled, and its stock released, after this long. */
  unpaidExpiryMinutes: number;
  /** A shop must accept a paid order within this time or it is cancelled and refunded. */
  vendorAcceptHours: number;
  /** Days after delivery during which the customer can return an item; vendors are paid after it. */
  returnWindowDays: number;
  /** Smallest amount (kobo) a shop can withdraw, so a payout is never smaller than its bank fee. */
  minPayoutKobo: number;
}

export const DEFAULT_MARKETPLACE_CONFIG: MarketplaceConfig = {
  live: false,
  defaultCommissionBps: 1000,
  deliveryFeeKobo: 150_000,
  unpaidExpiryMinutes: 30,
  vendorAcceptHours: 24,
  returnWindowDays: 7,
  minPayoutKobo: 100_000,
};

/** Reads the configuration (used by code that already has a connection or transaction). */
export async function readMarketplaceConfig(db: DbOrTx): Promise<MarketplaceConfig> {
  const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
  return { ...DEFAULT_MARKETPLACE_CONFIG, ...((row?.value as Partial<MarketplaceConfig> | undefined) ?? {}) };
}

@Injectable()
export class MarketplaceService {
  private cache: { config: MarketplaceConfig; at: number } | null = null;

  constructor(@InjectDb() private readonly db: Database) {}

  async config(): Promise<MarketplaceConfig> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS) return this.cache.config;
    const config = await readMarketplaceConfig(this.db);
    this.cache = { config, at: Date.now() };
    return config;
  }

  async isLive(): Promise<boolean> {
    return (await this.config()).live;
  }

  async update(changes: Partial<MarketplaceConfig>, actorId: string): Promise<MarketplaceConfig> {
    const next = { ...(await readMarketplaceConfig(this.db)), ...changes };
    await this.db
      .insert(settings)
      .values({ key: KEY, value: next, updatedBy: actorId })
      .onConflictDoUpdate({ target: settings.key, set: { value: next, updatedBy: actorId, updatedAt: new Date() } });
    this.cache = null;
    return next;
  }

  async setLive(live: boolean, actorId: string): Promise<boolean> {
    return (await this.update({ live }, actorId)).live;
  }
}
