import { Injectable } from "@nestjs/common";
import { and, asc, count, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { formatNaira, nairaToKobo, type DashboardDto, type DashboardRange, type KpiDto } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import {
  branches,
  deliveries,
  inventory,
  orderItems,
  orderStatusEvents,
  orders,
  productVariants,
  products,
} from "../db/schema";
import { dayName, greeting, lagosStartOfDay, shortDayName } from "../common/time";
import { SettingsService } from "../settings/settings.service";
import { branchScope, inScope, type StaffContext } from "./staff";

/** Orders that count as sales: accepted (paid or pay on delivery), not cancelled. */
export const SOLD = ["paid", "confirmed", "packed", "ready_for_pickup", "dispatched", "delivered"] as const;

/** Chart and report labels in millions: "₦0.91m", "₦1.25m" (2 places), "₦8.3m total" (1 place). */
export function millions(kobo: number, digits = 2): string {
  return `₦${(kobo / 100 / 1_000_000).toFixed(digits)}m`;
}

export function changeNote(
  current: number,
  previous: number,
  against: string,
): { note: string | null; tone: KpiDto["noteTone"] } {
  if (previous <= 0) return { note: null, tone: "secondary" };
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) return { note: `Same as ${against}`, tone: "secondary" };
  return pct > 0
    ? { note: `${pct}% more than ${against}`, tone: "success" }
    : { note: `${Math.abs(pct)}% less than ${against}`, tone: "warning" };
}

@Injectable()
export class AdminDashboardService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly settings: SettingsService,
  ) {}

  /** Sales, order count and accepted-then-cancelled count between two times. */
  async totals(scope: string[] | null, from: Date, to: Date) {
    const [sold] = await this.db
      .select({ sales: sql<string>`coalesce(sum(${orders.totalAmount} - ${orders.refundedAmount}), 0)`, n: count() })
      .from(orders)
      .where(
        and(
          inScope(orders.branchId, scope),
          inArray(orders.status, [...SOLD]),
          gte(orders.createdAt, from),
          lt(orders.createdAt, to),
        ),
      );
    // Cancelled after they were accepted (expired unpaid checkouts don't count).
    const [cancelled] = await this.db
      .select({ n: sql<number>`count(distinct ${orders.id})::int` })
      .from(orders)
      .innerJoin(
        orderStatusEvents,
        and(eq(orderStatusEvents.orderId, orders.id), inArray(orderStatusEvents.status, ["paid", "confirmed"])),
      )
      .where(
        and(
          inScope(orders.branchId, scope),
          eq(orders.status, "cancelled"),
          gte(orders.createdAt, from),
          lt(orders.createdAt, to),
        ),
      );
    return { sales: nairaToKobo(sold?.sales ?? "0"), orders: sold?.n ?? 0, cancelled: cancelled?.n ?? 0 };
  }

  async dashboard(staff: StaffContext, query: { range: DashboardRange; branch?: string }): Promise<DashboardDto> {
    const scope = branchScope(staff, query.branch);
    const now = new Date();
    const days = query.range === "7d" ? 7 : query.range === "30d" ? 30 : 1;
    const from = lagosStartOfDay(now, -(days - 1));
    const prevFrom = query.range === "today" ? lagosStartOfDay(now, -7) : lagosStartOfDay(now, -(2 * days - 1));
    const prevTo = query.range === "today" ? new Date(now.getTime() - 7 * 86_400_000) : from;
    const against = query.range === "today" ? `last ${dayName(now)}` : `the ${days} days before`;
    const cur = await this.totals(scope, from, now);
    const prev = await this.totals(scope, prevFrom, prevTo);

    const [waiting] = await this.db
      .select({ n: count() })
      .from(orders)
      .where(
        and(
          inScope(orders.branchId, scope),
          inArray(orders.status, ["paid", "confirmed"]),
          isNull(orders.pickingStartedAt),
        ),
      );
    // Whole naira: "₦19,476", not "₦19,476.38".
    const aov = cur.orders ? Math.round(cur.sales / cur.orders / 100) * 100 : 0;
    const prevAov = prev.orders ? Math.round(prev.sales / prev.orders) : 0;
    const accepted = cur.orders + cur.cancelled;
    const sales = changeNote(cur.sales, prev.sales, against);
    const aovNote = changeNote(aov, prevAov, against);
    const kpis: KpiDto[] = [
      { label: "Sales", value: formatNaira(cur.sales), note: sales.note, noteTone: sales.tone },
      {
        label: "Orders",
        value: String(cur.orders),
        note: `${waiting?.n ?? 0} waiting to be picked`,
        noteTone: "brand",
      },
      { label: "Average order value", value: formatNaira(aov), note: aovNote.note, noteTone: aovNote.tone },
      {
        label: "Cancellation rate",
        value: accepted ? `${((cur.cancelled / accepted) * 100).toFixed(1).replace(/\.0$/, "")}%` : "0%",
        note: `${cur.cancelled} of ${accepted} orders`,
        noteTone: "secondary",
      },
    ];

    // Sales, last 7 days (Mon…Sun ending today).
    const bars: DashboardDto["sales"] = [];
    let week = 0;
    for (let i = 6; i >= 0; i -= 1) {
      const dayFrom = lagosStartOfDay(now, -i);
      const dayTo = lagosStartOfDay(now, -i + 1);
      const t = await this.totals(scope, dayFrom, dayTo);
      week += t.sales;
      bars.push({ label: shortDayName(dayFrom), value: t.sales, valueLabel: millions(t.sales), current: i === 0 });
    }

    // Orders right now.
    const stage = async (where: ReturnType<typeof and>) =>
      (
        await this.db
          .select({ n: count() })
          .from(orders)
          .where(and(inScope(orders.branchId, scope), where))
      )[0]?.n ?? 0;
    const today = lagosStartOfDay(now);
    const ordersNow: DashboardDto["ordersNow"] = [
      {
        label: "New, not yet picked",
        count: await stage(and(inArray(orders.status, ["paid", "confirmed"]), isNull(orders.pickingStartedAt))),
        tone: "neutral",
      },
      {
        label: "Being prepared",
        count: await stage(and(inArray(orders.status, ["paid", "confirmed"]), isNotNull(orders.pickingStartedAt))),
        tone: "action",
      },
      {
        label: "Ready to hand over",
        count: await stage(inArray(orders.status, ["packed", "ready_for_pickup"])),
        tone: "brand",
      },
      { label: "Out for delivery", count: await stage(eq(orders.status, "dispatched")), tone: "warning" },
      {
        label: "Completed today",
        count: await stage(and(eq(orders.status, "delivered"), gte(orders.updatedAt, today))),
        tone: "success",
      },
    ];

    // Branches today.
    const branchRows = await this.db
      .select()
      .from(branches)
      .where(and(eq(branches.isActive, true), inScope(branches.id, scope)))
      .orderBy(asc(branches.sortOrder), asc(branches.name));
    const branchStats: DashboardDto["branches"] = [];
    for (const branch of branchRows) {
      const t = await this.totals([branch.id], today, now);
      const [fulfil] = await this.db
        .select({
          minutes: sql<
            number | null
          >`avg(extract(epoch from (${orderStatusEvents.createdAt} - ${orders.createdAt})) / 60)`,
        })
        .from(orders)
        .innerJoin(
          orderStatusEvents,
          and(eq(orderStatusEvents.orderId, orders.id), eq(orderStatusEvents.status, "delivered")),
        )
        .where(and(eq(orders.branchId, branch.id), gte(orders.createdAt, today), eq(orders.placedAfterHours, false)));
      const minutes =
        fulfil?.minutes === null || fulfil?.minutes === undefined ? null : Math.round(Number(fulfil.minutes));
      branchStats.push({
        name: branch.name,
        orders: t.orders,
        sales: t.sales,
        avgFulfilmentMinutes: minutes,
        slow: minutes !== null && minutes > 50,
      });
    }

    // Top sellers today.
    const sellers = await this.db
      .select({
        name: products.name,
        soldByWeight: products.soldByWeight,
        units: sql<number>`sum(${orderItems.quantity})::int`,
        kg: sql<string | null>`sum(${orderItems.actualWeightKg})`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(productVariants, eq(productVariants.id, orderItems.productVariantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(
        and(
          inScope(orders.branchId, scope),
          inArray(orders.status, [...SOLD]),
          gte(orders.createdAt, today),
          eq(orderItems.unavailable, false),
        ),
      )
      .groupBy(products.id, products.name, products.soldByWeight)
      .orderBy(sql`sum(${orderItems.quantity}) desc`)
      .limit(5);

    // Needs attention.
    const attention: DashboardDto["attention"] = [];
    const out = await this.db
      .select({ variantId: inventory.productVariantId, branchId: inventory.branchId, branch: branches.name })
      .from(inventory)
      .innerJoin(branches, eq(branches.id, inventory.branchId))
      .innerJoin(productVariants, eq(productVariants.id, inventory.productVariantId))
      .where(
        and(
          lte(inventory.quantityAvailable, 0),
          eq(productVariants.isActive, true),
          inScope(inventory.branchId, scope),
        ),
      );
    const outProducts = new Set(out.map((row) => row.variantId));
    if (outProducts.size) {
      const perBranch = new Map<string, number>();
      const branchesPerVariant = new Map<string, Set<string>>();
      for (const row of out) {
        if (!branchesPerVariant.has(row.variantId)) branchesPerVariant.set(row.variantId, new Set());
        branchesPerVariant.get(row.variantId)!.add(row.branch);
      }
      for (const set of branchesPerVariant.values())
        if (set.size === 1) {
          const name = [...set][0]!;
          perBranch.set(name, (perBranch.get(name) ?? 0) + 1);
        }
      const top = [...perBranch.entries()].sort((a, b) => b[1] - a[1])[0];
      attention.push({
        kind: "stock",
        title: `${outProducts.size} ${outProducts.size === 1 ? "product" : "products"} out of stock`,
        detail: top ? `${top[1]} at ${top[0]} only` : "Across branches",
        href: "/inventory?tab=out",
      });
    }
    const thirty = new Date(now.getTime() - 30 * 60_000);
    const slow = await this.db
      .select({ number: orders.orderNumber, branch: branches.name })
      .from(orders)
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .where(
        and(
          inScope(orders.branchId, scope),
          inArray(orders.status, ["paid", "confirmed"]),
          isNull(orders.pickingStartedAt),
          lt(orders.createdAt, thirty),
          eq(orders.placedAfterHours, false),
        ),
      )
      .orderBy(asc(orders.createdAt));
    if (slow.length) {
      attention.push({
        kind: "waiting",
        title: `${slow.length} ${slow.length === 1 ? "order" : "orders"} waiting over 30 min`,
        detail: `Oldest: ${slow[0]!.number}, ${slow[0]!.branch}`,
        href: "/orders?tab=new",
      });
    }
    // Packed delivery orders still waiting for a dispatch rider to be booked.
    const needRider = await this.db
      .select({ branchId: orders.branchId, number: orders.orderNumber, id: orders.id })
      .from(orders)
      .leftJoin(deliveries, eq(deliveries.orderId, orders.id))
      .where(
        and(
          eq(orders.fulfillmentType, "delivery"),
          eq(orders.status, "packed"),
          isNull(deliveries.riderId),
          inScope(orders.branchId, scope),
        ),
      );
    for (const branch of branchRows.filter((b) => b.offersDelivery)) {
      const mine = needRider.filter((w) => w.branchId === branch.id);
      if (!mine.length) continue;
      attention.push({
        kind: "rider",
        title:
          mine.length === 1
            ? `${mine[0]!.number} is packed and needs a rider`
            : `${mine.length} packed orders at ${branch.name} need a rider`,
        detail: "Book a dispatch rider, then assign them on the order",
        href: mine.length === 1 ? `/orders/${mine[0]!.id}` : "/orders",
      });
    }

    const scopeLabel =
      scope === null
        ? "across all branches"
        : scope.length === 1
          ? `at ${branchRows[0]?.name ?? "your branch"}`
          : "across your branches";
    const period =
      query.range === "today" ? "today" : query.range === "7d" ? "over the last 7 days" : "over the last 30 days";
    return {
      greeting: `${greeting(now)}, ${staff.user.fullName.split(" ")[0]}`,
      subtitle: `Here is how Sidi & Sons is doing ${period} ${scopeLabel}.`,
      kpis,
      sales: bars,
      salesTotalLabel: `${millions(week, 1)} total`,
      salesTitle: "Sales, last 7 days",
      ordersNow,
      branches: branchStats,
      topSellers: sellers.map((row) => ({
        name: row.name,
        soldLabel: row.soldByWeight && row.kg ? `${Math.round(Number(row.kg))}kg sold` : `${row.units} sold`,
      })),
      attention,
    };
  }

  /** For tests and the reports page: accepted orders in a window. */
  acceptedOrders(scope: string[] | null, from: Date, to: Date) {
    return this.db
      .select()
      .from(orders)
      .where(
        and(
          inScope(orders.branchId, scope),
          ne(orders.status, "pending_payment"),
          gte(orders.createdAt, from),
          lt(orders.createdAt, to),
        ),
      );
  }
}
