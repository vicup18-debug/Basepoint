import { Global, Injectable, Logger, Module, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { and, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { formatNaira, nairaToKobo } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import {
  branches,
  inventory,
  orderItems,
  orders,
  productVariants,
  products,
  staffAlerts,
  userBranchAssignments,
  users,
} from "../db/schema";
import { MessagingService } from "../messaging/messaging.service";
import { SettingsService } from "../settings/settings.service";

/**
 * Staff alerts: the admin bell (Notifications panel) and the "New order" pop-up.
 * Branch staff see their branch's alerts; head office sees every branch.
 */
@Injectable()
export class AlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger("Alerts");
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly messaging: MessagingService,
  ) {}

  onModuleInit() {
    if (process.env.ALERTS_WORKER === "off") return;
    // "Warn when an order waits longer than …": checked every minute.
    this.timer = setInterval(() => {
      this.checkWaitingOrders().catch((error: unknown) => this.logger.warn(`Waiting-order check failed: ${error}`));
    }, 60_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** "New order SS-1046 · Malali branch · 6 items · ₦12,300 · Paid" */
  async newOrder(tx: DbOrTx, orderId: string): Promise<void> {
    const [order] = await tx
      .select({ order: orders, branch: branches })
      .from(orders)
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .where(eq(orders.id, orderId));
    if (!order) return;
    const [{ count } = { count: 0 }] = await tx
      .select({ count: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int` })
      .from(orderItems)
      .where(eq(orderItems.orderId, orderId));
    const paid = order.order.paymentMethod === "pay_on_delivery" ? "Pay on delivery" : "Paid";
    await tx.insert(staffAlerts).values({
      kind: "order",
      type: "new_order",
      branchId: order.branch.id,
      orderId,
      title: `New order ${order.order.orderNumber}`,
      detail: `${order.branch.name} · ${count} ${count === 1 ? "item" : "items"} · ${formatNaira(nairaToKobo(order.order.totalAmount))} · ${paid}`,
    });
    const settings = await this.settings.get();
    if (settings.alerts.newOrderSms) {
      for (const phone of await this.managerPhones(tx, order.branch.id)) {
        await this.messaging
          .sms({ to: phone, text: `New Sidi and Sons order ${order.order.orderNumber} at ${order.branch.name}.` })
          .catch(() => undefined);
      }
    }
  }

  /** After stock changes: "Ground spice mix is out of stock" / "Green apples are running low". */
  async stockChanged(tx: DbOrTx, branchId: string, variantIds: string[]): Promise<void> {
    if (variantIds.length === 0) return;
    const settings = await this.settings.get();
    if (!settings.alerts.lowStock) return;
    const rows = await tx
      .select({ stock: inventory, name: products.name, branch: branches.name })
      .from(inventory)
      .innerJoin(productVariants, eq(productVariants.id, inventory.productVariantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .innerJoin(branches, eq(branches.id, inventory.branchId))
      .where(and(eq(inventory.branchId, branchId), inArray(inventory.productVariantId, variantIds)));
    for (const row of rows) {
      const out = row.stock.quantityAvailable <= 0;
      const low = row.stock.quantityAvailable <= row.stock.lowStockThreshold;
      if (!out && !low) continue;
      const type = out ? "out_of_stock" : "low_stock";
      // One alert per product, branch and kind per day is enough.
      const [recent] = await tx
        .select({ id: staffAlerts.id })
        .from(staffAlerts)
        .where(
          and(
            eq(staffAlerts.type, type),
            eq(staffAlerts.branchId, branchId),
            eq(staffAlerts.productVariantId, row.stock.productVariantId),
            sql`${staffAlerts.createdAt} > now() - interval '1 day'`,
          ),
        )
        .limit(1);
      if (recent) continue;
      await tx.insert(staffAlerts).values({
        kind: "stock",
        type,
        branchId,
        productVariantId: row.stock.productVariantId,
        title: out ? `${row.name} is out of stock` : `${row.name} is running low`,
        detail: out
          ? `${row.branch} · hidden from shoppers there`
          : `${row.branch} · ${row.stock.quantityAvailable} left`,
      });
      if (out && settings.alerts.outOfStockSms) {
        for (const phone of await this.managerPhones(tx, branchId)) {
          await this.messaging
            .sms({ to: phone, text: `${row.name} is out of stock at ${row.branch}.` })
            .catch(() => undefined);
        }
      }
    }
  }

  async add(
    tx: DbOrTx,
    alert: {
      kind: "order" | "stock" | "rider";
      type: string;
      branchId: string | null;
      orderId?: string;
      title: string;
      detail?: string;
    },
  ): Promise<void> {
    await tx.insert(staffAlerts).values(alert);
  }

  /** "SS-1035 has waited 32 minutes · Barnawa · not picked yet" */
  async checkWaitingOrders(now = new Date()): Promise<number> {
    const settings = await this.settings.get();
    const cutoff = new Date(now.getTime() - settings.alerts.waitWarningMinutes * 60_000);
    const waiting = await this.db
      .select({ order: orders, branch: branches.name })
      .from(orders)
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .where(
        and(
          inArray(orders.status, ["paid", "confirmed"]),
          isNull(orders.pickingStartedAt),
          isNull(orders.waitAlertedAt),
          lt(orders.createdAt, cutoff),
        ),
      );
    for (const { order, branch } of waiting) {
      // Orders taken after closing wait for opening time; they're not late yet.
      if (order.placedAfterHours && !(await this.branchOpenSince(order.branchId, cutoff))) continue;
      const minutes = Math.round((now.getTime() - order.createdAt.getTime()) / 60_000);
      await this.db.transaction(async (tx) => {
        await tx.update(orders).set({ waitAlertedAt: now }).where(eq(orders.id, order.id));
        await tx.insert(staffAlerts).values({
          kind: "order",
          type: "order_waiting",
          branchId: order.branchId,
          orderId: order.id,
          title: `${order.orderNumber} has waited ${minutes} minutes`,
          detail: `${branch} · not picked yet`,
        });
      });
    }
    return waiting.length;
  }

  private async branchOpenSince(_branchId: string, _since: Date): Promise<boolean> {
    // Branches open at the same time; an after-hours order is late once opening time plus the wait has passed.
    const settings = await this.settings.get();
    const [h, m] = settings.hours.opensAt.split(":").map(Number);
    const lagos = new Date(Date.now() + 60 * 60_000); // Africa/Lagos is UTC+1 all year
    const minutes = lagos.getUTCHours() * 60 + lagos.getUTCMinutes();
    return minutes >= (h ?? 8) * 60 + (m ?? 0) + settings.alerts.waitWarningMinutes;
  }

  /** Branch managers' phones (and head office for alerts that need someone). */
  private async managerPhones(tx: DbOrTx, branchId: string): Promise<string[]> {
    const rows = await tx
      .select({ phone: users.phone })
      .from(userBranchAssignments)
      .innerJoin(users, eq(users.id, userBranchAssignments.userId))
      .where(
        and(eq(userBranchAssignments.branchId, branchId), eq(users.role, "store_admin"), eq(users.isActive, true)),
      );
    return rows.map((row) => row.phone).filter((phone): phone is string => Boolean(phone));
  }
}

@Global()
@Module({ providers: [AlertsService], exports: [AlertsService] })
export class AlertsModule {}
