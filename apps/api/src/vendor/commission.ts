import { and, eq, isNull, lte, or } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { categories, commissionRules } from "../db/schema";
import { readMarketplaceConfig } from "./marketplace.service";

/**
 * Looks up the platform's commission for a vendor's products. The most specific rule wins:
 * vendor + category, then vendor, then category, then the default. A category rule also covers
 * the categories under it (the nearest one wins). Among equals, the latest one that has started wins.
 */
export async function commissionResolver(db: DbOrTx, vendorId: string) {
  const now = new Date();
  const [rules, cats, config] = await Promise.all([
    db
      .select()
      .from(commissionRules)
      .where(
        and(
          lte(commissionRules.effectiveFrom, now),
          or(isNull(commissionRules.vendorId), eq(commissionRules.vendorId, vendorId)),
        ),
      ),
    db.select({ id: categories.id, parentId: categories.parentId }).from(categories),
    readMarketplaceConfig(db),
  ]);
  const parentOf = new Map(cats.map((category) => [category.id, category.parentId]));
  const latest = <T extends { effectiveFrom: Date }>(rows: T[]): T | undefined =>
    rows.sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];

  /** Basis points for one category (1000 = 10%). */
  return (categoryId: string): number => {
    // The category, then its parents, nearest first.
    const chain: string[] = [];
    for (let id: string | null | undefined = categoryId; id && !chain.includes(id); id = parentOf.get(id))
      chain.push(id);
    const forVendor = rules.filter((rule) => rule.vendorId === vendorId);
    const general = rules.filter((rule) => rule.vendorId === null);
    for (const pool of [forVendor, general]) {
      for (const id of chain) {
        const hit = latest(pool.filter((rule) => rule.categoryId === id));
        if (hit) return hit.rateBps;
      }
      // After category-specific rules: a vendor-wide rule (only the vendor pool has category-less rules that count).
      if (pool === forVendor) {
        const wide = latest(pool.filter((rule) => rule.categoryId === null));
        if (wide) return wide.rateBps;
      }
    }
    return config.defaultCommissionBps;
  };
}
