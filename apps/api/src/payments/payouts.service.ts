import { randomUUID } from "node:crypto";
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { and, count, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { formatNaira, koboToNaira, nairaToKobo } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { ledgerEntries, payouts, subOrders, vendorBankAccounts, vendors } from "../db/schema";
import { postLedger, releaseDue, vendorBalances } from "../common/ledger";
import { readMarketplaceConfig } from "../vendor/marketplace.service";
import { PaystackClient, PaystackError } from "./paystack.client";

export const payoutListQuery = z.object({
  status: z.enum(["processing", "paid", "failed", "reversed"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
const PAGE_SIZE = 20;
/** A transfer Paystack hasn't answered about after this long is looked up (webhooks can be missed). */
const RECONCILE_AFTER_MS = 2 * 60_000;
/** One Paystack never heard of (our request never arrived) is given up on after this long. */
const GIVE_UP_AFTER_MS = 15 * 60_000;

const ENTRY_LABEL: Record<string, string> = {
  sale: "Sale",
  commission: "Base Point commission",
  delivery_fee: "Delivery fee",
  release: "Moved to available",
  refund: "Refund to customer",
  clawback: "Refund after payout",
  payout: "Payout to your bank",
  payout_reversal: "Payout returned",
  adjustment: "Adjustment",
};

/**
 * Pays shops what they have earned. A payout is: take the whole available balance out of the ledger,
 * then send it with Paystack under OUR reference. If Paystack says it failed, the money goes back into the
 * ledger; if we can't tell, it stays "processing" until the webhook or a lookup settles it. The ledger entry
 * is written BEFORE the transfer is sent, so a crash can never send money that the books don't know about.
 */
@Injectable()
export class PayoutsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Payouts");
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly paystack: PaystackClient,
  ) {}

  onModuleInit() {
    if (process.env.ORDER_EXPIRY_WORKER === "off") return;
    this.timer = setInterval(
      () => void this.sweep().catch((error) => this.logger.error(`Sweep failed: ${String(error)}`)),
      (Number(process.env.UNPAID_SWEEP_SECONDS) || 600) * 1000,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Release earnings whose return window has closed, then settle transfers whose result we are still waiting for. */
  async sweep(now = new Date()): Promise<void> {
    await releaseDue(this.db, now);
    await this.reconcile(now);
  }

  // ---------- paying out ----------

  /** Withdraws the vendor's whole available balance. Only one payout per shop can be on its way at a time. */
  async request(vendorId: string, requestedBy: string | null) {
    if (!this.paystack.enabled)
      throw new ServiceUnavailableException("Payouts aren't available right now. Try again later.");
    const config = await readMarketplaceConfig(this.db);
    const started = await this.db.transaction(async (tx) => {
      // Locking the shop's row makes two requests at once take turns, so the balance can't be spent twice.
      const [vendor] = await tx.select().from(vendors).where(eq(vendors.id, vendorId)).for("update");
      if (!vendor) throw new NotFoundException("Not found");
      if (vendor.status !== "approved") throw new ConflictException("Payouts are paused while a shop isn't approved.");
      const [bank] = await tx
        .select()
        .from(vendorBankAccounts)
        .where(and(eq(vendorBankAccounts.vendorId, vendorId), eq(vendorBankAccounts.isDefault, true)));
      if (!bank?.verifiedAt) throw new ConflictException("Add and verify a payout account first.");
      const [onItsWay] = await tx
        .select({ id: payouts.id })
        .from(payouts)
        .where(and(eq(payouts.vendorId, vendorId), inArray(payouts.status, ["queued", "processing"])))
        .limit(1);
      if (onItsWay) throw new ConflictException("A payout is already on its way. Wait for it to arrive first.");
      const { available } = await vendorBalances(tx, vendorId);
      if (available <= 0) throw new ConflictException("There's nothing to pay out yet.");
      if (available < config.minPayoutKobo) {
        throw new ConflictException(
          `The smallest payout is ${formatNaira(config.minPayoutKobo)}. You have ${formatNaira(available)} available.`,
        );
      }
      const [payout] = await tx
        .insert(payouts)
        .values({
          vendorId,
          bankAccountId: bank.id,
          amount: koboToNaira(available).toFixed(2),
          status: "processing",
          reference: `po-${randomUUID()}`,
          requestedBy,
          initiatedAt: new Date(),
        })
        .returning();
      await postLedger(tx, [
        {
          vendorId,
          payoutId: payout!.id,
          entryType: "payout",
          bucket: "available",
          kobo: -available,
          memo: `Payout to ${bank.bankName} ending ${bank.accountLast4}`,
          key: `payout:${payout!.id}`,
          createdBy: requestedBy,
        },
      ]);
      return { payout: payout!, kobo: available, recipient: bank.paystackRecipientCode };
    });

    const { payout, kobo, recipient } = started;
    try {
      const result = await this.paystack.initiateTransfer({
        amountKobo: kobo,
        recipientCode: recipient,
        reference: payout.reference,
        reason: "Base Point vendor payout",
      });
      await this.db.update(payouts).set({ paystackTransferCode: result.transferCode }).where(eq(payouts.id, payout.id));
      if (result.status === "success") await this.markPaid(payout.id);
      else if (result.status === "otp") {
        await this.fail(
          payout.id,
          "failed",
          "Paystack is asking someone to approve each transfer. Turn off transfer approval in the Paystack dashboard.",
        );
      }
      // "pending": the final result arrives by webhook (or the sweep looks it up).
    } catch (error) {
      if (error instanceof PaystackError && error.status >= 400 && error.status < 500) {
        // Paystack refused outright (for example, not enough balance): nothing was sent, so the money goes back.
        this.logger.warn(`Payout ${payout.reference} refused: ${error.message}`);
        await this.fail(payout.id, "failed", error.message);
      } else {
        // We can't tell whether it was sent. Leave it processing: the webhook or the sweep will settle it.
        this.logger.warn(`Payout ${payout.reference} is uncertain: ${String(error)}`);
      }
    }
    const [fresh] = await this.db.select().from(payouts).where(eq(payouts.id, payout.id));
    return fresh!;
  }

  /** Paystack's final word on a transfer (webhook): paid, failed, or returned. */
  async onTransferEvent(event: string, data: { reference?: string; reason?: string }): Promise<void> {
    if (!data.reference) return;
    const [payout] = await this.db.select().from(payouts).where(eq(payouts.reference, data.reference));
    if (!payout) return;
    if (event === "transfer.success") await this.markPaid(payout.id);
    else if (event === "transfer.failed") await this.fail(payout.id, "failed", data.reason ?? "The transfer failed.");
    else if (event === "transfer.reversed")
      await this.fail(payout.id, "reversed", data.reason ?? "The transfer was returned by the bank.");
  }

  /** Looks up transfers that have been "processing" for a while and applies what Paystack says. */
  async reconcile(now = new Date()): Promise<void> {
    const waiting = await this.db
      .select()
      .from(payouts)
      .where(
        and(eq(payouts.status, "processing"), lt(payouts.initiatedAt, new Date(now.getTime() - RECONCILE_AFTER_MS))),
      )
      .limit(50);
    for (const payout of waiting) {
      try {
        const { status } = await this.paystack.verifyTransfer(payout.reference);
        if (status === "success") await this.markPaid(payout.id);
        else if (status === "failed" || status === "abandoned")
          await this.fail(payout.id, "failed", "The transfer failed.");
        else if (status === "reversed")
          await this.fail(payout.id, "reversed", "The transfer was returned by the bank.");
      } catch (error) {
        const neverArrived = error instanceof PaystackError && error.status === 404;
        const old = payout.initiatedAt && now.getTime() - payout.initiatedAt.getTime() > GIVE_UP_AFTER_MS;
        if (neverArrived && old) await this.fail(payout.id, "failed", "Paystack never received the transfer.");
      }
    }
  }

  private async markPaid(payoutId: string): Promise<void> {
    await this.db
      .update(payouts)
      .set({ status: "paid", paidAt: new Date() })
      .where(and(eq(payouts.id, payoutId), eq(payouts.status, "processing")));
  }

  /** The transfer didn't happen (or came back): the money returns to the shop's available balance, once. */
  private async fail(payoutId: string, status: "failed" | "reversed", reason: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [done] = await tx
        .update(payouts)
        .set({ status, failureReason: reason.slice(0, 255) })
        .where(and(eq(payouts.id, payoutId), inArray(payouts.status, ["processing", "paid"])))
        .returning();
      if (!done) return;
      await postLedger(tx, [
        {
          vendorId: done.vendorId,
          payoutId: done.id,
          entryType: "payout_reversal",
          bucket: "available",
          kobo: nairaToKobo(done.amount),
          memo: status === "reversed" ? "Payout returned by the bank" : "Payout didn't go through",
          key: `payout_reversal:${done.id}`,
        },
      ]);
    });
  }

  // ---------- reading ----------

  /** A shop's money at a glance. */
  async overview(vendorId: string) {
    const [balances, config, [bank], [onItsWay]] = await Promise.all([
      vendorBalances(this.db, vendorId),
      readMarketplaceConfig(this.db),
      this.db
        .select()
        .from(vendorBankAccounts)
        .where(and(eq(vendorBankAccounts.vendorId, vendorId), eq(vendorBankAccounts.isDefault, true))),
      this.db
        .select({ id: payouts.id })
        .from(payouts)
        .where(and(eq(payouts.vendorId, vendorId), inArray(payouts.status, ["queued", "processing"])))
        .limit(1),
    ]);
    const blocked = !bank?.verifiedAt
      ? "Add and verify a payout account first."
      : onItsWay
        ? "A payout is already on its way."
        : balances.available <= 0
          ? "There's nothing to pay out yet."
          : balances.available < config.minPayoutKobo
            ? `The smallest payout is ${formatNaira(config.minPayoutKobo)}.`
            : null;
    return {
      balances,
      minPayout: config.minPayoutKobo,
      returnWindowDays: config.returnWindowDays,
      canWithdraw: blocked === null,
      blockedReason: blocked,
      bankAccount: bank
        ? { bankName: bank.bankName, accountName: bank.accountName, accountLast4: bank.accountLast4 }
        : null,
    };
  }

  /** The ledger as the shop reads it, newest first. */
  async entries(vendorId: string, page: number) {
    const rows = await this.db
      .select({ entry: ledgerEntries, number: subOrders.subOrderNumber })
      .from(ledgerEntries)
      .leftJoin(subOrders, eq(subOrders.id, ledgerEntries.subOrderId))
      .where(eq(ledgerEntries.vendorId, vendorId))
      .orderBy(desc(ledgerEntries.createdAt), desc(ledgerEntries.id))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE);
    const [total] = await this.db
      .select({ n: count() })
      .from(ledgerEntries)
      .where(eq(ledgerEntries.vendorId, vendorId));
    return {
      items: rows.map(({ entry, number }) => ({
        id: entry.id,
        label: ENTRY_LABEL[entry.entryType] ?? entry.entryType,
        type: entry.entryType,
        bucket: entry.bucket,
        amount: nairaToKobo(entry.amount),
        memo: entry.memo,
        order: number,
        at: entry.createdAt,
      })),
      page,
      pageSize: PAGE_SIZE,
      total: total?.n ?? 0,
    };
  }

  /** Payouts, for one shop (vendorId) or all of them (staff, who also see why a failed one failed). */
  async list(query: z.infer<typeof payoutListQuery>, vendorId?: string, staff = vendorId === undefined) {
    const where = and(
      vendorId ? eq(payouts.vendorId, vendorId) : undefined,
      query.status ? eq(payouts.status, query.status) : undefined,
    );
    const rows = await this.db
      .select({
        payout: payouts,
        shop: vendors.name,
        bankName: vendorBankAccounts.bankName,
        last4: vendorBankAccounts.accountLast4,
      })
      .from(payouts)
      .innerJoin(vendors, eq(vendors.id, payouts.vendorId))
      .innerJoin(vendorBankAccounts, eq(vendorBankAccounts.id, payouts.bankAccountId))
      .where(where)
      .orderBy(desc(payouts.createdAt))
      .limit(PAGE_SIZE)
      .offset((query.page - 1) * PAGE_SIZE);
    const [total] = await this.db.select({ n: count() }).from(payouts).where(where);
    return {
      total: total?.n ?? 0,
      items: rows.map(({ payout, shop, bankName, last4 }) => ({
        id: payout.id,
        shop,
        vendorId: payout.vendorId,
        amount: nairaToKobo(payout.amount),
        status: payout.status,
        bank: `${bankName} ending ${last4}`,
        requestedAt: payout.createdAt,
        paidAt: payout.paidAt,
        // The reason is Paystack's own words (it can mention the platform's balance), so only staff get it.
        failureReason: staff ? payout.failureReason : null,
      })),
      page: query.page,
      pageSize: PAGE_SIZE,
    };
  }

  /** What the platform owes its shops right now, against the money it has to send. */
  async liabilities() {
    const [row] = await this.db
      .select({
        pending: sql<string>`COALESCE(SUM(${ledgerEntries.amount}) FILTER (WHERE ${ledgerEntries.bucket} = 'pending'), 0)::text`,
        available: sql<string>`COALESCE(SUM(${ledgerEntries.amount}) FILTER (WHERE ${ledgerEntries.bucket} = 'available'), 0)::text`,
      })
      .from(ledgerEntries);
    const [moving] = await this.db
      .select({ total: sql<string>`COALESCE(SUM(${payouts.amount}), 0)::text`, n: count() })
      .from(payouts)
      .where(eq(payouts.status, "processing"));
    return {
      owedPending: nairaToKobo(row?.pending ?? "0"),
      owedAvailable: nairaToKobo(row?.available ?? "0"),
      onItsWay: nairaToKobo(moving?.total ?? "0"),
      onItsWayCount: moving?.n ?? 0,
    };
  }
}
