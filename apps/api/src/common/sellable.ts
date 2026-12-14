import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { products, settings, vendors } from "../db/schema";

/**
 * The store's own products: the migration gave pre-marketplace products to this vendor.
 * They are sold exactly as before and are not held back by the marketplace switch.
 */
export const HOUSE_VENDOR_SLUG = "legacy-catalogue";

const marketplaceLive: SQL = sql`EXISTS (SELECT 1 FROM settings st WHERE st.key = 'marketplace' AND st.value ->> 'live' = 'true')`;

/**
 * What shoppers may see and buy: a product with no vendor only needs to be switched on. A vendor's
 * product ALSO needs staff approval, an approved shop, and the marketplace switched on (the house
 * vendor is exempt from the switch). Suspending a shop hides its products at once; reinstating
 * restores them. Nothing is deleted or rewritten to make that happen.
 */
export const vendorProductLive: SQL = sql`(${products.vendorId} IS NULL OR (${products.moderationStatus} = 'approved' AND EXISTS (SELECT 1 FROM vendors v WHERE v.id = ${products.vendorId} AND v.status = 'approved' AND (v.slug = ${HOUSE_VENDOR_SLUG} OR ${marketplaceLive}))))`;

/** Switched on AND allowed by the marketplace rules. */
export const sellableProduct: SQL = and(eq(products.isActive, true), vendorProductLive)!;

/** For code that already has product rows: which of these vendors' products may be sold right now? */
export async function sellingVendorIds(db: DbOrTx, vendorIds: (string | null)[]): Promise<Set<string>> {
  const ids = [...new Set(vendorIds.filter((id): id is string => Boolean(id)))];
  if (!ids.length) return new Set();
  const [live] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, "marketplace"));
  const marketplaceOn = (live?.value as { live?: boolean } | undefined)?.live === true;
  const rows = await db
    .select({ id: vendors.id, slug: vendors.slug })
    .from(vendors)
    .where(and(inArray(vendors.id, ids), eq(vendors.status, "approved")));
  return new Set(rows.filter((row) => marketplaceOn || row.slug === HOUSE_VENDOR_SLUG).map((row) => row.id));
}
