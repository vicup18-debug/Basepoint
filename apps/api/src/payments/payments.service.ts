import { randomBytes } from "node:crypto";
import { ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import {
  koboToNaira,
  nairaToKobo,
  type OrderStatus,
  type PaymentMethod,
  type PaymentOutcome,
  type PaymentStatusDto,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import {
  auditLogs,
  inventory,
  orderItems,
  orderStatusEvents,
  orders,
  payments,
  promotions,
  savedCards,
  users,
} from "../db/schema";
import { openMarketplaceOrder, vendorOrderNotices } from "../common/marketplace-stock";
import { NotificationsService } from "../notifications/notifications.service";
import { MessagingService } from "../messaging/messaging.service";
import { AlertsService } from "../alerts/alerts.service";
import { PaystackClient, type PaystackTransaction } from "./paystack.client";

const PAID_STATUSES: OrderStatus[] = ["paid", "confirmed", "packed", "ready_for_pickup", "dispatched", "delivered"];
/** Paystack statuses that mean the shopper may still complete the payment (e.g. a transfer in flight). */
const IN_FLIGHT = new Set(["ongoing", "pending", "processing", "queued"]);
const FAILED = new Set(["failed", "reversed"]);

export interface PayableOrder {
  id: string;
  orderNumber: string;
  /** Kobo. */
  total: number;
  paymentMethod: PaymentMethod;
  customerEmail: string | null;
  customerPhone: string;
}

export interface StartedPayment {
  paymentUrl: string | null;
  paymentReference: string | null;
}

/** Order payments through Paystack: start an attempt, check it, and confirm it exactly once. */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger("Payments");
  private readonly webUrl = (process.env.WEB_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
  // PLACEHOLDER: Paystack needs an email; guests give only a phone. Use the client's domain once agreed.
  private readonly emailDomain = process.env.PAYSTACK_EMAIL_DOMAIN?.trim() || "shoppers.basepoint.name.ng";

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly paystack: PaystackClient,
    private readonly notifications: NotificationsService,
    private readonly alerts: AlertsService,
    private readonly messaging: MessagingService,
  ) {}

  get enabled(): boolean {
    return this.paystack.enabled;
  }

  /**
   * Opens a Paystack checkout for the order. Records the attempt first, so a failure
   * to reach Paystack still leaves a reference the shopper can retry from.
   */
  async start(order: PayableOrder): Promise<StartedPayment> {
    if (!this.paystack.enabled) return { paymentUrl: null, paymentReference: null };
    const reference = `${order.orderNumber}-${randomBytes(4).toString("hex")}`;
    await this.db.insert(payments).values({
      orderId: order.id,
      gateway: "paystack",
      gatewayReference: reference,
      amount: koboToNaira(order.total).toFixed(2),
    });
    try {
      const { authorizationUrl } = await this.paystack.initialize({
        email: order.customerEmail ?? `${order.customerPhone.replace(/\D/g, "")}@${this.emailDomain}`,
        amount: order.total,
        reference,
        paymentMethod: order.paymentMethod,
        callbackUrl: `${this.webUrl}/checkout/callback`,
        metadata: {
          order_id: order.id,
          order_number: order.orderNumber,
          // Where Paystack's "Cancel payment" sends the shopper.
          cancel_action: `${this.webUrl}/checkout/callback?reference=${encodeURIComponent(reference)}`,
        },
      });
      return { paymentUrl: authorizationUrl, paymentReference: reference };
    } catch {
      await this.db.update(payments).set({ status: "failed" }).where(eq(payments.gatewayReference, reference));
      return { paymentUrl: null, paymentReference: reference };
    }
  }

  /** What happened to a payment attempt. Asks Paystack when we haven't heard back yet. */
  async status(reference: string): Promise<PaymentStatusDto> {
    const payment = await this.findPayment(reference);
    let gatewayStatus: string | null = null;
    if (payment.status === "initiated" && this.paystack.enabled) {
      try {
        const transaction = await this.paystack.verify(reference);
        gatewayStatus = transaction.status;
        if (transaction.status === "success") await this.confirm(transaction);
        else if (FAILED.has(transaction.status)) await this.markFailed(reference);
      } catch {
        gatewayStatus = "unknown"; // Paystack unreachable: report pending and let the shopper check again.
      }
    }
    const fresh = await this.findPayment(reference);
    let outcome: PaymentOutcome = "unpaid";
    if (fresh.status === "successful" || PAID_STATUSES.includes(fresh.order.status)) outcome = "paid";
    else if (
      fresh.status === "initiated" &&
      gatewayStatus !== null &&
      (IN_FLIGHT.has(gatewayStatus) || gatewayStatus === "unknown")
    )
      outcome = "pending";
    return {
      reference,
      orderNumber: fresh.order.orderNumber,
      outcome,
      total: nairaToKobo(fresh.order.totalAmount),
      canRetry: outcome === "unpaid" && fresh.order.status === "pending_payment",
    };
  }

  /** A new attempt for the same order, after the shopper cancelled or the payment failed. */
  async retry(reference: string): Promise<{ paymentUrl: string; paymentReference: string }> {
    if (!this.paystack.enabled) throw new ServiceUnavailableException("Payments are not switched on yet.");
    const current = await this.status(reference);
    if (current.outcome === "paid") throw new ConflictException("This order is already paid.");
    if (current.outcome === "pending")
      throw new ConflictException("We're still waiting for your bank to confirm this payment.");
    if (!current.canRetry) throw new ConflictException("This order can no longer be paid.");
    const { order } = await this.findPayment(reference);
    const [user] = await this.db.select().from(users).where(eq(users.id, order.userId));
    const started = await this.start({
      id: order.id,
      orderNumber: order.orderNumber,
      total: nairaToKobo(order.totalAmount),
      paymentMethod: order.paymentMethod,
      customerEmail: user?.email ?? null,
      customerPhone: user?.phone ?? order.orderNumber,
    });
    if (!started.paymentUrl || !started.paymentReference) {
      throw new ServiceUnavailableException("We couldn't open the payment page. Please try again in a moment.");
    }
    return { paymentUrl: started.paymentUrl, paymentReference: started.paymentReference };
  }

  /** Latest payment attempt for an order (for the tracking page's "Pay now"). */
  async latestReference(orderId: string, db: DbOrTx = this.db): Promise<string | null> {
    const [latest] = await db
      .select({ reference: payments.gatewayReference })
      .from(payments)
      .where(eq(payments.orderId, orderId))
      .orderBy(desc(payments.createdAt))
      .limit(1);
    return latest?.reference ?? null;
  }

  /**
   * Records a successful charge. Safe to call any number of times, from the webhook
   * and the shopper's return in any order: the payment row is locked and only the
   * first call moves the order to "paid", takes the stock and counts the coupon.
   */
  async confirm(transaction: PaystackTransaction): Promise<void> {
    if (transaction.status !== "success") return;
    await this.db.transaction(async (tx) => {
      const [payment] = await tx
        .select()
        .from(payments)
        .where(eq(payments.gatewayReference, transaction.reference))
        .for("update");
      if (!payment) {
        this.logger.warn(`Charge for unknown reference ${transaction.reference}`);
        return;
      }
      if (payment.status === "successful") return;

      const expected = nairaToKobo(payment.amount);
      if (transaction.amount !== expected || transaction.currency !== "NGN") {
        await tx.update(payments).set({ status: "failed" }).where(eq(payments.id, payment.id));
        await this.audit(tx, "payment_amount_mismatch", "payment", payment.id, {
          reference: transaction.reference,
          expectedKobo: expected,
          paidKobo: transaction.amount,
          currency: transaction.currency,
        });
        this.logger.error(
          `Amount mismatch on ${transaction.reference}: expected ${expected}, got ${transaction.amount}`,
        );
        return;
      }

      const card = transaction.authorization;
      const isCard = (transaction.channel ?? card?.channel) === "card";
      await tx
        .update(payments)
        .set({
          status: "successful",
          paidAt: transaction.paid_at ? new Date(transaction.paid_at) : new Date(),
          channel: transaction.channel ?? card?.channel ?? null,
          cardBrand: isCard ? (card?.card_type?.trim().toLowerCase() ?? null) : null,
          cardLast4: isCard ? (card?.last4 ?? null) : null,
        })
        .where(eq(payments.id, payment.id));

      const [order] = await tx.select().from(orders).where(eq(orders.id, payment.orderId)).for("update");
      if (!order) return;
      if (order.status !== "pending_payment") {
        // Paid twice (two attempts both completed) or paid after cancelling: staff must refund.
        await this.audit(tx, "payment_needs_refund", "order", order.id, {
          reference: transaction.reference,
          orderStatus: order.status,
          amountKobo: transaction.amount,
        });
        this.logger.warn(`Payment ${transaction.reference} arrived for order ${order.orderNumber} in ${order.status}`);
        return;
      }

      await this.accept(tx, order, "paid");
      if (isCard && card?.reusable && card.authorization_code && card.signature && card.last4) {
        // Account > Saved cards. Paystack keeps the card; we keep its reusable authorisation.
        const [hasDefault] = await tx
          .select({ id: savedCards.id })
          .from(savedCards)
          .where(and(eq(savedCards.userId, order.userId), eq(savedCards.isDefault, true)));
        await tx
          .insert(savedCards)
          .values({
            userId: order.userId,
            authorizationCode: card.authorization_code,
            signature: card.signature,
            brand: card.card_type?.trim().toLowerCase() || "card",
            last4: card.last4,
            expMonth: (card.exp_month ?? "").padStart(2, "0").slice(-2),
            expYear: card.exp_year ?? "",
            bank: card.bank ?? null,
            isDefault: !hasDefault,
          })
          .onConflictDoUpdate({
            target: [savedCards.userId, savedCards.signature],
            set: { authorizationCode: card.authorization_code },
          });
      }
      this.logger.log(`Order ${order.orderNumber} paid (${transaction.reference}, ${transaction.channel ?? "?"})`);
    });
  }

  /**
   * The order is in: paid online ("paid") or pay on delivery ("confirmed"). Takes the stock,
   * counts the coupon, tells the shopper and raises the staff "New order" alert. Call once,
   * inside the transaction that moves the order out of pending_payment.
   */
  async accept(tx: DbOrTx, order: typeof orders.$inferSelect, status: "paid" | "confirmed"): Promise<void> {
    await tx.update(orders).set({ status }).where(eq(orders.id, order.id));
    await tx.insert(orderStatusEvents).values({ orderId: order.id, status });
    if (order.isMarketplace) {
      // The shops' stock was already held at checkout; now each shop is asked to accept its part.
      await openMarketplaceOrder(tx, order.id);
      for (const notice of await vendorOrderNotices(tx, order.id)) {
        if (!notice.email) continue;
        // Fire and forget: a failed email never blocks the payment.
        void this.messaging
          .email({
            to: notice.email,
            subject: `New order ${notice.number}`,
            text: `${notice.shop}: you have a new order, ${notice.number}. Open the vendor portal to accept it${notice.deadline ? ` before ${notice.deadline.toUTCString()}` : ""}, or it will be cancelled and refunded.`,
          })
          .catch(() => undefined);
      }
    } else {
      await this.takeStock(tx, order);
    }
    if (order.promotionId) {
      await tx
        .update(promotions)
        .set({ timesUsed: sql`${promotions.timesUsed} + 1` })
        .where(eq(promotions.id, order.promotionId));
    }
    await this.notifications.queue(tx, {
      userId: order.userId,
      orderId: order.id,
      event: status === "paid" ? "payment_confirmed" : "order_placed",
    });
    await this.alerts.newOrder(tx, order.id);
  }

  /**
   * Partial refund to the card or account the order was paid with: lighter weighed items,
   * items picked as unavailable. Returns false when there's no online payment to refund
   * (pay on delivery: the rider simply collects less).
   */
  async refundPart(tx: DbOrTx, orderId: string, amountKobo: number): Promise<boolean> {
    if (amountKobo <= 0) return false;
    const [paid] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.status, "successful")))
      .for("update");
    if (!paid || paid.gateway !== "paystack") return false;
    if (this.paystack.enabled && !paid.gatewayReference.endsWith("-demo")) {
      await this.paystack.refund(paid.gatewayReference, amountKobo);
    }
    return true;
  }

  /** Pay on delivery: the rider took the money (transfer, card on a POS, or cash). */
  async recordCollection(
    tx: DbOrTx,
    order: typeof orders.$inferSelect,
    method: "transfer" | "card" | "cash",
    amountKobo: number,
  ): Promise<void> {
    await tx.insert(payments).values({
      orderId: order.id,
      gateway: "rider",
      gatewayReference: `${order.orderNumber}-cod-${randomBytes(4).toString("hex")}`,
      amount: koboToNaira(amountKobo).toFixed(2),
      status: "successful",
      paidAt: new Date(),
      channel: method === "card" ? "pos" : method === "transfer" ? "bank_transfer" : "cash",
    });
  }

  /**
   * Refunds the successful payment on an order (cancellation). Returns false when there
   * was nothing to refund. Throws if Paystack refuses, so the order isn't marked cancelled.
   */
  async refundOrder(tx: DbOrTx, orderId: string, keepKobo = 0): Promise<boolean> {
    const [paid] = await tx
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.status, "successful")))
      .for("update");
    if (!paid) return false;
    // Whatever part was already refunded at packing (weight, unavailable items) isn't refunded twice.
    const [order] = await tx.select({ refunded: orders.refundedAmount }).from(orders).where(eq(orders.id, orderId));
    // keepKobo: the delivery fee once the rider has set off.
    const amount = nairaToKobo(paid.amount) - nairaToKobo(order?.refunded ?? "0") - keepKobo;
    if (
      paid.gateway === "paystack" &&
      amount > 0 &&
      this.paystack.enabled &&
      !paid.gatewayReference.endsWith("-demo")
    ) {
      await this.paystack.refund(paid.gatewayReference, amount);
    }
    await tx.update(payments).set({ status: "refunded", refundedAt: new Date() }).where(eq(payments.id, paid.id));
    return true;
  }

  async markFailed(reference: string): Promise<void> {
    await this.db
      .update(payments)
      .set({ status: "failed" })
      .where(and(eq(payments.gatewayReference, reference), eq(payments.status, "initiated")));
  }

  /** Removes the paid items from the branch's stock. Never goes below zero; oversells are logged for staff. */
  private async takeStock(tx: DbOrTx, order: typeof orders.$inferSelect): Promise<void> {
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    if (items.length === 0) return;
    const stock = await tx
      .select()
      .from(inventory)
      .where(
        and(
          eq(inventory.branchId, order.branchId),
          inArray(
            inventory.productVariantId,
            items.map((item) => item.productVariantId),
          ),
        ),
      )
      .for("update");
    const byVariant = new Map(stock.map((row) => [row.productVariantId, row]));
    const short: { variantId: string; ordered: number; available: number }[] = [];
    for (const item of items) {
      const row = byVariant.get(item.productVariantId);
      const available = row?.quantityAvailable ?? 0;
      if (available < item.quantity)
        short.push({ variantId: item.productVariantId, ordered: item.quantity, available });
      if (row) {
        await tx
          .update(inventory)
          .set({ quantityAvailable: Math.max(0, available - item.quantity) })
          .where(eq(inventory.id, row.id));
      }
    }
    if (short.length > 0) await this.audit(tx, "order_oversold", "order", order.id, { items: short });
    await this.alerts.stockChanged(
      tx,
      order.branchId,
      items.map((item) => item.productVariantId),
    );
  }

  private async audit(tx: DbOrTx, action: string, entityType: string, entityId: string, details: unknown) {
    await tx.insert(auditLogs).values({ action, entityType, entityId, details });
  }

  private async findPayment(reference: string) {
    const payment = await this.db.query.payments.findFirst({
      where: eq(payments.gatewayReference, reference),
      with: { order: true },
    });
    if (!payment) throw new NotFoundException("Payment not found");
    return payment;
  }
}
