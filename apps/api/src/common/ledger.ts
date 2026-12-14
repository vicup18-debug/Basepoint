import { and, eq, lte, sql } from "drizzle-orm";
import { koboToNaira, nairaToKobo } from "@sidi/shared";
import type { Database, DbOrTx } from "../db/client";
import { ledgerEntries, subOrders } from "../db/schema";

/**
 * The vendors' book of accounts. See db/schema.ts (ledger_entries) for the rules: entries are only
 * ever added, never changed; every entry has a unique key so a retried job can't post twice; a
 * vendor's balance is always the SUM of their entries, never a stored number.
 *
 * Buckets: PENDING is money earned but still inside the return window; AVAILABLE can be paid out.
 */

export type LedgerBucket = "pending" | "available";
export interface LedgerPost {
  vendorId: string;
  subOrderId?: string | null;
  payoutId?: string | null;
  entryType: (typeof ledgerEntries.$inferInsert)["entryType"];
  bucket: LedgerBucket;
  /** Signed, in kobo: money in is positive, money out is negative. */
  kobo: number;
  memo?: string;
  /** Unique per business event, e.g. "sale:<sub-order id>". Posting the same key twice does nothing. */
  key: string;
  createdBy?: string | null;
}

/** Adds entries (skipping zero amounts and keys already posted). Returns how many were new. */
export async function postLedger(tx: DbOrTx, entries: LedgerPost[]): Promise<number> {
  const rows = entries
    .filter((entry) => entry.kobo !== 0)
    .map((entry) => ({
      vendorId: entry.vendorId,
      subOrderId: entry.subOrderId ?? null,
      payoutId: entry.payoutId ?? null,
      entryType: entry.entryType,
      bucket: entry.bucket,
      amount: koboToNaira(entry.kobo).toFixed(2),
      memo: entry.memo ?? null,
      idempotencyKey: entry.key,
      createdBy: entry.createdBy ?? null,
    }));
  if (rows.length === 0) return 0;
  const added = await tx
    .insert(ledgerEntries)
    .values(rows)
    .onConflictDoNothing({ target: ledgerEntries.idempotencyKey })
    .returning({ id: ledgerEntries.id });
  return added.length;
}

export interface Balances {
  /** Earned, inside the return window. */
  pending: number;
  /** Ready to be paid out. Can be negative if refunds came after a payout (it is recovered from later sales). */
  available: number;
  /** Total sent to the vendor's bank so far. */
  paidOut: number;
}

export async function vendorBalances(db: DbOrTx, vendorId: string): Promise<Balances> {
  const rows = await db
    .select({
      bucket: ledgerEntries.bucket,
      total: sql<string>`COALESCE(SUM(${ledgerEntries.amount}), 0)::text`,
      paid: sql<string>`COALESCE(SUM(${ledgerEntries.amount}) FILTER (WHERE ${ledgerEntries.entryType} IN ('payout', 'payout_reversal')), 0)::text`,
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.vendorId, vendorId))
    .groupBy(ledgerEntries.bucket);
  const sum = (bucket: LedgerBucket) => nairaToKobo(rows.find((row) => row.bucket === bucket)?.total ?? "0");
  return {
    pending: sum("pending"),
    available: sum("available"),
    paidOut: -rows.reduce((total, row) => total + nairaToKobo(row.paid), 0),
  };
}

/** A delivered part earns its shop: the sale and the platform's commission, both into PENDING. */
export async function postDelivered(
  tx: DbOrTx,
  sub: { id: string; vendorId: string; subOrderNumber: string; subtotal: string; commissionAmount: string },
): Promise<void> {
  await postLedger(tx, [
    {
      vendorId: sub.vendorId,
      subOrderId: sub.id,
      entryType: "sale",
      bucket: "pending",
      kobo: nairaToKobo(sub.subtotal),
      memo: `Sale ${sub.subOrderNumber}`,
      key: `sale:${sub.id}`,
    },
    {
      vendorId: sub.vendorId,
      subOrderId: sub.id,
      entryType: "commission",
      bucket: "pending",
      kobo: -nairaToKobo(sub.commissionAmount),
      memo: `Commission ${sub.subOrderNumber}`,
      key: `commission:${sub.id}`,
    },
  ]);
}

/**
 * Moves what a delivered part earned from PENDING to AVAILABLE once its return window has closed
 * (a part with an open return is "disputed", not "delivered", so it waits). Safe to run often.
 */
export async function releaseDue(db: Database, now = new Date()): Promise<number> {
  const due = await db
    .select({ id: subOrders.id })
    .from(subOrders)
    .where(and(eq(subOrders.status, "delivered"), lte(subOrders.releaseAt, now)))
    .limit(100);
  let released = 0;
  for (const { id } of due) {
    const done = await db.transaction(async (tx) => {
      const [sub] = await tx.select().from(subOrders).where(eq(subOrders.id, id)).for("update");
      if (!sub || sub.status !== "delivered") return false;
      const [row] = await tx
        .select({ pending: sql<string>`COALESCE(SUM(${ledgerEntries.amount}), 0)::text` })
        .from(ledgerEntries)
        .where(and(eq(ledgerEntries.subOrderId, id), eq(ledgerEntries.bucket, "pending")));
      const kobo = nairaToKobo(row?.pending ?? "0");
      await postLedger(tx, [
        {
          vendorId: sub.vendorId,
          subOrderId: id,
          entryType: "release",
          bucket: "pending",
          kobo: -kobo,
          memo: `Released ${sub.subOrderNumber}`,
          key: `release-out:${id}`,
        },
        {
          vendorId: sub.vendorId,
          subOrderId: id,
          entryType: "release",
          bucket: "available",
          kobo,
          memo: `Released ${sub.subOrderNumber}`,
          key: `release-in:${id}`,
        },
      ]);
      await tx.update(subOrders).set({ status: "completed", completedAt: new Date() }).where(eq(subOrders.id, id));
      return true;
    });
    if (done) released += 1;
  }
  return released;
}
