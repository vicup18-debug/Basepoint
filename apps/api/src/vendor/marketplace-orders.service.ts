import {
  ConflictException,
  Injectable,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { and, asc, count, desc, eq, ilike, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { koboToNaira, nairaToKobo } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import {
  addresses,
  orderItems,
  orderStatusEvents,
  orders,
  productVariants,
  products,
  subOrders,
  users,
  vendors,
} from "../db/schema";
import { assetUrl } from "../common/assets";
import { postDelivered } from "../common/ledger";
import { releaseSubOrderStock } from "../common/marketplace-stock";
import { MessagingService } from "../messaging/messaging.service";
import { PaymentsService } from "../payments/payments.service";
import { readMarketplaceConfig } from "./marketplace.service";

type SubOrder = typeof subOrders.$inferSelect;
type SubStatus = SubOrder["status"];
type OrderStatus = (typeof orders.$inferSelect)["status"];

export const ORDER_TABS = ["awaiting_vendor", "accepted", "packed", "with_courier", "delivered", "cancelled"] as const;
export const orderListQuery = z.object({
  status: z.enum(ORDER_TABS).optional(),
  q: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
const PAGE_SIZE = 20;
/** Statuses in which a shop's part of an order is still open (it can be cancelled). */
const OPEN: SubStatus[] = ["awaiting_vendor", "accepted", "packed"];
const DONE: SubStatus[] = ["delivered", "completed"];

const naira = (kobo: number) => koboToNaira(kobo).toFixed(2);

/**
 * What happens to each shop's part of a marketplace order after it is paid: the shop accepts,
 * packs, and the dispatch company collects and delivers it. The whole order's status follows
 * its parts. A shop that declines (or doesn't answer in time) is refunded its own share only.
 */
@Injectable()
export class MarketplaceOrdersService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly payments: PaymentsService,
    private readonly messaging: MessagingService,
  ) {}

  onModuleInit() {
    if (process.env.ORDER_EXPIRY_WORKER === "off") return;
    this.timer = setInterval(
      () => void this.expireUnaccepted().catch(() => undefined),
      (Number(process.env.UNPAID_SWEEP_SECONDS) || 600) * 1000,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  // ---------- reading ----------

  /** A shop's orders (vendorId given) or every shop's (staff). Newest first, except those waiting on the shop: soonest deadline first. */
  async list(query: z.infer<typeof orderListQuery>, vendorId?: string) {
    const search = query.q ? `%${query.q.replace(/[%_]/g, "")}%` : null;
    const base = and(
      vendorId ? eq(subOrders.vendorId, vendorId) : undefined,
      sql`${subOrders.status} <> 'pending_payment'`,
      search ? or(ilike(subOrders.subOrderNumber, search), ilike(orders.orderNumber, search)) : undefined,
    );
    const rows = await this.db
      .select({
        sub: subOrders,
        orderNumber: orders.orderNumber,
        placedAt: orders.createdAt,
        buyer: users.fullName,
        shop: vendors.name,
      })
      .from(subOrders)
      .innerJoin(orders, eq(orders.id, subOrders.orderId))
      .innerJoin(users, eq(users.id, orders.userId))
      .innerJoin(vendors, eq(vendors.id, subOrders.vendorId))
      .where(and(base, query.status ? eq(subOrders.status, query.status) : undefined))
      .orderBy(query.status === "awaiting_vendor" ? asc(subOrders.vendorAcceptDeadline) : desc(orders.createdAt))
      .limit(PAGE_SIZE)
      .offset((query.page - 1) * PAGE_SIZE);
    const tabs = await this.db
      .select({ status: subOrders.status, n: count() })
      .from(subOrders)
      .innerJoin(orders, eq(orders.id, subOrders.orderId))
      .where(base)
      .groupBy(subOrders.status);
    const items = rows.length
      ? await this.db
          .select({
            subOrderId: orderItems.subOrderId,
            name: orderItems.productNameSnapshot,
            quantity: orderItems.quantity,
          })
          .from(orderItems)
          .where(
            inArray(
              orderItems.subOrderId,
              rows.map((row) => row.sub.id),
            ),
          )
      : [];
    const num = (...statuses: string[]) =>
      tabs.filter((tab) => statuses.includes(tab.status)).reduce((sum, tab) => sum + tab.n, 0);
    return {
      items: rows.map(({ sub, orderNumber, placedAt, buyer, shop }) => {
        const mine = items.filter((item) => item.subOrderId === sub.id);
        return {
          id: sub.id,
          number: sub.subOrderNumber,
          orderNumber,
          status: sub.status,
          placedAt,
          buyerFirstName: buyer.split(" ")[0] ?? buyer,
          shop,
          itemCount: mine.reduce((sum, item) => sum + item.quantity, 0),
          firstItem: mine[0]?.name ?? null,
          subtotal: nairaToKobo(sub.subtotal),
          commission: nairaToKobo(sub.commissionAmount),
          net: nairaToKobo(sub.vendorNet),
          acceptBy: sub.vendorAcceptDeadline,
        };
      }),
      page: query.page,
      pageSize: PAGE_SIZE,
      counts: {
        awaiting_vendor: num("awaiting_vendor"),
        accepted: num("accepted"),
        packed: num("packed"),
        with_courier: num("with_courier"),
        delivered: num("delivered", "completed"),
        cancelled: num("cancelled"),
      },
    };
  }

  /**
   * One shop's part of an order. The shop sees what to pack and what it earns, and only the buyer's
   * first name: delivery is the dispatch company's job. Staff (no vendorId) also see where it goes.
   */
  async detail(subOrderId: string, vendorId?: string) {
    const [row] = await this.db
      .select({ sub: subOrders, order: orders, buyer: users.fullName, shop: vendors })
      .from(subOrders)
      .innerJoin(orders, eq(orders.id, subOrders.orderId))
      .innerJoin(users, eq(users.id, orders.userId))
      .innerJoin(vendors, eq(vendors.id, subOrders.vendorId))
      .where(and(eq(subOrders.id, subOrderId), vendorId ? eq(subOrders.vendorId, vendorId) : undefined));
    if (!row || row.sub.status === "pending_payment") throw new NotFoundException("Not found");
    const items = await this.db
      .select({
        id: orderItems.id,
        name: orderItems.productNameSnapshot,
        option: productVariants.variantName,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
        lineTotal: orderItems.lineTotal,
        imageUrl: products.imageUrl,
      })
      .from(orderItems)
      .innerJoin(productVariants, eq(productVariants.id, orderItems.productVariantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(eq(orderItems.subOrderId, subOrderId))
      .orderBy(asc(orderItems.position));
    const [address] =
      vendorId || !row.order.addressId
        ? []
        : await this.db.select().from(addresses).where(eq(addresses.id, row.order.addressId));
    const { sub } = row;
    return {
      id: sub.id,
      number: sub.subOrderNumber,
      orderNumber: row.order.orderNumber,
      status: sub.status,
      placedAt: row.order.createdAt,
      buyerFirstName: row.buyer.split(" ")[0] ?? row.buyer,
      items: items.map((item) => ({
        id: item.id,
        name: item.name,
        option: item.option,
        quantity: item.quantity,
        unitPrice: nairaToKobo(item.unitPrice),
        lineTotal: nairaToKobo(item.lineTotal),
        imageUrl: assetUrl(item.imageUrl),
      })),
      money: {
        subtotal: nairaToKobo(sub.subtotal),
        commission: nairaToKobo(sub.commissionAmount),
        commissionRateBps: sub.commissionRateBps,
        net: nairaToKobo(sub.vendorNet),
        // The delivery fee pays the dispatch company; it is not the shop's money.
        deliveryFee: nairaToKobo(sub.deliveryFee),
      },
      acceptBy: sub.vendorAcceptDeadline,
      acceptedAt: sub.acceptedAt,
      packedAt: sub.packedAt,
      handedOverAt: sub.handedOverAt,
      deliveredAt: sub.deliveredAt,
      releaseAt: sub.releaseAt,
      cancelledAt: sub.cancelledAt,
      cancelReason: sub.cancelReason,
      shop: {
        id: row.shop.id,
        name: row.shop.name,
        phone: row.shop.phone,
        city: row.shop.city,
        addressLine: row.shop.addressLine,
      },
      // Staff only: where the parcel goes.
      delivery: address
        ? {
            name: address.fullName,
            phone: address.phone,
            line1: address.line1,
            line2: address.line2,
            area: address.area,
            city: address.city,
            state: address.state,
            landmark: address.landmark,
          }
        : null,
    };
  }

  // ---------- the shop's steps ----------

  /** The shop takes the order. */
  async accept(vendorId: string, id: string): Promise<void> {
    await this.step(id, ["awaiting_vendor"], "accepted", { acceptedAt: new Date() }, vendorId);
  }

  /** The shop says it can't fill its part (before or after accepting, but before packing). */
  async decline(vendorId: string, id: string, reason: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const sub = await this.lockSubOrder(tx, id, vendorId);
      if (sub.status !== "awaiting_vendor" && sub.status !== "accepted") {
        throw new ConflictException("This order can only be declined before it is packed.");
      }
      await this.cancel(tx, sub, "vendor_declined", reason);
    });
  }

  /** The shop has the parcel ready for the dispatch company to collect. */
  async markPacked(vendorId: string, id: string): Promise<void> {
    await this.step(id, ["accepted"], "packed", { packedAt: new Date() }, vendorId);
  }

  // ---------- the dispatch company's steps (staff record them) ----------

  async markPickedUp(staffId: string, id: string): Promise<void> {
    await this.step(id, ["packed"], "with_courier", { handedOverAt: new Date() }, undefined, staffId);
  }

  async markDelivered(staffId: string, id: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const sub = await this.lockSubOrder(tx, id);
      if (sub.status !== "with_courier")
        throw new ConflictException("Only a parcel that is on its way can be delivered.");
      const [config, [vendor]] = await Promise.all([
        readMarketplaceConfig(tx),
        tx.select({ hold: vendors.holdDaysOverride }).from(vendors).where(eq(vendors.id, sub.vendorId)),
      ]);
      const now = new Date();
      // Payment to the shop waits until the return window has passed (a new shop can be given longer).
      const days = vendor?.hold ?? config.returnWindowDays;
      await tx
        .update(subOrders)
        .set({ status: "delivered", deliveredAt: now, releaseAt: new Date(now.getTime() + days * 86_400_000) })
        .where(eq(subOrders.id, id));
      // The shop has earned this: book the sale and the commission (held until the return window closes).
      await postDelivered(tx, sub);
      await this.syncParent(tx, sub.orderId, staffId, `${sub.subOrderNumber} delivered`);
    });
  }

  // ---------- internals ----------

  private async lockSubOrder(tx: DbOrTx, id: string, vendorId?: string): Promise<SubOrder> {
    const [sub] = await tx
      .select()
      .from(subOrders)
      .where(and(eq(subOrders.id, id), vendorId ? eq(subOrders.vendorId, vendorId) : undefined))
      .for("update");
    if (!sub || sub.status === "pending_payment") throw new NotFoundException("Not found");
    return sub;
  }

  /** One forward step: only allowed from the listed statuses, then the whole order is brought up to date. */
  private async step(
    id: string,
    from: SubStatus[],
    to: SubStatus,
    patch: Partial<typeof subOrders.$inferInsert>,
    vendorId?: string,
    staffId?: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      const sub = await this.lockSubOrder(tx, id, vendorId);
      if (!from.includes(sub.status))
        throw new ConflictException(`This order can't move on from "${sub.status.replace("_", " ")}".`);
      await tx
        .update(subOrders)
        .set({ status: to, ...patch })
        .where(eq(subOrders.id, id));
      await this.syncParent(tx, sub.orderId, staffId ?? null, `${sub.subOrderNumber} ${to.replace("_", " ")}`);
    });
  }

  /**
   * Cancels one shop's part: its stock goes back, the shopper is refunded that shop's share (items and
   * its delivery fee), and the rest of the order carries on. If it was the last part, the order is cancelled.
   */
  private async cancel(tx: DbOrTx, sub: SubOrder, reason: string, note: string): Promise<void> {
    await tx
      .update(subOrders)
      .set({ status: "cancelled", cancelledAt: new Date(), cancelReason: reason })
      .where(eq(subOrders.id, sub.id));
    await releaseSubOrderStock(tx, [sub.id]);
    const refund = nairaToKobo(sub.subtotal) + nairaToKobo(sub.deliveryFee);
    await this.payments.refundPart(tx, sub.orderId, refund);
    await tx
      .update(orders)
      .set({ refundedAmount: sql`${orders.refundedAmount} + ${naira(refund)}` })
      .where(eq(orders.id, sub.orderId));
    await this.syncParent(tx, sub.orderId, null, `${sub.subOrderNumber} cancelled: ${note}`.slice(0, 255));
  }

  /** The order's status follows its parts: packed when all are ready, dispatched once any has left, delivered when all have arrived. */
  async syncParent(tx: DbOrTx, orderId: string, actorId: string | null, note: string): Promise<void> {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order || order.status === "pending_payment" || order.status === "cancelled") return;
    const parts = await tx.select({ status: subOrders.status }).from(subOrders).where(eq(subOrders.orderId, orderId));
    const live = parts.map((part) => part.status).filter((status) => status !== "cancelled");
    let target: OrderStatus | null = null;
    const current: OrderStatus = order.status;
    if (live.length === 0) target = "cancelled";
    else if (live.every((status) => DONE.includes(status))) target = "delivered";
    else if (live.some((status) => status === "with_courier" || DONE.includes(status))) target = "dispatched";
    else if (live.every((status) => status === "packed")) target = "packed";
    if (target && target !== current) {
      await tx.update(orders).set({ status: target }).where(eq(orders.id, orderId));
      await tx.insert(orderStatusEvents).values({ orderId, status: target, actorUserId: actorId, note });
      // Everything was refunded share by share; this marks the payment as refunded.
      if (target === "cancelled") await this.payments.refundOrder(tx, orderId);
    } else {
      await tx.insert(orderStatusEvents).values({ orderId, status: order.status, actorUserId: actorId, note });
    }
  }

  /** A shop that doesn't accept in time loses the order: cancelled, stock released, shopper refunded. */
  async expireUnaccepted(now = new Date()): Promise<number> {
    const late = await this.db
      .select({ id: subOrders.id })
      .from(subOrders)
      .where(and(eq(subOrders.status, "awaiting_vendor"), lt(subOrders.vendorAcceptDeadline, now)))
      .limit(50);
    let cancelled = 0;
    for (const { id } of late) {
      const done = await this.db.transaction(async (tx) => {
        const sub = await this.lockSubOrder(tx, id).catch(() => null);
        if (!sub || sub.status !== "awaiting_vendor") return null;
        await this.cancel(tx, sub, "vendor_no_response", "the shop didn't accept in time");
        return sub;
      });
      if (!done) continue;
      cancelled += 1;
      const [owner] = await this.db
        .select({ email: users.email })
        .from(users)
        .innerJoin(vendors, eq(vendors.id, done.vendorId))
        .where(
          eq(
            users.id,
            sql`(SELECT user_id FROM vendor_members WHERE vendor_id = ${done.vendorId} AND role = 'owner' LIMIT 1)`,
          ),
        );
      if (owner?.email) {
        await this.messaging
          .email({
            to: owner.email,
            subject: `Order ${done.subOrderNumber} was cancelled`,
            text: `You didn't accept order ${done.subOrderNumber} in time, so it was cancelled and the customer was refunded. Accept new orders quickly to keep your shop in good standing.`,
          })
          .catch(() => undefined);
      }
    }
    return cancelled;
  }
}

export const declineBody = z.object({
  reason: z.string().trim().min(5, "Tell us why (at least 5 characters).").max(200),
});
