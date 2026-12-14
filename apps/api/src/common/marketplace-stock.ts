import { and, eq, gte, inArray, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { orderItems, subOrders, users, variantStock, vendors } from "../db/schema";
import { readMarketplaceConfig } from "../vendor/marketplace.service";

/**
 * Vendor stock for marketplace orders. Plain functions on a transaction (not a service) so the
 * payments, orders and checkout code can all use them without importing each other's modules.
 *
 * The rule: stock is TAKEN out of the shop's count at checkout, before payment, so two shoppers
 * can never both buy the last one. It is GIVEN BACK exactly once if the order is cancelled, the
 * payment never arrives, or a shop can't fill it (sub_orders.stock_reserved says whether it is
 * still held).
 */

export interface StockLine {
  variantId: string;
  quantity: number;
}

/**
 * Takes stock for every line, all or nothing: returns the variants that are short and takes
 * nothing if there are any (the caller's transaction is rolled back anyway). Variants are locked in
 * a fixed order so two checkouts can't deadlock each other.
 */
export async function reserveVendorStock(tx: DbOrTx, lines: StockLine[]): Promise<string[]> {
  const wanted = new Map<string, number>();
  for (const line of lines) wanted.set(line.variantId, (wanted.get(line.variantId) ?? 0) + line.quantity);
  const short: string[] = [];
  for (const [variantId, quantity] of [...wanted].sort(([a], [b]) => a.localeCompare(b))) {
    const [taken] = await tx
      .update(variantStock)
      .set({ quantityAvailable: sql`${variantStock.quantityAvailable} - ${quantity}`, updatedAt: new Date() })
      .where(and(eq(variantStock.productVariantId, variantId), gte(variantStock.quantityAvailable, quantity)))
      .returning({ id: variantStock.id });
    if (!taken) short.push(variantId);
  }
  return short;
}

/** Gives back the stock held for these sub-orders. Safe to call twice: the second call does nothing. */
export async function releaseSubOrderStock(tx: DbOrTx, subOrderIds: string[]): Promise<void> {
  if (subOrderIds.length === 0) return;
  // Claiming first (stock_reserved true -> false) is what makes this happen only once.
  const claimed = await tx
    .update(subOrders)
    .set({ stockReserved: false })
    .where(and(inArray(subOrders.id, subOrderIds), eq(subOrders.stockReserved, true)))
    .returning({ id: subOrders.id });
  if (claimed.length === 0) return;
  const items = await tx
    .select({ variantId: orderItems.productVariantId, quantity: orderItems.quantity })
    .from(orderItems)
    .where(
      inArray(
        orderItems.subOrderId,
        claimed.map((row) => row.id),
      ),
    );
  const back = new Map<string, number>();
  for (const item of items) back.set(item.variantId, (back.get(item.variantId) ?? 0) + item.quantity);
  for (const [variantId, quantity] of [...back].sort(([a], [b]) => a.localeCompare(b))) {
    await tx
      .update(variantStock)
      .set({ quantityAvailable: sql`${variantStock.quantityAvailable} + ${quantity}`, updatedAt: new Date() })
      .where(eq(variantStock.productVariantId, variantId));
  }
}

/** Cancels every sub-order of a marketplace order that is still open and gives their stock back. */
export async function cancelMarketplaceOrder(tx: DbOrTx, orderId: string, reason: string): Promise<void> {
  const open = await tx
    .update(subOrders)
    .set({ status: "cancelled", cancelledAt: new Date(), cancelReason: reason.slice(0, 60) })
    .where(and(eq(subOrders.orderId, orderId), sql`${subOrders.status} NOT IN ('cancelled', 'delivered', 'completed')`))
    .returning({ id: subOrders.id });
  await releaseSubOrderStock(
    tx,
    open.map((row) => row.id),
  );
}

/**
 * The customer has paid: every shop's part of the order now waits for that shop to accept it,
 * and has a deadline to do so.
 */
export async function openMarketplaceOrder(tx: DbOrTx, orderId: string): Promise<void> {
  const config = await readMarketplaceConfig(tx);
  const deadline = new Date(Date.now() + config.vendorAcceptHours * 3_600_000);
  await tx
    .update(subOrders)
    .set({ status: "awaiting_vendor", vendorAcceptDeadline: deadline })
    .where(and(eq(subOrders.orderId, orderId), eq(subOrders.status, "pending_payment")));
}

/** The shops to tell about a newly paid order: each shop's owner email, its part's number and its deadline. */
export async function vendorOrderNotices(tx: DbOrTx, orderId: string) {
  return tx
    .select({
      number: subOrders.subOrderNumber,
      shop: vendors.name,
      deadline: subOrders.vendorAcceptDeadline,
      email: users.email,
    })
    .from(subOrders)
    .innerJoin(vendors, eq(vendors.id, subOrders.vendorId))
    .innerJoin(
      users,
      eq(
        users.id,
        sql`(SELECT user_id FROM vendor_members WHERE vendor_id = ${subOrders.vendorId} AND role = 'owner' LIMIT 1)`,
      ),
    )
    .where(eq(subOrders.orderId, orderId));
}
