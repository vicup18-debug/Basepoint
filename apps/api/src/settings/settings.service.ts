import { Controller, Get, Global, Injectable, Module } from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { withDefaults, type StoreInfoDto, type StoreSettings } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import { branches, settings } from "../db/schema";
import { branchLabel, clockLabel } from "../checkout/branches";

const KEY = "store";
const CACHE_MS = 5_000;

/** Store settings (admin Settings). Read everywhere, cached for a few seconds. */
@Injectable()
export class SettingsService {
  private cache: { value: StoreSettings; at: number } | null = null;

  constructor(@InjectDb() private readonly db: Database) {}

  async get(db: DbOrTx = this.db): Promise<StoreSettings> {
    if (this.cache && Date.now() - this.cache.at < CACHE_MS && db === this.db) return this.cache.value;
    const [row] = await db.select().from(settings).where(eq(settings.key, KEY));
    const value = withDefaults(row?.value as Partial<StoreSettings> | undefined);
    if (db === this.db) this.cache = { value, at: Date.now() };
    return value;
  }

  async save(value: StoreSettings, actorId: string | null): Promise<StoreSettings> {
    const merged = withDefaults(value);
    await this.db
      .insert(settings)
      .values({ key: KEY, value: merged, updatedBy: actorId })
      .onConflictDoUpdate({ target: settings.key, set: { value: merged, updatedBy: actorId, updatedAt: new Date() } });
    this.cache = null;
    return merged;
  }

  /** What the storefront needs to know: delivery fee rule, area, hours, payment methods. */
  async storeInfo(): Promise<StoreInfoDto> {
    const s = await this.get();
    const rows = await this.db
      .select()
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.sortOrder), asc(branches.name));
    return {
      deliveryFee: s.deliveryFee,
      deliveryCity: s.deliveryCity,
      pickupOnlyCities: s.pickupOnlyCities,
      opensAt: s.hours.opensAt,
      closesAt: s.hours.closesAt,
      hoursLabel: `${clockLabel(s.hours.opensAt)} to ${clockLabel(s.hours.closesAt)}`,
      acceptAfterClosing: s.hours.acceptAfterClosing,
      paymentMethods: {
        card: s.payments.card,
        bankTransfer: s.payments.bankTransfer,
        mobileMoney: s.payments.mobileMoney,
        payOnDelivery: s.payments.payOnDelivery,
      },
      branches: rows
        .filter((branch) => branch.isOnline)
        .map((branch) => ({
          id: branch.id,
          name: branch.name,
          label: branchLabel(branch),
          address: branch.address,
          city: branch.city,
          phone: branch.phone,
          delivers: branch.offersDelivery && !s.pickupOnlyCities.includes(branch.city),
        })),
    };
  }
}

@Controller("store")
class StoreController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  info() {
    return this.settings.storeInfo();
  }
}

@Global()
@Module({ controllers: [StoreController], providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
