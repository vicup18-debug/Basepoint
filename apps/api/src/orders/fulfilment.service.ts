import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { displayPhone, formatNaira, koboToNaira, nairaToKobo } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import {
  auditLogs,
  branches,
  deliveries,
  inventory,
  orderItems,
  orderStatusEvents,
  orders,
  productVariants,
  products,
  promotions,
  riders,
  users,
} from "../db/schema";
import { cancelMarketplaceOrder } from "../common/marketplace-stock";
import { PaymentsService } from "../payments/payments.service";
import { NotificationsService } from "../notifications/notifications.service";
import { AlertsService } from "../alerts/alerts.service";
import { SettingsService } from "../settings/settings.service";
import { MessagingService } from "../messaging/messaging.service";

type Order = typeof orders.$inferSelect;
type Item = typeof orderItems.$inferSelect;

/** Who made a change: a staff member, a rider, or null for automatic steps. */
export interface Actor {
  id: string | null;
  name: string;
  /** Branches the actor may act on; null = any (main admin, the rider of that order, the system). */
  branchIds: string[] | null;
  isMain?: boolean;
}

export const CANCEL_REASONS: Record<string, string> = {
  items_not_available: "Items not available",
  customer_asked: "Customer asked to cancel",
  payment_problem: "Problem with payment",
  cannot_deliver: "We can't deliver to this address",
  other: "Other reason",
};

/** "Approx. 1kg, priced by weight" → 1, "500g" → 0.5 */
export function packKg(variantName: string): number | null {
  const match = variantName.match(/(\d+(?:\.\d+)?)\s?(kg|g)\b/i);
  if (!match) return null;
  const value = Number(match[1]);
  return match[2]!.toLowerCase() === "g" ? value / 1000 : value;
}

/**
 * Picking, packing and handing over an order (admin Order detail and the rider app).
 * Every change goes through here so the tracker, refunds, stock and messages stay right.
 */
@Injectable()
export class FulfilmentService {
  private readonly logger = new Logger("Fulfilment");

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly payments: PaymentsService,
    private readonly notifications: NotificationsService,
    private readonly alerts: AlertsService,
    private readonly settings: SettingsService,
    private readonly messaging: MessagingService,
  ) {}

  /** Adds a line to the order's Activity list. */
  async log(tx: DbOrTx, orderId: string, actorId: string | null, text: string): Promise<void> {
    await tx.insert(auditLogs).values({
      actorUserId: actorId,
      action: "order_activity",
      entityType: "order",
      entityId: orderId,
      details: { text },
    });
  }

  private async lock(tx: DbOrTx, orderId: string, actor: Actor, allowMarketplace = false): Promise<Order> {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order) throw new NotFoundException("Order not found");
    if (actor.branchIds && !actor.branchIds.includes(order.branchId)) throw new NotFoundException("Order not found");
    // Picking, packing and rider hand-over are the store's branch flow; each shop handles its own part of a marketplace order.
    if (order.isMarketplace && !allowMarketplace) {
      throw new ConflictException("Marketplace orders are handled shop by shop, not from the branch screens.");
    }
    return order;
  }

  private async status(tx: DbOrTx, order: Order, status: Order["status"], actorId: string | null, note?: string) {
    await tx.update(orders).set({ status }).where(eq(orders.id, order.id));
    await tx.insert(orderStatusEvents).values({ orderId: order.id, status, actorUserId: actorId, note });
  }

  // ---------- Picking ----------

  /** "Start picking" (also from the New order pop-up). */
  async startPicking(actor: Actor, orderId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.status !== "paid" && order.status !== "confirmed") {
        throw new ConflictException("Only new orders can be picked.");
      }
      if (order.pickingStartedAt) return;
      await tx
        .update(orders)
        .set({ pickingStartedAt: new Date(), pickingStartedBy: actor.id })
        .where(eq(orders.id, order.id));
      await this.log(tx, order.id, actor.id, `${actor.name} started picking`);
    });
  }

  private async lockItem(tx: DbOrTx, actor: Actor, orderId: string, itemId: string) {
    const order = await this.lock(tx, orderId, actor);
    if (order.status !== "paid" && order.status !== "confirmed") {
      throw new ConflictException("This order is already packed.");
    }
    if (!order.pickingStartedAt) {
      await tx
        .update(orders)
        .set({ pickingStartedAt: new Date(), pickingStartedBy: actor.id })
        .where(eq(orders.id, order.id));
      await this.log(tx, order.id, actor.id, `${actor.name} started picking`);
    }
    const [item] = await tx
      .select({ item: orderItems, variant: productVariants, product: products })
      .from(orderItems)
      .innerJoin(productVariants, eq(productVariants.id, orderItems.productVariantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(orderItems.id, itemId), eq(orderItems.orderId, order.id)));
    if (!item) throw new NotFoundException("Item not found");
    return { order, ...item };
  }

  /** The checkbox on "Items to pick". */
  async pick(actor: Actor, orderId: string, itemId: string, picked: boolean): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { order, item, product } = await this.lockItem(tx, actor, orderId, itemId);
      if (picked && product.soldByWeight && item.actualWeightKg === null) {
        throw new BadRequestException(`Weigh the ${item.productNameSnapshot.toLowerCase()} first.`);
      }
      await tx
        .update(orderItems)
        .set({ pickedAt: picked ? new Date() : null, ...(picked ? { unavailable: false } : {}) })
        .where(eq(orderItems.id, item.id));
      if (picked && item.unavailable) {
        await tx.update(orderItems).set({ finalLineTotal: null }).where(eq(orderItems.id, item.id));
      }
      await this.recomputeRefund(tx, order.id);
    });
  }

  /** Weighed items: "0.92 kg" → the price for what was weighed, "Refund ₦180". */
  async weigh(actor: Actor, orderId: string, itemId: string, kg: number): Promise<void> {
    if (!(kg > 0 && kg < 1000)) throw new BadRequestException("Enter the weight in kg, for example 0.92.");
    await this.db.transaction(async (tx) => {
      const { order, item, variant, product } = await this.lockItem(tx, actor, orderId, itemId);
      if (!product.soldByWeight) throw new BadRequestException("This item isn't sold by weight.");
      const orderedKg = (packKg(variant.variantName) ?? 1) * item.quantity;
      const line = nairaToKobo(item.lineTotal);
      // Priced per kg from what was ordered; never more than the shopper agreed to pay.
      const weighed = Math.round(((line / orderedKg) * kg) / 100) * 100;
      const final = Math.min(line, weighed);
      await tx
        .update(orderItems)
        .set({
          actualWeightKg: kg.toFixed(3),
          finalLineTotal: koboToNaira(final).toFixed(2),
          unavailable: false,
          pickedAt: new Date(),
        })
        .where(eq(orderItems.id, item.id));
      await this.recomputeRefund(tx, order.id);
    });
  }

  /** "Mark unavailable": the item isn't sent and is refunded. */
  async unavailable(actor: Actor, orderId: string, itemId: string, value: boolean): Promise<void> {
    await this.db.transaction(async (tx) => {
      const { order, item } = await this.lockItem(tx, actor, orderId, itemId);
      await tx
        .update(orderItems)
        .set({
          unavailable: value,
          pickedAt: null,
          finalLineTotal: value ? "0.00" : null,
          actualWeightKg: value ? null : item.actualWeightKg,
        })
        .where(eq(orderItems.id, item.id));
      if (value) await this.log(tx, order.id, actor.id, `${item.productNameSnapshot} marked unavailable`);
      await this.recomputeRefund(tx, order.id);
    });
  }

  /**
   * What goes back to the shopper for lighter or unavailable items, less the coupon's share
   * ("₦200 lighter, less the 10% coupon on that amount").
   */
  private async recomputeRefund(tx: DbOrTx, orderId: string): Promise<number> {
    const [order] = await tx
      .select({ order: orders, appliesTo: promotions.appliesTo })
      .from(orders)
      .leftJoin(promotions, eq(promotions.id, orders.promotionId))
      .where(eq(orders.id, orderId));
    if (!order) return 0;
    const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, orderId));
    const refund = refundFor(order.order, items, order.appliesTo);
    await tx
      .update(orders)
      .set({ refundDue: koboToNaira(refund).toFixed(2) })
      .where(eq(orders.id, orderId));
    return refund;
  }

  /** "Mark as packed": everything picked or marked unavailable. Sends the picking refund. */
  async markPacked(actor: Actor, orderId: string, options: { bags?: number; force?: boolean } = {}): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.status !== "paid" && order.status !== "confirmed") {
        throw new ConflictException("Only orders being prepared can be packed.");
      }
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      if (options.force) {
        // Staff tool (POST /staff/orders/:n/status): pack as ordered.
        await tx
          .update(orderItems)
          .set({ pickedAt: new Date() })
          .where(
            and(
              eq(orderItems.orderId, order.id),
              sql`${orderItems.pickedAt} is null`,
              eq(orderItems.unavailable, false),
            ),
          );
      } else {
        const left = items.filter((item) => !item.pickedAt && !item.unavailable);
        if (left.length) {
          throw new BadRequestException(
            `Finish picking first: ${left.length} ${left.length === 1 ? "item is" : "items are"} not picked.`,
          );
        }
      }
      if (items.length > 0 && items.every((item) => item.unavailable)) {
        throw new BadRequestException("Every item is unavailable. Cancel the order instead.");
      }
      if (!order.pickingStartedAt) {
        await tx
          .update(orders)
          .set({ pickingStartedAt: new Date(), pickingStartedBy: actor.id })
          .where(eq(orders.id, order.id));
      }
      // Unavailable items go back on the shelf count.
      for (const item of items.filter((row) => row.unavailable)) {
        await tx
          .update(inventory)
          .set({ quantityAvailable: sql`${inventory.quantityAvailable} + ${item.quantity}` })
          .where(and(eq(inventory.branchId, order.branchId), eq(inventory.productVariantId, item.productVariantId)));
      }
      await this.status(tx, order, "packed", actor.id);
      if (order.fulfillmentType === "delivery") {
        await tx
          .update(deliveries)
          .set({ bags: options.bags ?? Math.max(1, Math.ceil(items.reduce((n, i) => n + i.quantity, 0) / 8)) })
          .where(eq(deliveries.orderId, order.id));
      }
      await this.log(tx, order.id, actor.id, `${actor.name} marked it packed`);
      await this.sendPickingRefund(tx, order.id, actor);
      if (order.fulfillmentType === "delivery") {
        await this.notifications.queue(tx, { userId: order.userId, orderId: order.id, event: "packed" });
      }
    });
  }

  private async sendPickingRefund(tx: DbOrTx, orderId: string, actor: Actor): Promise<void> {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
    if (!order) return;
    const due = nairaToKobo(order.refundDue) - nairaToKobo(order.refundedAmount);
    if (due <= 0) return;
    if (order.paymentMethod === "pay_on_delivery") {
      // Nothing was paid yet: the rider simply collects less.
      await this.log(tx, order.id, actor.id, `${formatNaira(due)} taken off the amount to collect`);
      return;
    }
    const settings = await this.settings.get(tx);
    if (!settings.payments.refundAutomatically || due > settings.payments.refundApprovalAbove) {
      await tx.update(orders).set({ refundStatus: "pending_approval" }).where(eq(orders.id, order.id));
      await this.log(tx, order.id, actor.id, `Refund of ${formatNaira(due)} waiting for the main admin's approval`);
      return;
    }
    await this.refundNow(tx, order, due, actor);
  }

  private async refundNow(tx: DbOrTx, order: Order, amount: number, actor: Actor): Promise<void> {
    const sent = await this.payments.refundPart(tx, order.id, amount).catch((error: unknown) => {
      this.logger.error(`Refund for ${order.orderNumber} failed: ${String(error)}`);
      return null;
    });
    if (sent === null) {
      await tx.update(orders).set({ refundStatus: "failed" }).where(eq(orders.id, order.id));
      await this.log(tx, order.id, actor.id, `Refund of ${formatNaira(amount)} failed. Try again from this page.`);
      return;
    }
    await tx
      .update(orders)
      .set({
        refundedAmount: koboToNaira(nairaToKobo(order.refundedAmount) + amount).toFixed(2),
        refundStatus: "sent",
      })
      .where(eq(orders.id, order.id));
    await this.log(tx, order.id, actor.id, `Refunded ${formatNaira(amount)} for weight and unavailable items`);
    await this.notifications.queue(tx, { userId: order.userId, orderId: order.id, event: "refund_sent" });
  }

  /** Main admin: approve a refund above the limit (or retry a failed one). */
  async approveRefund(actor: Actor, orderId: string): Promise<void> {
    if (!actor.isMain) throw new ForbiddenException("Only the main admin can approve refunds.");
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      const due = nairaToKobo(order.refundDue) - nairaToKobo(order.refundedAmount);
      if (due <= 0) throw new ConflictException("There's nothing left to refund.");
      await this.refundNow(tx, order, due, actor);
    });
  }

  // ---------- Pickup ----------

  async readyForPickup(actor: Actor, orderId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.fulfillmentType !== "pickup") throw new BadRequestException("Delivery orders go to a rider.");
      if (order.status !== "packed") throw new ConflictException("Pack the order first.");
      await this.status(tx, order, "ready_for_pickup", actor.id);
      await this.log(tx, order.id, actor.id, "Ready for pickup at the counter");
      await this.notifications.queue(tx, { userId: order.userId, orderId: order.id, event: "ready_for_pickup" });
    });
  }

  /** "Mark as collected". Pay at pickup: how they paid at the counter. */
  async collected(actor: Actor, orderId: string, method?: "transfer" | "card" | "cash"): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.fulfillmentType !== "pickup") throw new BadRequestException("This is a delivery order.");
      if (order.status !== "ready_for_pickup") throw new ConflictException("The order isn't ready for pickup yet.");
      if (order.paymentMethod === "pay_on_delivery") {
        const amount = nairaToKobo(order.totalAmount) - nairaToKobo(order.refundDue);
        await this.payments.recordCollection(tx, order, method ?? "transfer", amount);
      }
      await this.status(tx, order, "delivered", actor.id);
      await this.log(tx, order.id, actor.id, "Collected by the customer");
      await this.notifications.queue(tx, { userId: order.userId, orderId: order.id, event: "delivered" });
    });
  }

  // ---------- Riders ----------

  /**
   * "Assign Sani": a rider from a dispatch company, booked by phone or WhatsApp, with the fee
   * agreed. The rider gets an SMS and sees it in the rider app ("New delivery"); staff can
   * also move it along here for riders who don't use the app.
   */
  async assignRider(actor: Actor, orderId: string, input: { riderId: string; fee?: number | null }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.fulfillmentType !== "delivery") throw new BadRequestException("Pickup orders don't need a rider.");
      if (!["paid", "confirmed", "packed"].includes(order.status)) {
        throw new ConflictException("A rider can only be assigned before the order leaves the branch.");
      }
      const [rider] = await tx.select().from(riders).where(eq(riders.id, input.riderId));
      if (!rider || !rider.isActive) throw new NotFoundException("Rider not found");
      if (!rider.isAvailable) throw new ConflictException(`${rider.fullName} isn't taking orders right now.`);
      const fee = input.fee ?? (rider.feePerDelivery ? nairaToKobo(rider.feePerDelivery) : null);
      if (fee === null || fee <= 0) throw new BadRequestException("Enter the fee agreed for this delivery.");
      const values = {
        riderId: rider.id,
        status: "assigned" as const,
        assignedAt: new Date(),
        assignedBy: actor.id,
        acceptedAt: null,
        arrivedAtBranchAt: null,
        thirdPartyFee: koboToNaira(fee).toFixed(2),
      };
      await tx
        .insert(deliveries)
        .values({ orderId: order.id, ...values })
        .onConflictDoUpdate({ target: deliveries.orderId, set: values });
      await this.log(
        tx,
        order.id,
        actor.id,
        `${rider.fullName}${rider.provider ? ` (${rider.provider})` : ""} assigned, fee ${formatNaira(fee)}`,
      );
      await this.textRider(tx, order, rider.phone);
    });
  }

  /** "Sani gets an SMS with the pickup and drop-off details" (and the rider app link). */
  private async textRider(tx: DbOrTx, order: Order, phone: string): Promise<void> {
    const [row] = await tx
      .select({ branch: branches, customer: users })
      .from(orders)
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .innerJoin(users, eq(users.id, orders.userId))
      .where(eq(orders.id, order.id));
    const address = order.addressId
      ? await tx.query.addresses.findFirst({ where: (a, { eq: is }) => is(a.id, order.addressId!) })
      : null;
    if (!row) return;
    const collect =
      order.paymentMethod === "pay_on_delivery"
        ? ` Collect ${formatNaira(nairaToKobo(order.totalAmount) - nairaToKobo(order.refundDue))} by transfer or POS, no cash.`
        : " Paid online, nothing to collect.";
    const riderAppUrl = process.env.RIDER_APP_URL?.trim();
    const drop = address
      ? `${address.fullName}, ${[address.line1, address.area].filter(Boolean).join(", ")} (${displayPhone(address.phone)})`
      : row.customer.fullName;
    await this.messaging
      .sms({
        to: phone,
        text: `Sidi and Sons delivery ${order.orderNumber}. Pick up: ${row.branch.name} branch, ${row.branch.address}. Drop off: ${drop}.${collect}${riderAppUrl ? ` Rider app: ${riderAppUrl}` : ""}`,
      })
      .catch((error: unknown) => this.logger.warn(`SMS to rider failed: ${String(error)}`));
  }

  /** The order leaves the branch with the rider ("Start delivery" in the rider app, or staff). */
  async handedToRider(actor: Actor, orderId: string, options: { onTheWay?: boolean } = {}): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.fulfillmentType !== "delivery") throw new BadRequestException("Pickup orders are collected.");
      if (order.status !== "packed") throw new ConflictException("The order isn't packed yet.");
      const [delivery] = await tx.select().from(deliveries).where(eq(deliveries.orderId, order.id));
      if (!delivery?.riderId) throw new BadRequestException("Assign a rider first.");
      const now = new Date();
      await tx
        .update(deliveries)
        .set({ status: options.onTheWay ? "en_route" : "picked_up", pickedUpAt: now })
        .where(eq(deliveries.id, delivery.id));
      await this.status(tx, order, "dispatched", actor.id);
      const [rider] = await tx.select().from(riders).where(eq(riders.id, delivery.riderId));
      await this.log(tx, order.id, actor.id, `Handed to ${rider?.fullName ?? "the rider"}`);
      await this.notifications.queue(tx, { userId: order.userId, orderId: order.id, event: "dispatched" });
    });
  }

  /** Staff, for riders not using the app: "On the way". */
  async onTheWay(actor: Actor, orderId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.status !== "dispatched") throw new ConflictException("Hand the order to the rider first.");
      await tx.update(deliveries).set({ status: "en_route" }).where(eq(deliveries.orderId, order.id));
      await this.log(tx, order.id, actor.id, "On the way");
    });
  }

  /**
   * Delivered: by the rider ("Confirm delivered") or staff. Pay on delivery is by transfer or
   * POS only: dispatch riders don't carry cash for Sidi and Sons.
   */
  async delivered(
    actor: Actor,
    orderId: string,
    collection?: { method: "transfer" | "card"; handedTo: "customer" | "someone_else" },
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.status !== "dispatched") throw new ConflictException("This order isn't out for delivery.");
      const amount = nairaToKobo(order.totalAmount) - nairaToKobo(order.refundDue);
      const pod = order.paymentMethod === "pay_on_delivery";
      if (pod) {
        if (!collection) throw new BadRequestException("Say how the customer paid.");
        if ((collection.method as string) === "cash") {
          throw new BadRequestException("Delivery orders are paid by transfer or POS, not cash.");
        }
        await this.payments.recordCollection(tx, order, collection.method, amount);
      }
      await tx
        .update(deliveries)
        .set({
          status: "delivered",
          deliveredAt: new Date(),
          failureReason: null,
          ...(pod
            ? {
                collectedMethod: collection!.method,
                collectedAmount: koboToNaira(amount).toFixed(2),
                handedTo: collection!.handedTo,
              }
            : collection
              ? { handedTo: collection.handedTo }
              : {}),
        })
        .where(eq(deliveries.orderId, order.id));
      await this.status(tx, order, "delivered", actor.id);
      const [who] = await tx
        .select({ rider: riders.fullName })
        .from(deliveries)
        .leftJoin(riders, eq(riders.id, deliveries.riderId))
        .where(eq(deliveries.orderId, order.id));
      const [branch] = await tx.select({ name: branches.name }).from(branches).where(eq(branches.id, order.branchId));
      const row = { rider: who?.rider ?? null, branch: branch?.name ?? null };
      await this.log(
        tx,
        order.id,
        actor.id,
        pod ? `Delivered, ${formatNaira(amount)} collected by ${collection!.method}` : "Delivered",
      );
      await this.alerts.add(tx, {
        kind: "rider",
        type: "delivered",
        branchId: order.branchId,
        orderId: order.id,
        title: `${order.orderNumber} delivered`,
        detail: `${row?.branch ?? ""} · by ${row?.rider ?? "rider"}`,
      });
      await this.notifications.queue(tx, { userId: order.userId, orderId: order.id, event: "delivered" });
    });
  }

  /** Rider: "Can't deliver?" — the branch is alerted straight away. */
  async deliveryProblem(actor: Actor, orderId: string, reason: string, note?: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor);
      if (order.status !== "dispatched") throw new ConflictException("This order isn't out for delivery.");
      await tx
        .update(deliveries)
        .set({ failureReason: reason, failureNote: note ?? null, failedAt: new Date() })
        .where(eq(deliveries.orderId, order.id));
      const [customer] = await tx.select().from(users).where(eq(users.id, order.userId));
      const first = customer?.fullName.split(" ")[0] ?? "Customer";
      const text: Record<string, string> = {
        not_answering: `${first} is not answering`,
        wrong_address: "Wrong or unclear address",
        refused: `${first} refused the order`,
        other: note || "Something else",
      };
      await this.log(tx, order.id, actor.id, `Rider can't deliver: ${text[reason] ?? reason}`);
      await this.alerts.add(tx, {
        kind: "rider",
        type: "delivery_problem",
        branchId: order.branchId,
        orderId: order.id,
        title: `${actor.name} can't deliver ${order.orderNumber}`,
        detail: text[reason] ?? reason,
      });
    });
  }

  // ---------- Cancelling ----------

  /**
   * Staff "Cancel order": refund (with delivery while the rider hasn't picked it up),
   * stock back on the shelf, and the customer told by SMS and email with the note.
   */
  async cancel(actor: Actor, orderId: string, input: { reason: string; note?: string | null }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const order = await this.lock(tx, orderId, actor, true);
      const [delivery] = await tx.select().from(deliveries).where(eq(deliveries.orderId, order.id));
      const cancellable =
        ["pending_payment", "paid", "confirmed", "packed", "ready_for_pickup"].includes(order.status) ||
        (order.status === "dispatched" && Boolean(delivery?.failedAt));
      if (!cancellable) throw new ConflictException("This order can no longer be cancelled.");
      await tx
        .update(orders)
        .set({ cancelReason: input.reason, cancelNote: input.note?.trim() || null })
        .where(eq(orders.id, order.id));
      await this.cancelInside(
        tx,
        { ...order, cancelNote: input.note ?? null },
        actor,
        CANCEL_REASONS[input.reason] ?? input.reason,
      );
    });
  }

  /** Shared by staff and shopper cancellation. */
  async cancelInside(tx: DbOrTx, order: Order, actor: Actor, note: string): Promise<void> {
    const accepted = ["paid", "confirmed", "packed", "ready_for_pickup", "dispatched"].includes(order.status);
    if (accepted) {
      // Refund first: if Paystack refuses, the order stays as it was.
      const [delivery] = await tx.select().from(deliveries).where(eq(deliveries.orderId, order.id));
      if (order.paymentMethod !== "pay_on_delivery") {
        const keepDelivery = Boolean(delivery?.pickedUpAt);
        await this.payments.refundOrder(tx, order.id, keepDelivery ? nairaToKobo(order.deliveryFee) : 0);
      }
      const items = await tx.select().from(orderItems).where(eq(orderItems.orderId, order.id));
      const packed = ["packed", "ready_for_pickup", "dispatched"].includes(order.status);
      for (const item of items) {
        // Marketplace stock is given back below, sub-order by sub-order.
        if (order.isMarketplace) continue;
        // Once packed, unavailable items were already put back.
        if (packed && item.unavailable) continue;
        await tx
          .update(inventory)
          .set({ quantityAvailable: sql`${inventory.quantityAvailable} + ${item.quantity}` })
          .where(and(eq(inventory.branchId, order.branchId), eq(inventory.productVariantId, item.productVariantId)));
      }
      if (order.promotionId) {
        await tx
          .update(promotions)
          .set({ timesUsed: sql`GREATEST(${promotions.timesUsed} - 1, 0)` })
          .where(eq(promotions.id, order.promotionId));
      }
      if (delivery) {
        await tx.update(deliveries).set({ status: "failed" }).where(eq(deliveries.id, delivery.id));
      }
      await tx.insert(auditLogs).values({
        actorUserId: actor.id,
        action: "order_cancelled_refunded",
        entityType: "order",
        entityId: order.id,
        details: { orderNumber: order.orderNumber },
      });
    }
    // Held stock goes back whether or not the order had been paid (a marketplace order holds it from checkout).
    if (order.isMarketplace) await cancelMarketplaceOrder(tx, order.id, "order_cancelled");
    await this.status(tx, order, "cancelled", actor.id, note);
    await this.log(tx, order.id, actor.id, `Cancelled by ${actor.name}: ${note}`);
    if (order.status !== "pending_payment") {
      await this.notifications.queue(tx, { userId: order.userId, orderId: order.id, event: "cancelled" });
    }
  }

  /** Riders and staff: what's left to collect for a pay-on-delivery order. */
  static collectFor(order: Pick<Order, "totalAmount" | "refundDue">): number {
    return nairaToKobo(order.totalAmount) - nairaToKobo(order.refundDue);
  }

  /** Items of an order, in the order they were added. */
  items(orderId: string) {
    return this.db.select().from(orderItems).where(eq(orderItems.orderId, orderId)).orderBy(asc(orderItems.position));
  }

  async riderIdsByOrder(orderIds: string[]): Promise<Map<string, string | null>> {
    if (!orderIds.length) return new Map();
    const rows = await this.db
      .select({ orderId: deliveries.orderId, riderId: deliveries.riderId })
      .from(deliveries)
      .where(inArray(deliveries.orderId, orderIds));
    return new Map(rows.map((row) => [row.orderId, row.riderId]));
  }
}

/** Lighter weighed items and unavailable items, less the coupon's share of them. */
export function refundFor(
  order: Pick<Order, "subtotal" | "discountAmount">,
  items: Pick<Item, "lineTotal" | "finalLineTotal">[],
  couponAppliesTo: string | null,
): number {
  const difference = items.reduce(
    (sum, item) =>
      sum + (item.finalLineTotal === null ? 0 : nairaToKobo(item.lineTotal) - nairaToKobo(item.finalLineTotal)),
    0,
  );
  if (difference <= 0) return 0;
  const subtotal = nairaToKobo(order.subtotal);
  const discount = nairaToKobo(order.discountAmount);
  const itemCoupon = couponAppliesTo !== "delivery_fee" && subtotal > 0 ? discount / subtotal : 0;
  return Math.round((difference * (1 - itemCoupon)) / 100) * 100;
}
