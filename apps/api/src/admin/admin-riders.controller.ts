import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { and, asc, count, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  displayPhone,
  koboToNaira,
  nairaToKobo,
  normalisePhone,
  type AdminRiderRow,
  type AdminRidersDto,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import { auditLogs, deliveries, orders, riders, users } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { lagosStartOfDay } from "../common/time";
import { initials } from "./admin-auth.controller";
import { Staff, StaffGuard, branchScope, type StaffContext } from "./staff";

const riderBody = z.object({
  fullName: z.string().trim().min(2, "Enter the rider's full name.").max(150),
  phone: z.string().trim().min(7).max(20),
  provider: z.string().trim().min(2, "Enter the dispatch company.").max(100),
  feePerDelivery: z.number().int().positive().nullable().optional(),
  vehicle: z.enum(["motorbike", "bicycle", "car", "tricycle"]).default("motorbike"),
  branchId: z.string().uuid().nullable(),
  idNumber: z.string().trim().max(40).nullable().optional(),
  canBeOffered: z.boolean().default(true),
});
const patchBody = riderBody.partial().extend({ isActive: z.boolean().optional() });
const listQuery = z.object({ range: z.enum(["today", "7d", "30d"]).default("today"), branch: z.string().optional() });

/**
 * Riders come from dispatch companies (Sidi and Sons has no riders of its own). Staff book a
 * rider by phone or WhatsApp, then assign them to the order; the rider gets an SMS and can
 * follow the delivery in the rider app.
 */
@Controller("admin/riders")
@UseGuards(StaffGuard)
export class AdminRidersController {
  constructor(@InjectDb() private readonly db: Database) {}

  @Get()
  async list(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>,
  ): Promise<AdminRidersDto> {
    branchScope(staff, query.branch);
    const now = new Date();
    const from = lagosStartOfDay(now, query.range === "7d" ? -6 : query.range === "30d" ? -29 : 0);
    const all = await this.db.select().from(riders).where(eq(riders.isActive, true)).orderBy(asc(riders.fullName));
    const ids = all.map((r) => r.id);
    const done = ids.length
      ? await this.db
          .select({
            riderId: deliveries.riderId,
            n: count(),
            avg: sql<
              number | null
            >`avg(extract(epoch from (${deliveries.deliveredAt} - ${deliveries.pickedUpAt})) / 60)`,
          })
          .from(deliveries)
          .where(
            and(
              inArray(deliveries.riderId, ids),
              eq(deliveries.status, "delivered"),
              gte(deliveries.deliveredAt, from),
            ),
          )
          .groupBy(deliveries.riderId)
      : [];
    const active = ids.length
      ? await this.db
          .select({
            riderId: deliveries.riderId,
            number: orders.orderNumber,
            status: deliveries.status,
            km: orders.deliveryDistanceKm,
            branchId: orders.branchId,
          })
          .from(deliveries)
          .innerJoin(orders, eq(orders.id, deliveries.orderId))
          .where(
            and(
              inArray(deliveries.riderId, ids),
              inArray(orders.status, ["paid", "confirmed", "packed", "dispatched"]),
            ),
          )
      : [];
    const last = ids.length
      ? await this.db
          .selectDistinctOn([deliveries.riderId], {
            riderId: deliveries.riderId,
            number: orders.orderNumber,
            branchId: orders.branchId,
          })
          .from(deliveries)
          .innerJoin(orders, eq(orders.id, deliveries.orderId))
          .where(and(inArray(deliveries.riderId, ids), eq(deliveries.status, "delivered")))
          .orderBy(deliveries.riderId, desc(deliveries.deliveredAt))
      : [];
    const branchNames = new Map(
      (await this.db.query.branches.findMany({ columns: { id: true, name: true } })).map((b) => [b.id, b.name]),
    );
    const stats = new Map(done.map((row) => [row.riderId, row]));
    const rows: AdminRiderRow[] = all.map((r) => {
      const current =
        active.find((row) => row.riderId === r.id && row.status !== "assigned") ??
        active.find((row) => row.riderId === r.id);
      const out = current && (current.status === "picked_up" || current.status === "en_route");
      const status: AdminRiderRow["status"] = out ? "on_delivery" : r.isAvailable ? "available" : "paused";
      const prior = last.find((row) => row.riderId === r.id);
      const stat = stats.get(r.id);
      return {
        id: r.id,
        name: r.fullName,
        initials: initials(r.fullName),
        phone: displayPhone(r.phone),
        provider: r.provider,
        status,
        statusLabel:
          status === "available" ? "Available" : status === "on_delivery" ? "On a delivery" : "Not taking orders",
        currentOrder: current
          ? {
              title: `${current.number} · ${current.status === "en_route" ? "On the way" : current.status === "picked_up" ? "Picked up" : current.status === "at_branch" ? "At the branch" : "Assigned"}`,
              detail: `From ${branchNames.get(current.branchId) ?? ""}${current.km ? `, ${Number(current.km)}km` : ""}`,
            }
          : prior
            ? {
                title: `Last: ${prior.number}`,
                detail: `From ${branchNames.get(prior.branchId) ?? ""}`,
              }
            : null,
        today: stat?.n ?? 0,
        avgMinutes: stat?.avg === null || stat?.avg === undefined ? null : Math.round(Number(stat.avg)),
        inApp: r.onDuty,
        feePerDelivery: r.feePerDelivery ? nairaToKobo(r.feePerDelivery) : null,
        vehicle: r.vehicle,
        branchId: r.branchId,
        idNumber: r.idNumber,
        canBeOffered: r.isAvailable,
      };
    });
    const [today] = await this.db
      .select({
        n: count(),
        fees: sql<string>`coalesce(sum(${deliveries.thirdPartyFee}), 0)`,
      })
      .from(deliveries)
      .where(and(isNotNull(deliveries.riderId), gte(deliveries.assignedAt, lagosStartOfDay(now))));
    return {
      stats: {
        available: rows.filter((r) => r.status === "available").length,
        onDelivery: rows.filter((r) => r.status === "on_delivery").length,
        deliveriesToday: today?.n ?? 0,
        feesToday: nairaToKobo(today?.fees ?? "0"),
      },
      riders: rows,
      providers: [...new Set(all.map((r) => r.provider?.trim()).filter((p): p is string => Boolean(p)))].sort(),
    };
  }

  /** "Add rider": the number gets delivery SMS and signs in to the rider app. */
  @Post()
  async add(@Staff() staff: StaffContext, @Body(new ZodPipe(riderBody)) body: z.infer<typeof riderBody>) {
    const phone = normalisePhone(body.phone);
    if (!phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
    if (body.branchId && staff.branchIds && !staff.branchIds.includes(body.branchId)) {
      throw new BadRequestException("Choose your own branch.");
    }
    const [taken] = await this.db
      .select({ id: riders.id })
      .from(riders)
      .where(and(eq(riders.phone, phone), eq(riders.isActive, true)));
    if (taken) throw new ConflictException("A rider with that number already exists.");
    const created = await this.db.transaction(async (tx) => {
      const userId = await riderAccount(tx, phone, body.fullName);
      const values = {
        fullName: body.fullName,
        phone,
        provider: body.provider,
        vehicle: body.vehicle,
        branchId: body.branchId,
        areaBranchIds: body.branchId ? [body.branchId] : null,
        feePerDelivery: body.feePerDelivery ? koboToNaira(body.feePerDelivery).toFixed(2) : null,
        idNumber: body.idNumber || null,
        isAvailable: body.canBeOffered,
        isActive: true,
      };
      const [rider] = await tx
        .insert(riders)
        .values({ userId, ...values })
        .onConflictDoUpdate({ target: riders.userId, set: values })
        .returning();
      await tx.insert(auditLogs).values({
        actorUserId: staff.user.id,
        action: "rider_added",
        entityType: "rider",
        entityId: rider!.id,
        details: { name: body.fullName, provider: body.provider },
      });
      return rider!;
    });
    return { id: created.id };
  }

  @Patch(":id")
  async update(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(patchBody)) body: z.infer<typeof patchBody>,
  ) {
    const [rider] = await this.db.select().from(riders).where(eq(riders.id, id));
    if (!rider) throw new NotFoundException("Rider not found");
    const phone = body.phone ? normalisePhone(body.phone) : undefined;
    if (body.phone && !phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
    await this.db
      .update(riders)
      .set({
        ...(body.fullName ? { fullName: body.fullName } : {}),
        ...(phone ? { phone } : {}),
        ...(body.provider ? { provider: body.provider } : {}),
        ...(body.vehicle ? { vehicle: body.vehicle } : {}),
        ...(body.branchId !== undefined ? { branchId: body.branchId } : {}),
        ...(body.idNumber !== undefined ? { idNumber: body.idNumber } : {}),
        ...(body.canBeOffered !== undefined ? { isAvailable: body.canBeOffered } : {}),
        ...(body.isActive !== undefined
          ? { isActive: body.isActive, ...(body.isActive ? {} : { onDuty: false }) }
          : {}),
        ...(body.feePerDelivery !== undefined
          ? { feePerDelivery: body.feePerDelivery ? koboToNaira(body.feePerDelivery).toFixed(2) : null }
          : {}),
      })
      .where(eq(riders.id, id));
    if (phone && rider.userId) await this.db.update(users).set({ phone }).where(eq(users.id, rider.userId));
    await this.db.insert(auditLogs).values({
      actorUserId: staff.user.id,
      action: "rider_updated",
      entityType: "rider",
      entityId: id,
      details: body,
    });
    return { ok: true };
  }
}

/**
 * The rider-app account for a rider's phone number (sign-in is by SMS code to it). A shopper
 * with the same number keeps their orders; a staff number can't be a rider.
 */
export async function riderAccount(tx: DbOrTx, phone: string, fullName: string): Promise<string> {
  const [existing] = await tx.select().from(users).where(eq(users.phone, phone));
  if (existing && existing.role !== "customer" && existing.role !== "rider") {
    throw new ConflictException("That number belongs to a staff account.");
  }
  if (existing) {
    if (existing.role !== "rider") await tx.update(users).set({ role: "rider" }).where(eq(users.id, existing.id));
    return existing.id;
  }
  const [user] = await tx.insert(users).values({ fullName, phone, role: "rider" }).returning();
  return user!.id;
}
