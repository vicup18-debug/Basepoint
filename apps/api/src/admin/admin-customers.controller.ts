import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, notInArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { nairaToKobo, type CustomerDetailDto, type CustomerRow, type CustomersDto } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { addresses, branches, orderItems, orders, productVariants, products, users } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { dayLabel, lagosParts, lagosStartOfDay, monthYear, shortDate } from "../common/time";
import { kmFrom } from "../checkout/branches";
import { areaCentre } from "../checkout/areas";
import { adminStatus } from "./admin-orders.service";
import { initials } from "./admin-auth.controller";
import { Staff, StaffGuard, branchScope, type StaffContext } from "./staff";
import { SOLD } from "./admin-dashboard.service";
import { csv } from "./csv";

const PAGE_SIZE = 20;
const listQuery = z.object({
  tab: z.enum(["all", "new", "repeat", "lapsed"]).default("all"),
  branch: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

interface Summary {
  user: typeof users.$inferSelect;
  orders: number;
  spent: number;
  last: { at: Date; number: string; status: string } | null;
  first: Date | null;
  nearest: string | null;
  nearestId: string | null;
}

@Controller("admin/customers")
@UseGuards(StaffGuard)
export class AdminCustomersController {
  constructor(@InjectDb() private readonly db: Database) {}

  /** Every shopper with their order totals and nearest branch (from their default address). */
  private async summaries(q?: string): Promise<Summary[]> {
    const people = await this.db
      .select()
      .from(users)
      .where(
        and(
          eq(users.role, "customer"),
          q
            ? or(ilike(users.fullName, `%${q}%`), ilike(users.phone, `%${q}%`), ilike(users.email, `%${q}%`))
            : undefined,
        ),
      )
      .orderBy(desc(users.createdAt));
    if (!people.length) return [];
    const ids = people.map((p) => p.id);
    const totals = await this.db
      .select({
        userId: orders.userId,
        n: sql<number>`count(*)::int`,
        spent: sql<string>`coalesce(sum(${orders.totalAmount} - ${orders.refundedAmount}), 0)`,
        first: sql<Date>`min(${orders.createdAt})`,
      })
      .from(orders)
      .where(and(inArray(orders.userId, ids), inArray(orders.status, [...SOLD])))
      .groupBy(orders.userId);
    const lasts = await this.db
      .selectDistinctOn([orders.userId], {
        userId: orders.userId,
        at: orders.createdAt,
        number: orders.orderNumber,
        status: orders.status,
      })
      .from(orders)
      .where(and(inArray(orders.userId, ids), notInArray(orders.status, ["pending_payment"])))
      .orderBy(orders.userId, desc(orders.createdAt));
    const defaults = await this.db
      .select()
      .from(addresses)
      .where(and(inArray(addresses.userId, ids), isNull(addresses.archivedAt)))
      .orderBy(desc(addresses.isDefault));
    const branchRows = await this.db
      .select()
      .from(branches)
      .where(and(eq(branches.isActive, true), eq(branches.offersDelivery, true)));
    return people.map((user) => {
      const t = totals.find((row) => row.userId === user.id);
      const l = lasts.find((row) => row.userId === user.id);
      const address = defaults.find((row) => row.userId === user.id);
      let nearest: { name: string; id: string } | null = null;
      if (address) {
        const point =
          address.latitude && address.longitude
            ? { latitude: Number(address.latitude), longitude: Number(address.longitude) }
            : areaCentre(address.city, address.area ?? undefined);
        const ranked = branchRows
          .map((b) => ({ b, km: kmFrom(b, point) }))
          .filter((row) => row.km !== null && row.km < 40)
          .sort((a, b) => a.km! - b.km!);
        if (ranked[0]) nearest = { name: ranked[0].b.name, id: ranked[0].b.id };
      }
      return {
        user,
        orders: t?.n ?? 0,
        spent: nairaToKobo(t?.spent ?? "0"),
        last: l ? { at: l.at, number: l.number, status: l.status } : null,
        first: t?.first ? new Date(t.first) : null,
        nearest: nearest?.name ?? null,
        nearestId: nearest?.id ?? null,
      };
    });
  }

  @Get()
  async list(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>,
  ): Promise<CustomersDto> {
    const scope = branchScope(staff, query.branch);
    const now = new Date();
    const monthStart = (() => {
      const p = lagosParts(now);
      return new Date(Date.UTC(p.year, p.month, 1) - 60 * 60_000);
    })();
    const sixty = lagosStartOfDay(now, -60);
    let all = await this.summaries(query.q);
    if (scope) all = all.filter((s) => s.nearestId && scope.includes(s.nearestId));
    const buyers = all.filter((s) => s.orders > 0);
    const repeat = buyers.filter((s) => s.orders > 1);
    // "Ordered again within 30 days": buyers whose second order came within 30 days of their first.
    const again = repeat.length
      ? await this.db
          .select({ userId: orders.userId, at: orders.createdAt })
          .from(orders)
          .where(
            and(
              inArray(
                orders.userId,
                repeat.map((s) => s.user.id),
              ),
              inArray(orders.status, [...SOLD]),
            ),
          )
          .orderBy(asc(orders.createdAt))
      : [];
    const quick = repeat.filter((s) => {
      const times = again.filter((row) => row.userId === s.user.id).map((row) => row.at.getTime());
      return times.length > 1 && times[1]! - times[0]! <= 30 * 86_400_000;
    }).length;
    const spent = buyers.reduce((sum, s) => sum + s.spent, 0);
    const orderCount = buyers.reduce((sum, s) => sum + s.orders, 0);
    const filtered = all.filter((s) =>
      query.tab === "new"
        ? s.user.createdAt >= monthStart
        : query.tab === "repeat"
          ? s.orders > 1
          : query.tab === "lapsed"
            ? s.orders > 0 && (s.last?.at ?? new Date(0)) < sixty
            : true,
    );
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    return {
      stats: {
        customers: all.length,
        newThisMonth: all.filter((s) => s.user.createdAt >= monthStart).length,
        repeatRate: buyers.length ? `${Math.round((quick / buyers.length) * 100)}%` : "0%",
        averageOrder: orderCount ? Math.round(spent / orderCount / 100) * 100 : 0,
      },
      rows: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(
        (s): CustomerRow => ({
          id: s.user.id,
          name: s.user.fullName,
          initials: initials(s.user.fullName),
          since: `Customer since ${monthYear(s.first && s.first < s.user.createdAt ? s.first : s.user.createdAt, true)}`,
          phone: s.user.phone ? s.user.phone.replace(/^\+234(\d{3})(\d{3})(\d{4})$/, "0$1 $2 $3") : null,
          email: s.user.email,
          orders: s.orders,
          totalSpent: s.spent,
          lastOrder: s.last
            ? {
                label: `${dayLabel(s.last.at, now)}${s.last.status === "cancelled" ? ", cancelled" : ""}`,
                orderNumber: s.last.number,
              }
            : null,
          nearestBranch: s.nearest,
        }),
      ),
      page,
      pageCount,
    };
  }

  @Get("export")
  async export(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>,
    @Res() response: Response,
  ) {
    const rows = [
      ["Name", "Phone", "Email", "Orders", "Total spent", "Last order", "Nearest branch", "Customer since"],
    ];
    for (let page = 1; ; page += 1) {
      const result = await this.list(staff, { ...query, page });
      for (const r of result.rows) {
        rows.push([
          r.name,
          r.phone ?? "",
          r.email ?? "",
          String(r.orders),
          (r.totalSpent / 100).toFixed(2),
          r.lastOrder?.orderNumber ?? "",
          r.nearestBranch ?? "",
          r.since.replace("Customer since ", ""),
        ]);
      }
      if (page >= result.pageCount) break;
    }
    csv(response, "customers.csv", rows);
  }

  @Get(":id")
  async detail(@Param("id", ParseUUIDPipe) id: string): Promise<CustomerDetailDto> {
    const [summary] = (await this.summaries()).filter((s) => s.user.id === id);
    if (!summary) throw new NotFoundException("Customer not found");
    const user = summary.user;
    const now = new Date();
    const history = await this.db.query.orders.findMany({
      where: and(eq(orders.userId, id), notInArray(orders.status, ["pending_payment"])),
      orderBy: desc(orders.createdAt),
      limit: 20,
      with: { items: { columns: { quantity: true } } },
    });
    const often = await this.db
      .select({ name: products.name, n: sql<number>`count(distinct ${orders.id})::int` })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .innerJoin(productVariants, eq(productVariants.id, orderItems.productVariantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(orders.userId, id), inArray(orders.status, [...SOLD])))
      .groupBy(products.id, products.name)
      .orderBy(sql`count(distinct ${orders.id}) desc`, asc(products.name))
      .limit(3);
    const places = await this.db
      .select()
      .from(addresses)
      .where(and(eq(addresses.userId, id), isNull(addresses.archivedAt)))
      .orderBy(desc(addresses.isDefault), asc(addresses.createdAt));
    const channels = [user.notifySms ? "SMS" : null, user.notifyWhatsapp ? "WhatsApp" : null].filter(Boolean);
    return {
      id: user.id,
      name: user.fullName,
      initials: initials(user.fullName),
      phone: user.phone ? user.phone.replace(/^\+234(\d{3})(\d{3})(\d{4})$/, "0$1 $2 $3") : null,
      email: user.email,
      since: `Customer since ${monthYear(summary.first && summary.first < user.createdAt ? summary.first : user.createdAt)}`,
      stats: {
        orders: summary.orders,
        totalSpent: summary.spent,
        averageOrder: summary.orders ? Math.round(summary.spent / summary.orders / 100) * 100 : 0,
        nearestBranch: summary.nearest,
      },
      orders: history.map((o) => {
        const badge = adminStatus(o);
        return {
          id: o.id,
          orderNumber: o.orderNumber,
          when: `${dayLabel(o.createdAt, now) === "Today" ? `Today, ${o.createdAt.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Africa/Lagos" }).replace(/\s/g, "").toLowerCase()}` : shortDate(o.createdAt, now)}`,
          items: o.items.reduce((n, i) => n + i.quantity, 0),
          statusLabel: badge.label === "New" ? "Being prepared" : badge.label,
          statusTone: badge.tone,
          total: nairaToKobo(o.totalAmount),
        };
      }),
      addresses: places.map((a) => ({
        label: `${a.label === "Other" ? (a.name ?? "Other") : (a.label ?? a.name ?? "Address")}${a.isDefault ? " (default)" : ""}`,
        line: [a.line1, a.area, a.city].filter(Boolean).join(", "),
      })),
      buysMostOften: often.map((row) => ({ name: row.name, times: row.n })),
      contact: {
        orderUpdates: channels.length ? channels.join(" and ") : "Off",
        receipts: user.notifyEmail && user.email ? "Email" : "Off",
        deals: user.marketingOptIn ? "SMS and WhatsApp" : "Not subscribed",
      },
    };
  }

  static readonly gte = gte;
}
