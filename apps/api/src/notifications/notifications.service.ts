import { Global, Injectable, Logger, Module, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { and, asc, eq, inArray, lt } from "drizzle-orm";
import { displayPhone, formatNaira, nairaToKobo, type CustomerMessageStep } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import { branches, deliveries, notifications, orders, riders, users } from "../db/schema";
import { MessagingService } from "../messaging/messaging.service";
import { SettingsService } from "../settings/settings.service";
import { branchLabel } from "../checkout/branches";

export type OrderEvent =
  | "order_placed"
  | "payment_confirmed"
  | "packed"
  | "ready_for_pickup"
  | "dispatched"
  | "delivered"
  | "refund_sent"
  | "cancelled";

/** Settings > Notifications "Messages to customers": which row each update belongs to. */
const STEP: Record<OrderEvent, CustomerMessageStep> = {
  order_placed: "order_confirmed",
  payment_confirmed: "order_confirmed",
  packed: "ready",
  ready_for_pickup: "ready",
  dispatched: "handed_to_rider",
  delivered: "delivered",
  refund_sent: "refund_sent",
  cancelled: "cancelled",
};

const MAX_ATTEMPTS = 5;

/**
 * Order updates by SMS, WhatsApp and email, as chosen on Account > Notifications.
 * Rows are queued in the same transaction as the status change and sent by a worker
 * every few seconds, so a slow SMS gateway never holds up checkout or the webhook.
 */
@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Notifications");
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly messaging: MessagingService,
    private readonly settings: SettingsService,
  ) {}

  onModuleInit() {
    if (process.env.NOTIFICATIONS_WORKER === "off") return;
    // A database outage (or tables not migrated yet) must not take the whole API down:
    // log it once, keep trying, and say when it recovers.
    let failing = false;
    this.timer = setInterval(() => {
      this.flush().then(
        () => {
          if (failing) this.logger.log("Notifications are being sent again.");
          failing = false;
        },
        (error: unknown) => {
          if (!failing) this.logger.error(`Can't send notifications: ${describeDbError(error)}`);
          failing = true;
        },
      );
    }, 5_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /**
   * Queues the update on each channel the store uses for that step (Settings > Notifications)
   * and the shopper hasn't switched off (Account > Notifications).
   */
  async queue(tx: DbOrTx, input: { userId: string; orderId: string; event: OrderEvent }): Promise<void> {
    const [user] = await tx.select().from(users).where(eq(users.id, input.userId));
    if (!user) return;
    const store = (await this.settings.get()).messages[STEP[input.event]];
    const channels: string[] = [];
    if (store.sms && user.notifySms && user.phone) channels.push("sms");
    if (store.whatsapp && user.notifyWhatsapp && user.phone) channels.push("whatsapp");
    if (store.email && user.notifyEmail && user.email) channels.push("email");
    if (channels.length === 0) return;
    await tx
      .insert(notifications)
      .values(
        channels.map((channel) => ({ userId: input.userId, orderId: input.orderId, channel, eventType: input.event })),
      );
  }

  /** Sends what's pending. Safe to call concurrently; one run at a time. */
  async flush(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let sent = 0;
    try {
      const pending = await this.db
        .select()
        .from(notifications)
        .where(and(eq(notifications.status, "pending"), lt(notifications.attempts, MAX_ATTEMPTS)))
        .orderBy(asc(notifications.createdAt))
        .limit(50);
      for (const row of pending) {
        try {
          const message = await this.compose(row.eventType as OrderEvent, row.orderId);
          const [user] = await this.db.select().from(users).where(eq(users.id, row.userId));
          if (!message || !user) {
            await this.db.update(notifications).set({ status: "skipped" }).where(eq(notifications.id, row.id));
            continue;
          }
          if (row.channel === "sms" && user.phone) await this.messaging.sms({ to: user.phone, text: message.text });
          else if (row.channel === "whatsapp" && user.phone)
            await this.messaging.whatsapp({ to: user.phone, text: message.text });
          else if (row.channel === "email" && user.email)
            await this.messaging.email({ to: user.email, subject: message.subject, text: message.text });
          else {
            await this.db.update(notifications).set({ status: "skipped" }).where(eq(notifications.id, row.id));
            continue;
          }
          await this.db
            .update(notifications)
            .set({ status: "sent", sentAt: new Date(), attempts: row.attempts + 1 })
            .where(eq(notifications.id, row.id));
          sent += 1;
        } catch (error) {
          const attempts = row.attempts + 1;
          await this.db
            .update(notifications)
            .set({
              attempts,
              status: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
              lastError: String(error).slice(0, 255),
            })
            .where(eq(notifications.id, row.id));
          this.logger.warn(`Notification ${row.id} (${row.channel}) failed: ${String(error)}`);
        }
      }
    } finally {
      this.running = false;
    }
    return sent;
  }

  private async compose(event: OrderEvent, orderId: string | null): Promise<{ subject: string; text: string } | null> {
    if (!orderId) return null;
    const [order] = await this.db.select().from(orders).where(eq(orders.id, orderId));
    if (!order) return null;
    const n = order.orderNumber;
    const total = formatNaira(nairaToKobo(order.totalAmount));
    switch (event) {
      case "order_placed":
        return {
          subject: `Order ${n} is in`,
          text: `Sidi and Sons: order ${n} (${total}) is in. We'll text you as it's packed and on its way.`,
        };
      case "payment_confirmed":
        return {
          subject: `Receipt for order ${n}`,
          text: `Sidi and Sons: we've received your payment of ${total} for order ${n}. Our team is picking your items now.`,
        };
      case "packed":
        return {
          subject: `Order ${n} is packed`,
          text: `Sidi and Sons: order ${n} is packed and waiting for a rider.`,
        };
      case "ready_for_pickup": {
        const [branch] = await this.db.select().from(branches).where(eq(branches.id, order.branchId));
        const where = branch ? branchLabel(branch) : "the store";
        return {
          subject: `Order ${n} is ready for pickup`,
          text: `Sidi and Sons: order ${n} is ready for pickup at ${where}. Bring your order number.`,
        };
      }
      case "dispatched": {
        const [rider] = await this.db
          .select({ name: riders.fullName, phone: riders.phone })
          .from(deliveries)
          .innerJoin(riders, eq(riders.id, deliveries.riderId))
          .where(eq(deliveries.orderId, order.id));
        const who = rider ? ` with ${rider.name.split(" ")[0]} (${displayPhone(rider.phone)})` : "";
        return { subject: `Order ${n} is on the way`, text: `Sidi and Sons: order ${n} is on the way${who}.` };
      }
      case "delivered":
        return {
          subject: `Order ${n} was ${order.fulfillmentType === "pickup" ? "collected" : "delivered"}`,
          text: `Sidi and Sons: order ${n} was ${order.fulfillmentType === "pickup" ? "collected" : "delivered"}. Thank you for shopping with us.`,
        };
      case "refund_sent": {
        const amount = formatNaira(nairaToKobo(order.refundedAmount));
        return {
          subject: `Refund of ${amount} for order ${n}`,
          text: `Sidi and Sons: we've refunded ${amount} for order ${n}, for items that weighed less or weren't available. It usually shows within 3 to 5 working days.`,
        };
      }
      case "cancelled": {
        const note = order.cancelNote ? ` ${order.cancelNote.replace(/\.?$/, ".")}` : "";
        const refund =
          order.paymentMethod === "pay_on_delivery"
            ? ""
            : " Any payment taken will be refunded to you within 5 working days.";
        return {
          subject: `Order ${n} was cancelled`,
          text: `Sidi and Sons: order ${n} was cancelled.${note}${refund}`,
        };
      }
      default:
        return null;
    }
  }

  /** For tests: everything queued for an order. */
  forOrder(orderIds: string[]) {
    return this.db.select().from(notifications).where(inArray(notifications.orderId, orderIds));
  }
}

@Global()
@Module({ providers: [NotificationsService], exports: [NotificationsService] })
export class NotificationsModule {}

/** Drizzle wraps the driver's error; the cause says what actually went wrong. */
export function describeDbError(error: unknown): string {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const message = cause instanceof Error ? cause.message : String(cause);
  if (/ECONNREFUSED/.test(message)) return "the database isn't running (check Postgres / Docker).";
  if (/(relation|column) .* does not exist/.test(message)) return `${message}. Run pnpm db:migrate.`;
  return message;
}
