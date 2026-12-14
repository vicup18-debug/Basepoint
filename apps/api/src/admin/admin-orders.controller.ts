import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, UseGuards } from "@nestjs/common";
import type { Response } from "express";
import { and, asc, desc, eq, gt, ilike, inArray, isNull, ne, or } from "drizzle-orm";
import { z } from "zod";
import {
  formatNaira,
  nairaToKobo,
  type AdminOrderDetailDto,
  type AdminSearchDto,
  type StaffAlertDto,
  type StaffAlertListDto,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { orderItems, orders, products, productVariants, staffAlerts, users, branches } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { ago, clock } from "../common/time";
import { FulfilmentService, CANCEL_REASONS, type Actor } from "../orders/fulfilment.service";
import { AdminOrdersService } from "./admin-orders.service";
import { Staff, StaffGuard, inScope, type StaffContext } from "./staff";
import { csv } from "./csv";

const listQuery = z.object({
  tab: z.enum(["all", "new", "preparing", "ready", "out", "completed", "cancelled"]).default("all"),
  branch: z.string().uuid().or(z.literal("all")).optional(),
  type: z.enum(["delivery", "pickup"]).optional(),
  range: z.enum(["today", "7d", "30d", "all"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  q: z.string().trim().max(100).optional(),
});
const pickBody = z.object({ picked: z.boolean() });
const weighBody = z.object({ kg: z.number().positive().max(999) });
const unavailableBody = z.object({ unavailable: z.boolean() });
const assignBody = z.object({ riderId: z.string().uuid(), fee: z.number().int().positive().nullable().optional() });
const cancelBody = z.object({
  reason: z.enum(Object.keys(CANCEL_REASONS) as [string, ...string[]]),
  note: z.string().trim().max(255).optional().nullable(),
});
const collectedBody = z.object({ method: z.enum(["transfer", "card", "cash"]).optional() });
// Pay on delivery: transfer or POS only (dispatch riders don't take cash). Cash is fine at a pickup counter.
const deliveredBody = z.object({
  method: z.enum(["transfer", "card"]).optional(),
  handedTo: z.enum(["customer", "someone_else"]).optional(),
});
const packedBody = z.object({ bags: z.number().int().min(1).max(50).optional() });
const alertQuery = z.object({ kind: z.enum(["all", "order", "stock", "rider"]).default("all") });

export function actorOf(staff: StaffContext): Actor {
  return { id: staff.user.id, name: staff.user.fullName, branchIds: staff.branchIds, isMain: staff.isMain };
}

@Controller("admin")
@UseGuards(StaffGuard)
export class AdminOrdersController {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly orders: AdminOrdersService,
    private readonly fulfilment: FulfilmentService,
  ) {}

  @Get("orders")
  list(@Staff() staff: StaffContext, @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>) {
    return this.orders.list(staff, query);
  }

  /** "Export": every order on the current tab and filters, as CSV. */
  @Get("orders/export")
  async export(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>,
    @Res() response: Response,
  ) {
    const rows: string[][] = [
      ["Order", "Customer", "Phone", "Branch", "Items", "Total", "Payment", "Type", "Status", "Placed"],
    ];
    for (let page = 1; ; page += 1) {
      const result = await this.orders.list(staff, { ...query, page });
      for (const row of result.rows) {
        rows.push([
          row.orderNumber,
          row.customerName,
          row.customerPhone ?? "",
          row.branchName,
          String(row.itemCount),
          (row.total / 100).toFixed(2),
          `${row.paymentLabel} (${row.paymentState})`,
          row.fulfillmentType,
          row.statusLabel,
          row.placedAt,
        ]);
      }
      if (page >= result.pageCount) break;
    }
    csv(response, "orders.csv", rows);
  }

  @Get("orders/:id")
  detail(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string): Promise<AdminOrderDetailDto> {
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/start-picking")
  @HttpCode(200)
  async startPicking(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.fulfilment.startPicking(actorOf(staff), id);
    await this.openAlerts(staff, id);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/items/:itemId/pick")
  @HttpCode(200)
  async pick(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body(new ZodPipe(pickBody)) body: z.infer<typeof pickBody>,
  ) {
    await this.fulfilment.pick(actorOf(staff), id, itemId, body.picked);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/items/:itemId/weigh")
  @HttpCode(200)
  async weigh(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body(new ZodPipe(weighBody)) body: z.infer<typeof weighBody>,
  ) {
    await this.fulfilment.weigh(actorOf(staff), id, itemId, body.kg);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/items/:itemId/unavailable")
  @HttpCode(200)
  async unavailable(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("itemId", ParseUUIDPipe) itemId: string,
    @Body(new ZodPipe(unavailableBody)) body: z.infer<typeof unavailableBody>,
  ) {
    await this.fulfilment.unavailable(actorOf(staff), id, itemId, body.unavailable);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/packed")
  @HttpCode(200)
  async packed(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(packedBody)) body: z.infer<typeof packedBody>,
  ) {
    await this.fulfilment.markPacked(actorOf(staff), id, body);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/ready-for-pickup")
  @HttpCode(200)
  async ready(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.fulfilment.readyForPickup(actorOf(staff), id);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/collected")
  @HttpCode(200)
  async collected(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(collectedBody)) body: z.infer<typeof collectedBody>,
  ) {
    await this.fulfilment.collected(actorOf(staff), id, body.method);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/assign-rider")
  @HttpCode(200)
  async assign(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(assignBody)) body: z.infer<typeof assignBody>,
  ) {
    await this.fulfilment.assignRider(actorOf(staff), id, body);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/handed-to-rider")
  @HttpCode(200)
  async handed(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.fulfilment.handedToRider(actorOf(staff), id);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/on-the-way")
  @HttpCode(200)
  async onTheWay(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.fulfilment.onTheWay(actorOf(staff), id);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/delivered")
  @HttpCode(200)
  async delivered(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(deliveredBody)) body: z.infer<typeof deliveredBody>,
  ) {
    const [order] = await this.db.select({ method: orders.paymentMethod }).from(orders).where(eq(orders.id, id));
    await this.fulfilment.delivered(
      actorOf(staff),
      id,
      order?.method === "pay_on_delivery" || body.method
        ? { method: body.method ?? "transfer", handedTo: body.handedTo ?? "customer" }
        : undefined,
    );
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/approve-refund")
  @HttpCode(200)
  async approveRefund(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.fulfilment.approveRefund(actorOf(staff), id);
    return this.orders.detail(staff, id);
  }

  @Post("orders/:id/cancel")
  @HttpCode(200)
  async cancel(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(cancelBody)) body: z.infer<typeof cancelBody>,
  ) {
    await this.fulfilment.cancel(actorOf(staff), id, body);
    return this.orders.detail(staff, id);
  }

  @Get("cancel-reasons")
  reasons() {
    return Object.entries(CANCEL_REASONS).map(([value, label]) => ({ value, label }));
  }

  // ---------- Bell and "New order" pop-up ----------

  @Get("alerts")
  async alerts(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(alertQuery)) query: z.infer<typeof alertQuery>,
  ): Promise<StaffAlertListDto> {
    const scope = staff.branchIds;
    const visible = scope === null ? undefined : or(isNull(staffAlerts.branchId), inScope(staffAlerts.branchId, scope));
    const rows = await this.db
      .select()
      .from(staffAlerts)
      .where(and(visible, query.kind === "all" ? undefined : eq(staffAlerts.kind, query.kind)))
      .orderBy(desc(staffAlerts.createdAt))
      .limit(30);
    const readAt = staff.user.notificationsReadAt ?? new Date(0);
    const unread = await this.db
      .select({ kind: staffAlerts.kind })
      .from(staffAlerts)
      .where(and(visible, gt(staffAlerts.createdAt, readAt)));
    const now = new Date();
    const toDto = (row: typeof staffAlerts.$inferSelect): StaffAlertDto => ({
      id: row.id,
      kind: row.kind as StaffAlertDto["kind"],
      type: row.type,
      title: row.title,
      detail: row.detail,
      createdAt: row.createdAt.toISOString(),
      unread: row.createdAt > readAt,
      href: row.orderId ? `/orders/${row.orderId}` : row.kind === "stock" ? "/inventory" : null,
    });
    // The pop-up: newest unopened new order from the last 2 hours.
    const [popup] = await this.db
      .select()
      .from(staffAlerts)
      .where(
        and(
          visible,
          eq(staffAlerts.type, "new_order"),
          isNull(staffAlerts.openedAt),
          gt(staffAlerts.createdAt, new Date(now.getTime() - 2 * 60 * 60_000)),
        ),
      )
      .orderBy(desc(staffAlerts.createdAt))
      .limit(1);
    return {
      counts: {
        all: unread.length,
        orders: unread.filter((row) => row.kind === "order").length,
        stock: unread.filter((row) => row.kind === "stock").length,
        riders: unread.filter((row) => row.kind === "rider").length,
      },
      alerts: rows.map(toDto),
      popup: popup ? toDto(popup) : null,
    };
  }

  @Post("alerts/read")
  @HttpCode(200)
  async markRead(@Staff() staff: StaffContext) {
    await this.db.update(users).set({ notificationsReadAt: new Date() }).where(eq(users.id, staff.user.id));
    return { ok: true };
  }

  /** "Later" or opening the order: the pop-up stops for everyone ("stays until someone opens it"). */
  @Post("alerts/:id/open")
  @HttpCode(200)
  async open(@Param("id", ParseUUIDPipe) id: string) {
    await this.db
      .update(staffAlerts)
      .set({ openedAt: new Date() })
      .where(and(eq(staffAlerts.id, id), isNull(staffAlerts.openedAt)));
    return { ok: true };
  }

  private async openAlerts(_staff: StaffContext, orderId: string) {
    await this.db
      .update(staffAlerts)
      .set({ openedAt: new Date() })
      .where(and(eq(staffAlerts.orderId, orderId), eq(staffAlerts.type, "new_order"), isNull(staffAlerts.openedAt)));
  }

  // ---------- Search (top bar) ----------

  @Get("search")
  async search(@Staff() staff: StaffContext, @Query("q") raw?: string): Promise<AdminSearchDto> {
    const q = (raw ?? "").trim().slice(0, 80);
    if (q.length < 2) return { orders: [], products: [], customers: [] };
    const like = `%${q}%`;
    const orderRows = await this.db
      .select({
        id: orders.id,
        number: orders.orderNumber,
        name: users.fullName,
        total: orders.totalAmount,
        createdAt: orders.createdAt,
        branch: branches.name,
      })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .where(
        and(
          ne(orders.status, "pending_payment"),
          inScope(orders.branchId, staff.branchIds),
          or(ilike(orders.orderNumber, like), ilike(users.fullName, like), ilike(users.phone, like)),
        ),
      )
      .orderBy(desc(orders.createdAt))
      .limit(5);
    const productRows = await this.db
      .selectDistinctOn([products.id], { id: products.id, name: products.name, sku: productVariants.sku })
      .from(products)
      .innerJoin(productVariants, eq(productVariants.productId, products.id))
      .where(or(ilike(products.name, like), ilike(productVariants.sku, like)))
      .orderBy(products.id, asc(productVariants.position))
      .limit(5);
    const customerRows = await this.db
      .select({ id: users.id, name: users.fullName, phone: users.phone, email: users.email })
      .from(users)
      .where(
        and(
          eq(users.role, "customer"),
          or(ilike(users.fullName, like), ilike(users.phone, like), ilike(users.email, like)),
        ),
      )
      .limit(5);
    const now = new Date();
    return {
      orders: orderRows.map((row) => ({
        id: row.id,
        orderNumber: row.number,
        detail: `${row.name} · ${row.branch} · ${formatNaira(nairaToKobo(row.total))} · ${ago(row.createdAt, now) === "Now" ? clock(row.createdAt) : ago(row.createdAt, now)}`,
      })),
      products: productRows.map((row) => ({ id: row.id, name: row.name, detail: `SKU ${row.sku}` })),
      customers: customerRows.map((row) => ({
        id: row.id,
        name: row.name,
        detail: [row.phone, row.email].filter(Boolean).join(" · "),
      })),
    };
  }

  /** Packing slip lines (Print packing slip). */
  @Get("orders/:id/items")
  async items(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.orders.detail(staff, id);
    return this.db
      .select({ id: orderItems.id, name: orderItems.productNameSnapshot, quantity: orderItems.quantity })
      .from(orderItems)
      .where(eq(orderItems.orderId, id))
      .orderBy(asc(orderItems.position));
  }

  static readonly inArray = inArray;
}
