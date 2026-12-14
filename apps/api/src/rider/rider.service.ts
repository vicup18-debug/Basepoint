import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { and, asc, desc, eq, gte, inArray, isNotNull, sql } from "drizzle-orm";
import {
  displayPhone,
  nairaToKobo,
  normalisePhone,
  type RiderAccountDto,
  type RiderDeliveryDto,
  type RiderHistoryDto,
  type RiderHomeDto,
  type RiderMeDto,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import {
  addresses,
  auditLogs,
  branches,
  deliveries,
  orderItems,
  orders,
  riders,
  userBranchAssignments,
  users,
} from "../db/schema";
import type { SessionUser } from "../auth/session";
import { AuthService } from "../auth/auth.service";
import { AlertsService } from "../alerts/alerts.service";
import { SettingsService } from "../settings/settings.service";
import { FulfilmentService, type Actor } from "../orders/fulfilment.service";
import { clock, dayLabel, durationLabel, greeting, lagosStartOfDay, longDay } from "../common/time";
import { riderAccount } from "../admin/admin-riders.controller";

type Rider = typeof riders.$inferSelect;

/** Minutes on a motorbike per km in town, for "About 15 minutes away" (4.2km → 15 min). */
const MIN_PER_KM = 3.5;

@Injectable()
export class RiderService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly auth: AuthService,
    private readonly fulfilment: FulfilmentService,
    private readonly alerts: AlertsService,
    private readonly settings: SettingsService,
  ) {}

  // ---------- Sign in ----------

  /** "Send code": only numbers staff registered in Riders (riders from the dispatch companies). */
  async start(phoneInput: string) {
    const phone = normalisePhone(phoneInput);
    if (!phone) throw new BadRequestException("Enter the phone number Sidi & Sons registered for you.");
    const [rider] = await this.db
      .select()
      .from(riders)
      .where(and(eq(riders.phone, phone), eq(riders.isActive, true)));
    if (!rider) {
      throw new UnauthorizedException(
        "This number isn't registered as a Sidi & Sons rider. Ask the branch that booked you to add it.",
      );
    }
    let userId = rider.userId;
    if (!userId) {
      // Riders added before the app was in use get their account on first sign-in.
      userId = await this.db.transaction(async (tx) => {
        const id = await riderAccount(tx, phone, rider.fullName);
        await tx.update(riders).set({ userId: id }).where(eq(riders.id, rider.id));
        return id;
      });
    }
    return this.auth.sendCode(phone, "rider_sign_in", null, userId);
  }

  async verify(phoneInput: string, code: string) {
    const phone = normalisePhone(phoneInput);
    if (!phone) throw new BadRequestException("Enter a valid phone number.");
    const row = await this.auth.consumeCode(phone, code, ["rider_sign_in"]);
    if (!row.userId) throw new UnauthorizedException("Start again.");
    const [user] = await this.db.select().from(users).where(eq(users.id, row.userId));
    if (!user || !user.isActive) throw new UnauthorizedException("This account is closed. Call your branch.");
    return user;
  }

  async riderFor(user: SessionUser): Promise<Rider> {
    const [rider] = await this.db
      .select()
      .from(riders)
      .where(and(eq(riders.userId, user.id), eq(riders.isActive, true)));
    if (!rider) throw new ForbiddenException("You're no longer registered as a rider. Call your branch.");
    return rider;
  }

  private actor(rider: Rider, user: SessionUser): Actor {
    return { id: user.id, name: rider.fullName, branchIds: null };
  }

  // ---------- Home ----------

  private async me(rider: Rider, now = new Date()): Promise<RiderMeDto> {
    const [delivered] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.riderId, rider.id),
          eq(deliveries.status, "delivered"),
          gte(deliveries.deliveredAt, lagosStartOfDay(now)),
        ),
      );
    const collected = await this.collected(rider, lagosStartOfDay(now));
    const parts = rider.fullName.trim().split(/\s+/);
    return {
      id: rider.id,
      name: rider.fullName,
      firstName: parts[0] ?? rider.fullName,
      initials: ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase(),
      phone: displayPhone(rider.phone),
      kindLabel: rider.provider ? `${rider.provider} rider` : "Dispatch rider",
      greeting: greeting(now),
      onDuty: rider.onDuty,
      stats: {
        delivered: delivered?.n ?? 0,
        onDutyLabel: durationLabel(await this.onDutyMs(rider, lagosStartOfDay(now), now)),
        collected,
      },
    };
  }

  /** Pay on delivery the rider took (transfer or POS) since `from`. */
  private async collected(rider: Rider, from: Date): Promise<number> {
    const [row] = await this.db
      .select({ total: sql<string>`coalesce(sum(${deliveries.collectedAmount}), 0)` })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.riderId, rider.id),
          eq(deliveries.status, "delivered"),
          isNotNull(deliveries.collectedMethod),
          gte(deliveries.deliveredAt, from),
        ),
      );
    return nairaToKobo(row?.total ?? "0");
  }

  /** Time on duty since `from`, from the duty switch log. */
  private async onDutyMs(rider: Rider, from: Date, now: Date): Promise<number> {
    const events = await this.db
      .select({ action: auditLogs.action, at: auditLogs.createdAt })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "rider"),
          eq(auditLogs.entityId, rider.id),
          inArray(auditLogs.action, ["duty_on", "duty_off"]),
          gte(auditLogs.createdAt, new Date(from.getTime() - 86_400_000)),
        ),
      )
      .orderBy(asc(auditLogs.createdAt));
    let total = 0;
    let since: Date | null = null;
    for (const event of events) {
      if (event.action === "duty_on") since = event.at;
      else if (since) {
        total += Math.max(0, event.at.getTime() - Math.max(since.getTime(), from.getTime()));
        since = null;
      }
    }
    if (rider.onDuty) {
      const start = since ?? rider.onDutySince;
      if (start) total += Math.max(0, now.getTime() - Math.max(start.getTime(), from.getTime()));
    }
    return total;
  }

  private async deliveriesFor(rider: Rider): Promise<RiderDeliveryDto[]> {
    const rows = await this.db
      .select({ delivery: deliveries, order: orders, branch: branches, customer: users, address: addresses })
      .from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .innerJoin(users, eq(users.id, orders.userId))
      .leftJoin(addresses, eq(addresses.id, orders.addressId))
      .where(
        and(
          eq(deliveries.riderId, rider.id),
          inArray(orders.status, ["paid", "confirmed", "packed", "dispatched"]),
          inArray(deliveries.status, ["assigned", "accepted", "at_branch", "picked_up", "en_route"]),
        ),
      )
      .orderBy(asc(deliveries.assignedAt));
    if (!rows.length) return [];
    // What's in the bags, for "2 bags, 5 items" and its list (unavailable items were left out).
    const lines = await this.db
      .select({ orderId: orderItems.orderId, name: orderItems.productNameSnapshot, quantity: orderItems.quantity })
      .from(orderItems)
      .where(
        and(
          inArray(
            orderItems.orderId,
            rows.map((r) => r.order.id),
          ),
          eq(orderItems.unavailable, false),
        ),
      )
      .orderBy(asc(orderItems.position));
    // "Call the branch": the branch line, or its manager's phone until the branch has one.
    const managers = await this.db
      .select({ branchId: userBranchAssignments.branchId, phone: users.phone })
      .from(userBranchAssignments)
      .innerJoin(users, eq(users.id, userBranchAssignments.userId))
      .where(
        and(
          inArray(
            userBranchAssignments.branchId,
            rows.map((r) => r.branch.id),
          ),
          eq(users.role, "store_admin"),
          eq(users.isActive, true),
          isNotNull(users.phone),
        ),
      );
    return rows.map(({ delivery, order, branch, customer, address }) => {
      const km = order.deliveryDistanceKm ? Number(order.deliveryDistanceKm) : null;
      const packed = order.status === "packed" || order.status === "dispatched";
      const picking = Boolean(order.pickingStartedAt);
      const stage: RiderDeliveryDto["stage"] = delivery.failedAt
        ? "problem"
        : delivery.status === "picked_up" || delivery.status === "en_route"
          ? "en_route"
          : delivery.status === "at_branch"
            ? "at_branch"
            : delivery.status === "accepted"
              ? "accepted"
              : "assigned";
      const mine = lines.filter((line) => line.orderId === order.id);
      const items = mine.reduce((sum, line) => sum + line.quantity, 0);
      const recipient = address?.fullName ?? customer.fullName;
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        stage,
        branch: {
          name: branch.name,
          address: branch.address,
          phone: branch.phone ?? managers.find((m) => m.branchId === branch.id)?.phone ?? null,
          latitude: branch.latitude ? Number(branch.latitude) : null,
          longitude: branch.longitude ? Number(branch.longitude) : null,
        },
        readyLabel: packed ? "Packed and ready" : picking ? "Ready in about 5 minutes" : "Waiting to be packed",
        packed,
        packingBadge: packed ? "Packed" : picking ? "Packing, 5 min" : "Not packed yet",
        customer: {
          name: recipient,
          firstName: recipient.split(" ")[0] ?? recipient,
          phone: address?.phone ?? customer.phone,
        },
        dropOff: {
          line: address ? [address.line1, address.area].filter(Boolean).join(", ") : "",
          area: address?.area ?? null,
          landmark: address?.landmark ?? null,
          note: order.note,
          latitude: address?.latitude ? Number(address.latitude) : null,
          longitude: address?.longitude ? Number(address.longitude) : null,
        },
        distanceKm: km,
        awayLabel: km !== null ? `About ${Math.max(5, Math.round((km * MIN_PER_KM) / 5) * 5)} minutes away` : null,
        etaMinutes: km !== null ? Math.max(3, Math.round(km * MIN_PER_KM)) : null,
        payOnDelivery: order.paymentMethod === "pay_on_delivery",
        collect: order.paymentMethod === "pay_on_delivery" ? FulfilmentService.collectFor(order) : 0,
        bags: delivery.bags ?? Math.max(1, Math.ceil(items / 8)),
        items,
        lines: mine.map((line) => ({ name: line.name, quantity: line.quantity })),
        assignedBy: `${branch.name} branch`,
      };
    });
  }

  async home(user: SessionUser): Promise<RiderHomeDto> {
    const rider = await this.riderFor(user);
    const list = await this.deliveriesFor(rider);
    const incoming = list.find((d) => d.stage === "assigned") ?? null;
    const accepted = list.filter((d) => d.stage !== "assigned");
    return {
      me: await this.me(rider),
      current: accepted[0] ?? null,
      upNext: accepted.slice(1),
      incoming,
    };
  }

  async delivery(user: SessionUser, orderId: string): Promise<RiderDeliveryDto> {
    const rider = await this.riderFor(user);
    const found = (await this.deliveriesFor(rider)).find((d) => d.id === orderId);
    if (!found) throw new NotFoundException("This delivery isn't yours any more. Check with your branch.");
    return found;
  }

  /** The "On duty" switch. Going off duty with a delivery in hand isn't allowed. */
  async duty(user: SessionUser, onDuty: boolean): Promise<RiderHomeDto> {
    const rider = await this.riderFor(user);
    if (!onDuty) {
      const active = await this.deliveriesFor(rider);
      if (active.some((d) => d.stage !== "assigned"))
        throw new ConflictException("Finish your deliveries before going off duty.");
    }
    if (rider.onDuty !== onDuty) {
      await this.db
        .update(riders)
        .set({ onDuty, onDutySince: onDuty ? new Date() : null })
        .where(eq(riders.id, rider.id));
      await this.db.insert(auditLogs).values({
        actorUserId: user.id,
        action: onDuty ? "duty_on" : "duty_off",
        entityType: "rider",
        entityId: rider.id,
      });
    }
    return this.home(user);
  }

  // ---------- A delivery ----------

  private async mine(rider: Rider, orderId: string) {
    const [row] = await this.db
      .select({ delivery: deliveries, order: orders, branch: branches })
      .from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .where(and(eq(deliveries.orderId, orderId), eq(deliveries.riderId, rider.id)));
    if (!row) throw new NotFoundException("This delivery isn't yours any more. Check with your branch.");
    return row;
  }

  /** "Got it, heading to Malali" */
  async accept(user: SessionUser, orderId: string) {
    const rider = await this.riderFor(user);
    const { delivery, order } = await this.mine(rider, orderId);
    if (delivery.status === "assigned") {
      await this.db
        .update(deliveries)
        .set({ status: "accepted", acceptedAt: new Date() })
        .where(eq(deliveries.id, delivery.id));
      await this.fulfilment.log(this.db, order.id, user.id, `${rider.fullName} accepted the delivery`);
    }
    return this.delivery(user, orderId);
  }

  /** "I'm at Malali branch". If the order isn't packed yet, staff are told the rider is waiting. */
  async atBranch(user: SessionUser, orderId: string) {
    const rider = await this.riderFor(user);
    const { delivery, order, branch } = await this.mine(rider, orderId);
    if (!["assigned", "accepted", "at_branch"].includes(delivery.status))
      throw new ConflictException("You've already collected this order.");
    if (delivery.status !== "at_branch") {
      await this.db
        .update(deliveries)
        .set({ status: "at_branch", arrivedAtBranchAt: new Date(), acceptedAt: delivery.acceptedAt ?? new Date() })
        .where(eq(deliveries.id, delivery.id));
      await this.fulfilment.log(this.db, order.id, user.id, `${rider.fullName} arrived at ${branch.name} branch`);
      const settings = await this.settings.get();
      if (order.status !== "packed" && settings.alerts.riderWaiting) {
        await this.alerts.add(this.db, {
          kind: "rider",
          type: "rider_waiting",
          branchId: order.branchId,
          orderId: order.id,
          title: `${rider.fullName.split(" ")[0]} is waiting for ${order.orderNumber}`,
          detail: `${branch.name} · order not packed yet`,
        });
      }
    }
    return this.delivery(user, orderId);
  }

  /** "Start delivery" (after checking the bags): handed to rider and on the way. */
  async startDelivery(user: SessionUser, orderId: string) {
    const rider = await this.riderFor(user);
    const { order } = await this.mine(rider, orderId);
    if (order.status !== "packed") throw new ConflictException("The order isn't packed yet. Ask the packer.");
    await this.fulfilment.handedToRider(this.actor(rider, user), orderId, { onTheWay: true });
    return this.delivery(user, orderId);
  }

  /** "Confirm delivered" / "Slide when delivered". */
  async delivered(
    user: SessionUser,
    orderId: string,
    input: { method?: "transfer" | "card"; handedTo: "customer" | "someone_else" },
  ) {
    const rider = await this.riderFor(user);
    const { order } = await this.mine(rider, orderId);
    if (order.paymentMethod === "pay_on_delivery" && !input.method)
      throw new BadRequestException("Choose how the customer paid.");
    await this.fulfilment.delivered(
      this.actor(rider, user),
      orderId,
      order.paymentMethod === "pay_on_delivery"
        ? { method: input.method!, handedTo: input.handedTo }
        : { method: "transfer", handedTo: input.handedTo },
    );
    return this.home(user);
  }

  /** "Can't deliver?" → "Report problem" */
  async problem(user: SessionUser, orderId: string, reason: string, note?: string) {
    const rider = await this.riderFor(user);
    await this.mine(rider, orderId);
    await this.fulfilment.deliveryProblem(this.actor(rider, user), orderId, reason, note);
    return this.delivery(user, orderId);
  }

  // ---------- History and account ----------

  async history(user: SessionUser, range: "today" | "week"): Promise<RiderHistoryDto> {
    const rider = await this.riderFor(user);
    const now = new Date();
    const from = lagosStartOfDay(now, range === "week" ? -6 : 0);
    const rows = await this.db
      .select({ delivery: deliveries, order: orders, address: addresses, branch: branches.name })
      .from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .leftJoin(addresses, eq(addresses.id, orders.addressId))
      .where(
        and(eq(deliveries.riderId, rider.id), eq(deliveries.status, "delivered"), gte(deliveries.deliveredAt, from)),
      )
      .orderBy(desc(deliveries.deliveredAt));
    const timed = rows.filter((r) => r.delivery.pickedUpAt && r.delivery.deliveredAt);
    const avg = timed.length
      ? Math.round(
          timed.reduce((sum, r) => sum + (r.delivery.deliveredAt!.getTime() - r.delivery.pickedUpAt!.getTime()), 0) /
            timed.length /
            60_000,
        )
      : null;
    return {
      range,
      dateLabel: range === "today" ? longDay(now) : `${dayLabel(from, now)} to today`,
      delivered: rows.length,
      averageLabel: avg !== null ? `${avg} min` : "–",
      onDutyLabel: durationLabel(await this.onDutyMs(rider, from, now)),
      collected: await this.collected(rider, from),
      rows: rows.map((r) => {
        const collected = r.delivery.collectedAmount ? nairaToKobo(r.delivery.collectedAmount) : 0;
        const method = r.delivery.collectedMethod;
        return {
          orderNumber: r.order.orderNumber,
          place: r.address?.area ?? r.branch,
          time:
            range === "today"
              ? clock(r.delivery.deliveredAt!)
              : `${dayLabel(r.delivery.deliveredAt!, now)}, ${clock(r.delivery.deliveredAt!)}`,
          amountLabel: collected
            ? `₦${(collected / 100).toLocaleString("en-NG")} ${method === "card" ? "POS" : method === "cash" ? "cash" : "transfer"}`
            : "Paid online",
          collected: collected > 0,
        };
      }),
    };
  }

  async account(user: SessionUser): Promise<RiderAccountDto> {
    const rider = await this.riderFor(user);
    const now = new Date();
    const areaIds = rider.areaBranchIds?.length ? rider.areaBranchIds : rider.branchId ? [rider.branchId] : [];
    const areaRows = areaIds.length
      ? await this.db
          .select({ id: branches.id, name: branches.name })
          .from(branches)
          .where(inArray(branches.id, areaIds))
      : [];
    const names = areaIds.map((id) => areaRows.find((b) => b.id === id)?.name).filter(Boolean) as string[];
    const week = await this.db
      .select({ picked: deliveries.pickedUpAt, done: deliveries.deliveredAt })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.riderId, rider.id),
          eq(deliveries.status, "delivered"),
          gte(deliveries.deliveredAt, lagosStartOfDay(now, -6)),
        ),
      );
    const timed = week.filter((w) => w.picked && w.done);
    const [manager] = rider.branchId
      ? await this.db
          .select({ phone: users.phone })
          .from(userBranchAssignments)
          .innerJoin(users, eq(users.id, userBranchAssignments.userId))
          .where(
            and(
              eq(userBranchAssignments.branchId, rider.branchId),
              eq(users.role, "store_admin"),
              isNotNull(users.phone),
            ),
          )
          .limit(1)
      : [];
    const [branch] = rider.branchId
      ? await this.db.select({ phone: branches.phone }).from(branches).where(eq(branches.id, rider.branchId))
      : [];
    return {
      me: await this.me(rider, now),
      usualArea: names.length ? names.join(" and ") : "Any branch",
      week: {
        deliveries: week.length,
        avgMinutes: timed.length
          ? Math.round(
              timed.reduce((sum, w) => sum + (w.done!.getTime() - w.picked!.getTime()), 0) / timed.length / 60_000,
            )
          : null,
      },
      branchManagerPhone: manager?.phone ?? branch?.phone ?? null,
      headOfficePhone: process.env.HEAD_OFFICE_PHONE?.trim() || null,
    };
  }

  /** "Go off duty and sign out". */
  async goOffDuty(user: SessionUser) {
    const [rider] = await this.db.select().from(riders).where(eq(riders.userId, user.id));
    if (rider?.onDuty) {
      const active = await this.deliveriesFor(rider);
      if (active.some((d) => d.stage !== "assigned"))
        throw new ConflictException("Finish your deliveries before going off duty.");
      await this.db.update(riders).set({ onDuty: false, onDutySince: null }).where(eq(riders.id, rider.id));
      await this.db
        .insert(auditLogs)
        .values({ actorUserId: user.id, action: "duty_off", entityType: "rider", entityId: rider.id });
    }
  }
}
