import { Controller, Get, Param, Query, Res, UseGuards, BadRequestException } from "@nestjs/common";
import type { Response } from "express";
import { and, asc, desc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { formatNaira, nairaToKobo, type KpiDto, type ReportsDto } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import {
  branches,
  categories,
  deliveries,
  orderItems,
  orders,
  payments,
  productVariants,
  products,
  promotions,
  riders,
  users,
} from "../db/schema";
import { ZodPipe } from "../common/validation";
import { clock, lagosParts } from "../common/time";
import { AdminDashboardService, SOLD, changeNote, millions } from "./admin-dashboard.service";
import { Staff, StaffGuard, branchScope, inScope, type StaffContext } from "./staff";
import { csv } from "./csv";

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const reportQuery = z.object({
  from: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  to: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  branch: z.string().optional(),
});

/** A Lagos calendar day "2026-09-01" → its midnight as a UTC Date. */
function lagosDay(value: string, addDays = 0): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + addDays) - 60 * 60_000);
}

/** Default period: last month ("1 Sep to 30 Sep 2026"). */
export function reportWindow(query: { from?: string; to?: string }, now = new Date()) {
  let from: Date;
  let to: Date;
  if (query.from && query.to) {
    from = lagosDay(query.from);
    to = lagosDay(query.to, 1);
  } else {
    const p = lagosParts(now);
    from = new Date(Date.UTC(p.year, p.month - 1, 1) - 60 * 60_000);
    to = new Date(Date.UTC(p.year, p.month, 1) - 60 * 60_000);
  }
  if (to <= from) throw new BadRequestException("The end date must be after the start.");
  const length = to.getTime() - from.getTime();
  const prevFrom = new Date(from.getTime() - length);
  const a = lagosParts(from);
  const b = lagosParts(new Date(to.getTime() - 1));
  const label = `${a.day} ${SHORT[a.month]} to ${b.day} ${SHORT[b.month]} ${b.year}`;
  const wholeMonth = a.day === 1 && lagosParts(to).day === 1 && lagosParts(to).month === (a.month + 1) % 12;
  const prevLabel = wholeMonth ? MONTHS[(a.month + 11) % 12]! : "the period before";
  return { from, to, prevFrom, label, prevLabel };
}

@Controller("admin/reports")
@UseGuards(StaffGuard)
export class AdminReportsController {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly dashboard: AdminDashboardService,
  ) {}

  @Get()
  async reports(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(reportQuery)) query: z.infer<typeof reportQuery>,
  ): Promise<ReportsDto> {
    const scope = branchScope(staff, query.branch);
    const w = reportWindow(query);
    const cur = await this.dashboard.totals(scope, w.from, w.to);
    const prev = await this.dashboard.totals(scope, w.prevFrom, w.from);
    // Whole naira: "₦19,476", not "₦19,476.38".
    const aov = cur.orders ? Math.round(cur.sales / cur.orders / 100) * 100 : 0;
    const prevAov = prev.orders ? Math.round(prev.sales / prev.orders) : 0;
    // Repeat customers: ordered again within 30 days of an order in the period.
    const buyers = await this.db
      .select({ userId: orders.userId, at: orders.createdAt })
      .from(orders)
      .where(
        and(
          inScope(orders.branchId, scope),
          inArray(orders.status, [...SOLD]),
          gte(orders.createdAt, w.from),
          lt(orders.createdAt, new Date(w.to.getTime() + 30 * 86_400_000)),
        ),
      )
      .orderBy(asc(orders.createdAt));
    const inPeriod = new Set(buyers.filter((b) => b.at < w.to).map((b) => b.userId));
    let again = 0;
    for (const user of inPeriod) {
      const times = buyers.filter((b) => b.userId === user).map((b) => b.at.getTime());
      if (times.some((t, i) => i > 0 && t - times[i - 1]! <= 30 * 86_400_000)) again += 1;
    }
    const accepted = cur.orders + cur.cancelled;
    const sales = changeNote(cur.sales, prev.sales, w.prevLabel);
    const count = changeNote(cur.orders, prev.orders, w.prevLabel);
    const avg = changeNote(aov, prevAov, w.prevLabel);
    const kpis: KpiDto[] = [
      { label: "Sales", value: millions(cur.sales, 1), note: sales.note, noteTone: sales.tone },
      { label: "Orders", value: cur.orders.toLocaleString("en-NG"), note: count.note, noteTone: count.tone },
      { label: "Average order value", value: formatNaira(aov), note: avg.note, noteTone: avg.tone },
      {
        label: "Repeat customers",
        value: inPeriod.size ? `${Math.round((again / inPeriod.size) * 100)}%` : "0%",
        note: "Ordered again within 30 days",
        noteTone: "secondary",
      },
      {
        label: "Cancellations",
        value: accepted ? `${((cur.cancelled / accepted) * 100).toFixed(1)}%` : "0%",
        note: `${cur.cancelled} orders`,
        noteTone: "secondary",
      },
    ];
    // Sales by top-level category, top 7 then "Other categories".
    const cats = await this.db.select().from(categories);
    const topOf = (id: string): string => {
      let c = cats.find((x) => x.id === id);
      while (c?.parentId) c = cats.find((x) => x.id === c!.parentId);
      return c?.name ?? "Other";
    };
    const lines = await this.db
      .select({
        categoryId: products.categoryId,
        total: sql<string>`sum(coalesce(${orderItems.finalLineTotal}, ${orderItems.lineTotal}))`,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(productVariants, eq(productVariants.id, orderItems.productVariantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(
        and(
          inScope(orders.branchId, scope),
          inArray(orders.status, [...SOLD]),
          gte(orders.createdAt, w.from),
          lt(orders.createdAt, w.to),
        ),
      )
      .groupBy(products.categoryId);
    const byTop = new Map<string, number>();
    for (const line of lines)
      byTop.set(topOf(line.categoryId), (byTop.get(topOf(line.categoryId)) ?? 0) + nairaToKobo(line.total));
    const sorted = [...byTop.entries()].sort((a, b) => b[1] - a[1]);
    const byCategory = sorted.slice(0, 7).map(([name, sales]) => ({ name, sales }));
    const rest = sorted.slice(7).reduce((sum, [, v]) => sum + v, 0);
    if (rest) byCategory.push({ name: "Other categories", sales: rest });
    return { rangeLabel: w.label, kpis, byCategory };
  }

  /** "Download a report": CSV files for the selected period and branches. */
  @Get("download/:kind")
  async download(
    @Staff() staff: StaffContext,
    @Param("kind") kind: string,
    @Query(new ZodPipe(reportQuery)) query: z.infer<typeof reportQuery>,
    @Res() response: Response,
  ) {
    const scope = branchScope(staff, query.branch);
    const w = reportWindow(query);
    const inWindow = and(inScope(orders.branchId, scope), gte(orders.createdAt, w.from), lt(orders.createdAt, w.to));
    const day = (d: Date) => {
      const p = lagosParts(d);
      return `${p.year}-${String(p.month + 1).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
    };
    const money = (kobo: number) => (kobo / 100).toFixed(2);
    switch (kind) {
      case "sales-summary": {
        const rows = await this.db
          .select()
          .from(orders)
          .where(and(inWindow, inArray(orders.status, [...SOLD])));
        const days = new Map<string, { n: number; sales: number }>();
        for (const o of rows) {
          const key = day(o.createdAt);
          const d = days.get(key) ?? { n: 0, sales: 0 };
          d.n += 1;
          d.sales += nairaToKobo(o.totalAmount) - nairaToKobo(o.refundedAmount);
          days.set(key, d);
        }
        const out = [["Date", "Orders", "Sales", "Average order value"]];
        for (const [key, d] of [...days.entries()].sort())
          out.push([key, String(d.n), money(d.sales), money(Math.round(d.sales / d.n))]);
        return csv(response, "sales-summary.csv", out);
      }
      case "orders": {
        const rows = await this.db
          .select({ o: orders, name: users.fullName, phone: users.phone, branch: branches.name })
          .from(orders)
          .innerJoin(users, eq(users.id, orders.userId))
          .innerJoin(branches, eq(branches.id, orders.branchId))
          .where(and(inWindow, sql`${orders.status} <> 'pending_payment'`))
          .orderBy(asc(orders.createdAt));
        const items = rows.length
          ? await this.db
              .select()
              .from(orderItems)
              .where(
                inArray(
                  orderItems.orderId,
                  rows.map((r) => r.o.id),
                ),
              )
          : [];
        const out = [
          [
            "Order",
            "Date",
            "Time",
            "Customer",
            "Phone",
            "Branch",
            "Type",
            "Items",
            "Subtotal",
            "Discount",
            "Delivery",
            "Total",
            "Refunded",
            "Payment",
            "Status",
          ],
        ];
        for (const r of rows) {
          const list = items
            .filter((i) => i.orderId === r.o.id)
            .map((i) => `${i.quantity} x ${i.productNameSnapshot}`)
            .join("; ");
          out.push([
            r.o.orderNumber,
            day(r.o.createdAt),
            clock(r.o.createdAt),
            r.name,
            r.phone ?? "",
            r.branch,
            r.o.fulfillmentType,
            list,
            money(nairaToKobo(r.o.subtotal)),
            money(nairaToKobo(r.o.discountAmount)),
            money(nairaToKobo(r.o.deliveryFee)),
            money(nairaToKobo(r.o.totalAmount)),
            money(nairaToKobo(r.o.refundedAmount)),
            r.o.paymentMethod,
            r.o.status,
          ]);
        }
        return csv(response, "orders.csv", out);
      }
      case "product-performance": {
        const rows = await this.db
          .select({
            name: products.name,
            sku: productVariants.sku,
            units: sql<number>`sum(${orderItems.quantity})::int`,
            sales: sql<string>`sum(coalesce(${orderItems.finalLineTotal}, ${orderItems.lineTotal}))`,
          })
          .from(orderItems)
          .innerJoin(orders, eq(orders.id, orderItems.orderId))
          .innerJoin(productVariants, eq(productVariants.id, orderItems.productVariantId))
          .innerJoin(products, eq(products.id, productVariants.productId))
          .where(and(inWindow, inArray(orders.status, [...SOLD]), eq(orderItems.unavailable, false)))
          .groupBy(products.name, productVariants.sku)
          .orderBy(desc(sql`sum(coalesce(${orderItems.finalLineTotal}, ${orderItems.lineTotal}))`));
        return csv(response, "product-performance.csv", [
          ["Product", "SKU", "Units sold", "Sales"],
          ...rows.map((r) => [r.name, r.sku, String(r.units), money(nairaToKobo(r.sales))]),
        ]);
      }
      case "promotions": {
        const rows = await this.db
          .select({
            code: promotions.code,
            uses: sql<number>`count(*)::int`,
            discount: sql<string>`sum(${orders.discountAmount})`,
          })
          .from(orders)
          .innerJoin(promotions, eq(promotions.id, orders.promotionId))
          .where(and(inWindow, inArray(orders.status, [...SOLD])))
          .groupBy(promotions.code);
        return csv(response, "promotions.csv", [
          ["Code", "Uses", "Discount given"],
          ...rows.map((r) => [r.code, String(r.uses), money(nairaToKobo(r.discount))]),
        ]);
      }
      case "refunds": {
        const rows = await this.db
          .select({ o: orders })
          .from(orders)
          .where(and(inWindow, sql`(${orders.refundedAmount} > 0 or ${orders.status} = 'cancelled')`));
        const paid = rows.length
          ? await this.db
              .select()
              .from(payments)
              .where(
                and(
                  inArray(
                    payments.orderId,
                    rows.map((r) => r.o.id),
                  ),
                  eq(payments.status, "refunded"),
                ),
              )
          : [];
        const out = [["Order", "Date", "Reason", "Amount"]];
        for (const r of rows) {
          if (nairaToKobo(r.o.refundedAmount) > 0)
            out.push([
              r.o.orderNumber,
              day(r.o.createdAt),
              "Weight differences and unavailable items",
              money(nairaToKobo(r.o.refundedAmount)),
            ]);
          const full = paid.find((p) => p.orderId === r.o.id);
          if (full)
            out.push([
              r.o.orderNumber,
              day(r.o.createdAt),
              `Cancelled${r.o.cancelReason ? `: ${r.o.cancelReason.replace(/_/g, " ")}` : ""}`,
              money(nairaToKobo(full.amount) - nairaToKobo(r.o.refundedAmount)),
            ]);
        }
        return csv(response, "refunds.csv", out);
      }
      case "rider-deliveries": {
        const rows = await this.db
          .select({ d: deliveries, rider: riders.fullName, provider: riders.provider, number: orders.orderNumber })
          .from(deliveries)
          .innerJoin(riders, eq(riders.id, deliveries.riderId))
          .innerJoin(orders, eq(orders.id, deliveries.orderId))
          .where(and(inWindow, isNotNull(deliveries.deliveredAt)))
          .orderBy(asc(deliveries.deliveredAt));
        const out = [
          ["Rider", "Dispatch company", "Order", "Delivered", "Minutes", "Rider fee", "Collected", "Method"],
        ];
        for (const r of rows) {
          const minutes =
            r.d.pickedUpAt && r.d.deliveredAt
              ? Math.round((r.d.deliveredAt.getTime() - r.d.pickedUpAt.getTime()) / 60_000)
              : "";
          out.push([
            r.rider,
            r.provider ?? "",
            r.number,
            `${day(r.d.deliveredAt!)} ${clock(r.d.deliveredAt!)}`,
            String(minutes),
            r.d.thirdPartyFee ? money(nairaToKobo(r.d.thirdPartyFee)) : "",
            r.d.collectedAmount ? money(nairaToKobo(r.d.collectedAmount)) : "",
            r.d.collectedMethod ?? "",
          ]);
        }
        return csv(response, "rider-deliveries.csv", out);
      }
      default:
        throw new BadRequestException("Unknown report");
    }
  }
}
