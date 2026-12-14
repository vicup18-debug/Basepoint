import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { koboToNaira } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { branches, inventory, productVariants, products, stockSyncRuns } from "../db/schema";
import { AlertsService } from "../alerts/alerts.service";

/**
 * One line from the stock system. Prices in kobo; stock per branch, keyed by branch name
 * ("Malali") or id. The stock system is the source of truth for prices and stock;
 * photos, descriptions and website settings are managed in the admin.
 */
export const feedLine = z.object({
  sku: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(200),
  price: z.number().int().positive(),
  salePrice: z.number().int().positive().nullable().optional(),
  stock: z.record(z.string(), z.number().int().min(0)),
});
export const feedSchema = z.object({ items: z.array(feedLine).max(50_000) });
export type StockFeed = z.infer<typeof feedSchema>;

@Injectable()
export class StockSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("StockSync");
  private readonly feedUrl = process.env.STOCK_FEED_URL?.trim() || null;
  private readonly feedKey = process.env.STOCK_FEED_KEY?.trim() || null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly alerts: AlertsService,
  ) {}

  get configured(): boolean {
    return this.feedUrl !== null;
  }

  onModuleInit() {
    if (!this.feedUrl || process.env.STOCK_SYNC_WORKER === "off") return;
    // "Last synced 2 minutes ago": every 20 minutes.
    this.timer = setInterval(() => {
      this.pull(null).catch((error: unknown) => this.logger.warn(`Stock sync failed: ${String(error)}`));
    }, 20 * 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** "Sync now": fetches the feed from the stock system. */
  async pull(actorId: string | null) {
    if (!this.feedUrl) {
      throw new ServiceUnavailableException("The stock system isn't connected yet. Set STOCK_FEED_URL on the API.");
    }
    const response = await fetch(this.feedUrl, {
      headers: this.feedKey ? { authorization: `Bearer ${this.feedKey}` } : {},
      signal: AbortSignal.timeout(60_000),
    }).catch(() => null);
    if (!response?.ok) {
      await this.db
        .insert(stockSyncRuns)
        .values({ source: "feed", error: `Feed answered ${response?.status ?? "nothing"}`, triggeredBy: actorId });
      throw new ServiceUnavailableException("We couldn't reach the stock system. Try again in a few minutes.");
    }
    const parsed = feedSchema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) {
      await this.db
        .insert(stockSyncRuns)
        .values({ source: "feed", error: "The feed wasn't in the expected format", triggeredBy: actorId });
      throw new ServiceUnavailableException("The stock system sent something we couldn't read.");
    }
    return this.apply(parsed.data, "feed", actorId);
  }

  /** Applies a feed: prices, sale prices, stock per branch. Unknown SKUs are listed for review. */
  async apply(feed: StockFeed, source: string, actorId: string | null) {
    // The marketplace branch has no shelves: vendors count their own stock.
    const branchRows = await this.db.select().from(branches).where(eq(branches.isMarketplace, false));
    const branchFor = (key: string) =>
      branchRows.find((b) => b.id === key || b.name.toLowerCase() === key.toLowerCase());
    const skus = feed.items.map((item) => item.sku);
    const variants = skus.length
      ? await this.db.select().from(productVariants).where(inArray(productVariants.sku, skus))
      : [];
    const bySku = new Map(variants.map((v) => [v.sku, v]));
    const unmatched: { sku: string; name: string }[] = [];
    let synced = 0;
    const changed = new Map<string, Set<string>>();
    await this.db.transaction(async (tx) => {
      for (const item of feed.items) {
        const variant = bySku.get(item.sku);
        if (!variant) {
          unmatched.push({ sku: item.sku, name: item.name });
          continue;
        }
        const onSale = item.salePrice && item.salePrice < item.price;
        await tx
          .update(productVariants)
          .set({
            price: koboToNaira(onSale ? item.salePrice! : item.price).toFixed(2),
            compareAtPrice: onSale ? koboToNaira(item.price).toFixed(2) : null,
          })
          .where(eq(productVariants.id, variant.id));
        await tx.update(products).set({ syncedName: item.name }).where(eq(products.id, variant.productId));
        for (const [key, quantity] of Object.entries(item.stock)) {
          const branch = branchFor(key);
          if (!branch) continue;
          await tx
            .insert(inventory)
            .values({ branchId: branch.id, productVariantId: variant.id, quantityAvailable: quantity })
            .onConflictDoUpdate({
              target: [inventory.branchId, inventory.productVariantId],
              set: { quantityAvailable: quantity },
            });
          if (!changed.has(branch.id)) changed.set(branch.id, new Set());
          changed.get(branch.id)!.add(variant.id);
        }
        synced += 1;
      }
      for (const [branchId, ids] of changed) await this.alerts.stockChanged(tx, branchId, [...ids]);
      await tx.insert(stockSyncRuns).values({
        source,
        productsSynced: synced,
        newProducts: unmatched.length,
        unmatched,
        triggeredBy: actorId,
      });
    });
    return { synced, unmatched: unmatched.length };
  }

  /** For tests: stock of a variant at a branch. */
  async stockOf(variantId: string, branchId: string) {
    const [row] = await this.db
      .select({ q: inventory.quantityAvailable })
      .from(inventory)
      .where(and(eq(inventory.productVariantId, variantId), eq(inventory.branchId, branchId)));
    return row?.q ?? null;
  }
}
