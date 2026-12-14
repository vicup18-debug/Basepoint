import { Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, desc, eq, gte, ilike, inArray, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import {
  formatNaira,
  nairaToKobo,
  type AdminOrderDetailDto,
  type AdminOrderListDto,
  type AdminOrderRow,
  type AdminOrderStep,
  type AdminOrderTab,
  type AdminRiderOption,
  type OrderStatus,
  type StatusTone,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import {
  addresses,
  auditLogs,
  branches,
  deliveries,
  orderItems,
  orderStatusEvents,
  orders,
  payments,
  productVariants,
  products,
  promotions,
  riders,
  users,
} from "../db/schema";
import { assetUrl } from "../common/assets";
import { clock, dayLabel, lagosStartOfDay, longDay, monthYear, sameLagosDay } from "../common/time";
import { packKg, refundFor } from "../orders/fulfilment.service";
import { branchScope, inScope, type StaffContext } from "./staff";

const PAGE_SIZE = 20;

/** Which orders each tab on the Orders page shows. Unpaid checkouts aren't orders yet. */
export function tabWhere(tab: AdminOrderTab): SQL | undefined {
  switch (tab) {
    case "new":
      return and(inArray(orders.status, ["paid", "confirmed"]), isNull(orders.pickingStartedAt));
    case "preparing":
      return and(inArray(orders.status, ["paid", "confirmed"]), isNotNull(orders.pickingStartedAt));
    case "ready":
      return inArray(orders.status, ["packed", "ready_for_pickup"]);
    case "out":
      return eq(orders.status, "dispatched");
    case "completed":
      return eq(orders.status, "delivered");
    case "cancelled":
      return inArray(orders.status, ["cancelled", "failed"]);
    default:
      return ne(orders.status, "pending_payment");
  }
}

/** Status badge on admin screens ("New", "Being prepared", "On the way", …). */
export function adminStatus(
  order: Pick<typeof orders.$inferSelect, "status" | "pickingStartedAt" | "fulfillmentType">,
): { label: string; tone: StatusTone | "neutral" } {
  switch (order.status) {
    case "pending_payment":
      return { label: "Awaiting payment", tone: "warning" };
    case "paid":
    case "confirmed":
      return order.pickingStartedAt ? { label: "Being prepared", tone: "brand" } : { label: "New", tone: "neutral" };
    case "packed":
      return { label: "Packed", tone: "brand" };
    case "ready_for_pickup":
      return { label: "Ready for pickup", tone: "brand" };
    case "dispatched":
      return { label: "On the way", tone: "warning" };
    case "delivered":
      return { label: order.fulfillmentType === "pickup" ? "Collected" : "Delivered", tone: "success" };
    default:
      return { label: "Cancelled", tone: "error" };
  }
}

const METHOD: Record<string, string> = {
  card: "Card",
  bank_transfer: "Transfer",
  mobile_money: "Mobile money",
  pay_on_delivery: "Pay on delivery",
};

function cardLabel(payment: typeof payments.$inferSelect | undefined): string | null {
  if (!payment) return null;
  if (payment.cardBrand && payment.cardLast4) {
    return `${payment.cardBrand.charAt(0).toUpperCase()}${payment.cardBrand.slice(1)} ${payment.cardLast4}`;
  }
  if (payment.channel === "bank_transfer") return "bank transfer";
  if (payment.channel === "cash") return "cash";
  if (payment.channel === "pos") return "card on delivery";
  return payment.channel ?? "Paystack";
}

export function rangeStart(range: string | undefined, now = new Date()): Date | null {
  if (range === "today") return lagosStartOfDay(now);
  if (range === "7d") return lagosStartOfDay(now, -6);
  if (range === "30d") return lagosStartOfDay(now, -29);
  return null;
}

@Injectable()
export class AdminOrdersService {
  constructor(@InjectDb() private readonly db: Database) {}

  async list(
    staff: StaffContext,
    query: {
      tab: AdminOrderTab;
      branch?: string;
      type?: "delivery" | "pickup";
      range?: string;
      page: number;
      q?: string;
    },
  ): Promise<AdminOrderListDto> {
    const scope = branchScope(staff, query.branch);
    const now = new Date();
    const from = rangeStart(query.range ?? "today", now);
    const q = query.q?.trim();
    const base = and(
      inScope(orders.branchId, scope),
      query.type ? eq(orders.fulfillmentType, query.type) : undefined,
      from ? gte(orders.createdAt, from) : undefined,
      q
        ? or(ilike(orders.orderNumber, `%${q}%`), ilike(users.fullName, `%${q}%`), ilike(users.phone, `%${q}%`))
        : undefined,
    );
    const tabs: AdminOrderTab[] = ["all", "new", "preparing", "ready", "out", "completed", "cancelled"];
    const countRows = await Promise.all(
      tabs.map((tab) =>
        this.db
          .select({ n: count() })
          .from(orders)
          .innerJoin(users, eq(users.id, orders.userId))
          .where(and(base, tabWhere(tab))),
      ),
    );
    const counts = Object.fromEntries(tabs.map((tab, i) => [tab, countRows[i]?.[0]?.n ?? 0])) as Record<
      AdminOrderTab,
      number
    >;
    // The cards above the table count the same way, but "Completed today" is always today.
    const [completedToday] = await this.db
      .select({ n: count() })
      .from(orders)
      .where(
        and(
          inScope(orders.branchId, scope),
          eq(orders.status, "delivered"),
          gte(orders.updatedAt, lagosStartOfDay(now)),
        ),
      );

    const total = counts[query.tab] ?? 0;
    const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const page = Math.min(Math.max(1, query.page), pageCount);
    const rows = await this.db
      .select({ order: orders, customer: users, branch: branches.name })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .innerJoin(branches, eq(branches.id, orders.branchId))
      .where(and(base, tabWhere(query.tab)))
      .orderBy(desc(orders.createdAt))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE);
    const ids = rows.map((row) => row.order.id);
    const itemCounts = ids.length
      ? await this.db
          .select({ orderId: orderItems.orderId, n: sql<number>`sum(${orderItems.quantity})::int` })
          .from(orderItems)
          .where(inArray(orderItems.orderId, ids))
          .groupBy(orderItems.orderId)
      : [];
    const paid = ids.length
      ? await this.db
          .select({ orderId: payments.orderId, status: payments.status })
          .from(payments)
          .where(and(inArray(payments.orderId, ids), inArray(payments.status, ["successful", "refunded"])))
      : [];
    const itemsBy = new Map(itemCounts.map((row) => [row.orderId, row.n]));
    const paidBy = new Map(paid.map((row) => [row.orderId, row.status]));

    let scopeLabel = "All branches";
    if (scope?.length === 1) {
      const [b] = await this.db.select({ name: branches.name }).from(branches).where(eq(branches.id, scope[0]!));
      scopeLabel = `${b?.name ?? ""} branch`;
    }
    return {
      dateLabel:
        query.range === "7d"
          ? "Last 7 days"
          : query.range === "30d"
            ? "Last 30 days"
            : query.range === "all"
              ? "All time"
              : longDay(now),
      scopeLabel,
      counts,
      stats: {
        newOrders: counts.new,
        preparing: counts.preparing,
        ready: counts.ready,
        out: counts.out,
        completedToday: completedToday?.n ?? 0,
      },
      rows: rows.map(({ order, customer, branch }): AdminOrderRow => {
        const badge = adminStatus(order);
        const state = paidBy.get(order.id);
        return {
          id: order.id,
          orderNumber: order.orderNumber,
          customerName: customer.fullName,
          customerPhone: customer.phone,
          branchName: branch,
          itemCount: itemsBy.get(order.id) ?? 0,
          total: nairaToKobo(order.totalAmount),
          paymentLabel: METHOD[order.paymentMethod] ?? order.paymentMethod,
          paymentState:
            state === "refunded"
              ? "Refunded"
              : state === "successful"
                ? "Paid"
                : order.paymentMethod === "pay_on_delivery"
                  ? order.status === "cancelled"
                    ? "Not collected"
                    : "Due on delivery"
                  : order.status === "cancelled"
                    ? "Not paid"
                    : "Awaiting payment",
          fulfillmentType: order.fulfillmentType,
          status: order.status,
          statusLabel: badge.label,
          statusTone: badge.tone,
          placedAt: sameLagosDay(order.createdAt, now)
            ? clock(order.createdAt)
            : `${dayLabel(order.createdAt, now)}, ${clock(order.createdAt)}`,
        };
      }),
      page,
      pageCount,
      total,
    };
  }

  async detail(staff: StaffContext, id: string): Promise<AdminOrderDetailDto> {
    const order = await this.db.query.orders.findFirst({
      where: and(eq(orders.id, id), inScope(orders.branchId, staff.branchIds)),
      with: {
        items: { orderBy: asc(orderItems.position), with: { variant: { with: { product: true } } } },
        delivery: { with: { rider: true } },
        events: { orderBy: asc(orderStatusEvents.createdAt) },
        payments: { orderBy: desc(payments.createdAt) },
        address: true,
        branch: true,
        promotion: true,
        user: true,
      },
    });
    if (!order) throw new NotFoundException("Order not found");
    const now = new Date();
    const delivery = order.fulfillmentType === "delivery";
    const badge = adminStatus(order);
    const eventOf = (status: OrderStatus) => [...order.events].reverse().find((event) => event.status === status);
    const actorIds = [
      ...new Set(
        [order.pickingStartedBy, ...order.events.map((event) => event.actorUserId)].filter((x): x is string =>
          Boolean(x),
        ),
      ),
    ];
    const activityRows = await this.db
      .select({ log: auditLogs })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, "order"),
          eq(auditLogs.entityId, order.id),
          eq(auditLogs.action, "order_activity"),
        ),
      )
      .orderBy(desc(auditLogs.createdAt));
    const actorRows = actorIds.length
      ? await this.db.select({ id: users.id, name: users.fullName }).from(users).where(inArray(users.id, actorIds))
      : [];
    const firstNameOf = (userId: string | null | undefined) => {
      const name = actorRows.find((row) => row.id === userId)?.name;
      return name ? (name.split(" ")[0] ?? name) : null;
    };
    const withWho = (at: Date | null | undefined, who?: string | null) =>
      at ? (who ? `${who}, ${clock(at)}` : clock(at)) : null;

    // ----- Progress -----
    const accepted = eventOf("paid") ?? eventOf("confirmed");
    const packed = eventOf("packed");
    const d = order.delivery;
    const deliveredAt = d?.deliveredAt ?? eventOf("delivered")?.createdAt ?? null;
    const enRouteAt = d?.status === "en_route" || d?.status === "delivered" ? (d.pickedUpAt ?? null) : null;
    const times: (string | null)[] = delivery
      ? [
          clock(order.createdAt),
          withWho(order.pickingStartedAt, firstNameOf(order.pickingStartedBy)),
          withWho(packed?.createdAt, firstNameOf(packed?.actorUserId)),
          withWho(d?.pickedUpAt, d?.rider ? (d.rider.fullName.split(" ")[0] ?? null) : null),
          enRouteAt ? clock(enRouteAt) : null,
          deliveredAt ? clock(deliveredAt) : null,
        ]
      : [
          clock(order.createdAt),
          withWho(order.pickingStartedAt, firstNameOf(order.pickingStartedBy)),
          withWho(packed?.createdAt, firstNameOf(packed?.actorUserId)),
          eventOf("ready_for_pickup") ? clock(eventOf("ready_for_pickup")!.createdAt) : null,
          deliveredAt ? clock(deliveredAt) : null,
        ];
    const labels = delivery
      ? ["Placed", "Being prepared", "Packed", "Handed to rider", "On the way", "Delivered"]
      : ["Placed", "Being prepared", "Packed", "Ready for pickup", "Collected"];
    // The step in progress (or waiting to happen); earlier steps are done.
    const picking = order.status === "paid" || order.status === "confirmed";
    let current: number;
    if (order.status === "pending_payment") current = 0;
    else if (picking) current = order.pickingStartedAt ? 1 : 0;
    else if (order.status === "packed") current = 3;
    else if (order.status === "ready_for_pickup") current = 4;
    else if (order.status === "dispatched") current = enRouteAt ? 5 : 4;
    else if (order.status === "delivered") current = labels.length;
    else current = -1;
    const cancelled = current === -1;
    const steps: AdminOrderStep[] = labels.map((label, index) => {
      const state: AdminOrderStep["state"] = cancelled
        ? times[index]
          ? "done"
          : "upcoming"
        : index < current
          ? "done"
          : index === current
            ? "current"
            : "upcoming";
      return { label, state, detail: state === "upcoming" ? null : (times[index] ?? null) };
    });

    // ----- Items -----
    const items = order.items.map((item) => {
      const product = item.variant.product;
      const line = nairaToKobo(item.lineTotal);
      const final = item.finalLineTotal === null ? null : nairaToKobo(item.finalLineTotal);
      const orderedKg = product.soldByWeight ? (packKg(item.variant.variantName) ?? 1) * item.quantity : null;
      const perKg = orderedKg ? Math.round(line / orderedKg) : null;
      const detail = product.soldByWeight
        ? `Ordered approx. ${orderedKg}kg at ${formatNaira(perKg!)}/kg`
        : [item.variant.variantName, product.shelfLocation].filter(Boolean).join(" · ");
      return {
        id: item.id,
        name: item.productNameSnapshot,
        imageUrl: assetUrl(product.imageUrl),
        detail,
        quantity: item.quantity,
        lineTotal: line,
        finalLineTotal: final,
        picked: Boolean(item.pickedAt),
        unavailable: item.unavailable,
        soldByWeight: product.soldByWeight,
        orderedKg,
        pricePerKg: perKg,
        actualKg: item.actualWeightKg === null ? null : Number(item.actualWeightKg),
        // What the shopper gets back for this line, less its share of the coupon ("Refund ₦180").
        refund: final === null || item.unavailable ? 0 : refundFor(order, [item], order.promotion?.appliesTo ?? null),
      };
    });
    const picked = items.filter((item) => item.picked || item.unavailable).length;

    // ----- Next step -----
    const riderName = d?.rider?.fullName.split(" ")[0] ?? null;
    let next: AdminOrderDetailDto["next"] = null;
    const isNew = (order.status === "paid" || order.status === "confirmed") && !order.pickingStartedAt;
    if (isNew) {
      next = {
        title: order.placedAfterHours ? "Next: start picking (ordered after closing)" : "Next: start picking",
        detail: `${items.length} ${items.length === 1 ? "item" : "items"} to pick. The customer sees each step on their tracker.`,
        action: "start_picking",
        actionLabel: "Start picking",
        disabled: false,
      };
    } else if (order.status === "paid" || order.status === "confirmed") {
      next = {
        title: "Next: finish picking, then mark as packed",
        detail: `${picked} of ${items.length} items picked. The customer sees each step on their tracker.`,
        action: "mark_packed",
        actionLabel: "Mark as packed",
        disabled: picked < items.length,
      };
    } else if (order.status === "packed" && !delivery) {
      next = {
        title: "Next: tell the customer it's ready",
        detail: "We text them to come and collect it.",
        action: "ready_for_pickup",
        actionLabel: "Mark as ready for pickup",
        disabled: false,
      };
    } else if (order.status === "ready_for_pickup") {
      next = {
        title: "Next: hand it to the customer",
        detail: "Check the order number they show you.",
        action: "collected",
        actionLabel: "Mark as collected",
        disabled: false,
      };
    } else if (order.status === "packed" && delivery) {
      next = d?.riderId
        ? {
            title: `Next: hand it to ${riderName}`,
            detail: `${riderName} collects it at the branch: in the rider app with "Start delivery", or mark it handed over here when ${riderName} leaves.`,
            action: "handed_to_rider",
            actionLabel: "Mark as handed to rider",
            disabled: false,
          }
        : {
            title: "Next: assign a rider",
            detail: "Book a rider from a dispatch company, then choose them on the right.",
            action: null,
            actionLabel: null,
            disabled: true,
          };
    } else if (order.status === "dispatched") {
      if (d?.failedAt) {
        next = {
          title: "The rider can't deliver",
          detail: `${d.failureReason === "not_answering" ? `${order.user.fullName.split(" ")[0]} is not answering` : d.failureReason === "wrong_address" ? "Wrong or unclear address" : d.failureReason === "refused" ? "The customer refused the order" : (d.failureNote ?? "Something else")}. Call the rider and the customer, then mark it delivered or cancel.`,
          action: "delivered",
          actionLabel: "Mark as delivered",
          disabled: false,
        };
      } else if (d?.status === "picked_up") {
        next = {
          title: `${riderName} has the order`,
          detail: "Update the customer's tracker as the delivery goes.",
          action: "on_the_way",
          actionLabel: "Mark as on the way",
          disabled: false,
        };
      } else {
        next = {
          title: `${riderName ?? "The rider"} is on the way`,
          detail: "The rider confirms delivery in the rider app, or mark it delivered here when the rider calls.",
          action: "delivered",
          actionLabel: "Mark as delivered",
          disabled: false,
        };
      }
    }

    // ----- Activity -----
    const payment = order.payments.find((p) => p.status === "successful" || p.status === "refunded");
    const online = payment && payment.gateway === "paystack" ? payment : undefined;
    const derived: { at: Date; text: string }[] = [
      { at: order.createdAt, text: `Order placed by ${order.user.fullName}` },
    ];
    if (online?.paidAt)
      derived.push({
        at: online.paidAt,
        text: `Payment confirmed: ${cardLabel(online)?.replace(/^(\w+) (\d{4})$/, "$1 ending $2")}`,
      });
    if (order.paymentMethod === "pay_on_delivery")
      derived.push({ at: order.createdAt, text: "Pay on delivery: transfer or POS to the rider" });
    derived.push({
      at: new Date(order.createdAt.getTime() + 1),
      text: delivery
        ? `Sent to ${order.branch.name} branch${order.deliveryDistanceKm ? ` (nearest, ${Number(order.deliveryDistanceKm)}km)` : ""}`
        : `Pickup at ${order.branch.name} branch`,
    });
    const activity = [
      ...activityRows.map(({ log }) => ({
        at: log.createdAt,
        text: String((log.details as { text?: string })?.text ?? ""),
      })),
      ...derived,
    ]
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .map((row) => ({
        time: sameLagosDay(row.at, now) ? clock(row.at) : `${dayLabel(row.at, now)} ${clock(row.at)}`,
        text: row.text,
      }));

    // ----- Customer -----
    const [history] = await this.db
      .select({ n: count(), first: sql<Date>`min(${orders.createdAt})` })
      .from(orders)
      .where(and(eq(orders.userId, order.userId), ne(orders.status, "pending_payment")));
    const first = history?.first ? new Date(history.first) : order.createdAt;
    const ordersLabel = `${history?.n ?? 1} ${history?.n === 1 ? "order" : "orders"} since ${monthYear(first).split(" ")[0]}`;

    // ----- Rider -----
    let rider: AdminOrderDetailDto["rider"] = null;
    if (delivery) {
      const options = await this.riderOptions(order.branchId, now);
      const canAssign = ["paid", "confirmed", "packed"].includes(order.status);
      const free = options.riders.filter((option) => option.statusLabel.startsWith("Available"));
      const back = options.backInMinutes;
      rider = {
        assigned: d?.rider
          ? {
              name: d.rider.fullName,
              phone: d.rider.phone,
              provider: d.rider.provider,
              fee: d.thirdPartyFee ? nairaToKobo(d.thirdPartyFee) : null,
              inApp: d.rider.onDuty,
              statusLabel:
                d.status === "assigned"
                  ? d.rider.onDuty
                    ? "Sent to the rider app, not accepted yet"
                    : "Texted the pickup and drop-off"
                  : d.status === "accepted"
                    ? "Heading to the branch"
                    : d.status === "at_branch"
                      ? "Waiting at the branch"
                      : d.status === "picked_up" || d.status === "en_route"
                        ? "On the way"
                        : d.status === "delivered"
                          ? "Delivered"
                          : "Assigned",
            }
          : null,
        options: options.riders,
        canAssign,
        noFreeRiderNote:
          free.length === 0
            ? `No rider on your list is free${back ? ` for about ${back} minutes` : " right now"}. Book one from a dispatch company and add them in Riders.`
            : null,
      };
    }

    // ----- Payment -----
    const total = nairaToKobo(order.totalAmount);
    const refundDue = nairaToKobo(order.refundDue);
    const refunded = nairaToKobo(order.refundedAmount);
    const discount = nairaToKobo(order.discountAmount);
    const rows: AdminOrderDetailDto["payment"]["rows"] = [
      { label: "Subtotal", value: nairaToKobo(order.subtotal), tone: "default" },
    ];
    if (discount)
      rows.push({ label: `Coupon ${order.promotion?.code ?? ""}`.trim(), value: -discount, tone: "success" });
    if (delivery) rows.push({ label: "Delivery", value: nairaToKobo(order.deliveryFee), tone: "default" });
    const paidLabel = payment
      ? payment.gateway === "rider"
        ? `Paid on delivery (${cardLabel(payment)})`
        : `Paid by ${cardLabel(payment)}`
      : order.paymentMethod === "pay_on_delivery"
        ? delivery
          ? "To collect on delivery"
          : "To pay at pickup"
        : "Total";
    rows.push({
      label: paidLabel,
      value: order.paymentMethod === "pay_on_delivery" && !payment ? total - refundDue : total,
      tone: "default",
    });
    const lighter = items.reduce((sum, item) => sum + (item.soldByWeight ? item.refund : 0), 0);
    const missing = items.reduce((sum, item) => sum + (item.unavailable ? item.lineTotal : 0), 0);
    if (refundDue > 0 && order.paymentMethod !== "pay_on_delivery") {
      rows.push({
        label: refunded >= refundDue ? "Refunded" : lighter && !missing ? "Weight refund due" : "Refund due",
        value: refundDue,
        tone: "success",
      });
    }
    let refundNote: string | null = null;
    if (refundDue > 0) {
      const parts: string[] = [];
      if (lighter) parts.push(`${formatNaira(lighter)} lighter`);
      if (missing) parts.push(`${formatNaira(missing)} unavailable`);
      const coupon =
        discount && order.promotion?.discountType === "percentage" && order.promotion.appliesTo !== "delivery_fee"
          ? `, less the ${Number(order.promotion.discountValue)}% coupon on that amount`
          : "";
      const to = online ? cardLabel(online) : null;
      refundNote =
        order.paymentMethod === "pay_on_delivery"
          ? `${parts.join(", ")}${coupon}. Taken off what the rider collects.`
          : order.refundStatus === "sent"
            ? `${parts.join(", ")}${coupon}. Refunded to ${to}.`
            : order.refundStatus === "pending_approval"
              ? `${parts.join(", ")}${coupon}. Waiting for the main admin to approve the refund.`
              : `${parts.join(", ")}${coupon}. Refunded to ${to ?? "the customer"} when the order is packed.`;
    }
    const isRefunded = payment?.status === "refunded";
    const stateLabel = isRefunded
      ? "Refunded"
      : payment
        ? "Paid"
        : order.paymentMethod === "pay_on_delivery"
          ? order.status === "cancelled"
            ? "Not collected"
            : "Due on delivery"
          : order.status === "cancelled"
            ? "Not paid"
            : "Awaiting payment";

    // ----- Cancel -----
    const cancellable =
      ["pending_payment", "paid", "confirmed", "packed", "ready_for_pickup"].includes(order.status) ||
      (order.status === "dispatched" && Boolean(d?.failedAt));
    const keepDelivery = Boolean(d?.pickedUpAt);
    const refundAmount =
      online && !isRefunded ? total - refunded - (keepDelivery ? nairaToKobo(order.deliveryFee) : 0) : 0;

    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      statusLabel: badge.label,
      statusTone: badge.tone,
      subtitle: `Placed ${sameLagosDay(order.createdAt, now) ? "today" : dayLabel(order.createdAt, now)} at ${clock(order.createdAt)} · ${delivery ? "Delivery" : "Pickup"} · ${order.branch.name} branch`,
      fulfillmentType: order.fulfillmentType,
      branchName: order.branch.name,
      steps,
      next,
      items,
      pickedCount: picked,
      itemTotal: items.length,
      activity,
      customer: {
        id: order.user.id,
        name: order.user.fullName,
        phone: order.user.phone,
        email: order.user.email,
        ordersLabel,
      },
      delivery:
        delivery && order.address
          ? {
              address: `${order.address.label ?? order.address.name ?? "Address"}: ${[order.address.line1, order.address.area, order.address.city].filter(Boolean).join(", ")}.${order.address.landmark ? ` ${order.address.landmark.replace(/\.?$/, ".")}` : ""}`,
              distance: order.deliveryDistanceKm
                ? `${Number(order.deliveryDistanceKm)}km from ${order.branch.name} branch · fee ${formatNaira(nairaToKobo(order.deliveryFee))}`
                : null,
              note: order.note ? `Note: "${order.note}"` : null,
            }
          : null,
      pickup: delivery ? null : { branch: `${order.branch.name} branch, ${order.branch.address}` },
      rider,
      payment: {
        stateLabel,
        stateTone: isRefunded ? "neutral" : payment ? "success" : order.status === "cancelled" ? "neutral" : "warning",
        rows,
        refundDue,
        refundNote,
        refundStatus: order.refundStatus,
        canApproveRefund:
          staff.isMain &&
          refundDue > refunded &&
          (order.refundStatus === "pending_approval" || order.refundStatus === "failed"),
      },
      canCancel: cancellable,
      cancel: cancellable
        ? {
            refundTo:
              online && !isRefunded ? (cardLabel(online)?.replace(/^(\w+) (\d{4})$/, "$1 ending $2") ?? null) : null,
            refundAmount,
            totalPaid: online ? total : 0,
            note: !online
              ? order.paymentMethod === "pay_on_delivery"
                ? "Nothing was paid yet, so there's nothing to refund."
                : "Nothing was paid yet, so there's nothing to refund."
              : keepDelivery
                ? "Refund of the items only, because the rider has already picked it up. Card refunds usually show within 3 to 5 working days."
                : "Full refund, including delivery, because the rider has not picked it up yet. Card refunds usually show within 3 to 5 working days.",
          }
        : null,
    };
  }

  /** Dispatch riders for the order's Rider card: free ones near the branch first. */
  async riderOptions(
    branchId: string,
    now = new Date(),
  ): Promise<{ riders: AdminRiderOption[]; backInMinutes: number | null }> {
    const all = await this.db.select().from(riders).where(eq(riders.isActive, true)).orderBy(asc(riders.fullName));
    const today = lagosStartOfDay(now);
    const done = await this.db
      .select({ riderId: deliveries.riderId, n: count() })
      .from(deliveries)
      .where(and(eq(deliveries.status, "delivered"), gte(deliveries.deliveredAt, today)))
      .groupBy(deliveries.riderId);
    const active = await this.db
      .select({ riderId: deliveries.riderId, pickedUpAt: deliveries.pickedUpAt, km: orders.deliveryDistanceKm })
      .from(deliveries)
      .innerJoin(orders, eq(orders.id, deliveries.orderId))
      .where(and(inArray(deliveries.status, ["picked_up", "en_route"]), eq(orders.status, "dispatched")));
    const doneBy = new Map(done.map((row) => [row.riderId, row.n]));
    let backInMinutes: number | null = null;
    const list = all
      .map((r): AdminRiderOption & { order: number } => {
        const base = {
          id: r.id,
          name: r.fullName,
          phone: r.phone,
          provider: r.provider,
          feePerDelivery: r.feePerDelivery ? nairaToKobo(r.feePerDelivery) : null,
        };
        if (!r.isAvailable) return { ...base, statusLabel: "Not taking orders", selectable: false, order: 3 };
        const busy = active.find((row) => row.riderId === r.id);
        if (busy) {
          // A round trip: there and back from the distance, less time already on the road.
          const trip = Math.round(2 * (8 + 4 * Number(busy.km ?? 4)));
          const gone = busy.pickedUpAt ? Math.floor((now.getTime() - busy.pickedUpAt.getTime()) / 60_000) : 0;
          const back = Math.max(5, Math.round((trip - gone) / 5) * 5);
          backInMinutes = backInMinutes === null ? back : Math.min(backInMinutes, back);
          return { ...base, statusLabel: `On a delivery, back in about ${back} min`, selectable: true, order: 2 };
        }
        const deliveredToday = doneBy.get(r.id) ?? 0;
        return {
          ...base,
          statusLabel: `Available · ${deliveredToday} today`,
          selectable: true,
          order: r.branchId === branchId ? 0 : 1,
        };
      })
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
      .map(({ order: _o, ...option }) => option);
    return { riders: list, backInMinutes };
  }

  /** Address and promotion lookups used by other admin pages. */
  promotionCode(id: string | null) {
    return id
      ? this.db.select({ code: promotions.code }).from(promotions).where(eq(promotions.id, id))
      : Promise.resolve([]);
  }

  async addressFor(orderId: string) {
    const [row] = await this.db
      .select({ address: addresses })
      .from(orders)
      .innerJoin(addresses, eq(addresses.id, orders.addressId))
      .where(eq(orders.id, orderId));
    return row?.address ?? null;
  }

  async productNames(variantIds: string[]) {
    if (!variantIds.length) return [];
    return this.db
      .select({ id: productVariants.id, name: products.name })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(inArray(productVariants.id, variantIds));
  }
}
