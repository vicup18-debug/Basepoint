import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import {
  computeTotals,
  deliveryFeeForDistance,
  isDeliverable,
  koboToNaira,
  nairaToKobo,
  normalisePhone,
  type CouponDto,
  type CouponRule,
  type LatLng,
  type OrderDto,
  type QuoteDto,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import {
  addresses,
  branches,
  categories,
  deliveries,
  inventory,
  nextOrderNumberSql,
  orderItems,
  orderStatusEvents,
  orders,
  productVariants,
  promotions,
  users,
} from "../db/schema";
import { sellingVendorIds } from "../common/sellable";
import { CatalogService } from "../catalog/catalog.service";
import { PaymentsService } from "../payments/payments.service";
import { assetUrl } from "../common/assets";
import { NotificationsService } from "../notifications/notifications.service";
import type { SessionUser } from "../auth/session";
import { SettingsService } from "../settings/settings.service";
import { areaCentre, DELIVERY_AREAS } from "./areas";
import { hoursFor, isOpen, kmFrom, nextOpening, pickupBranches } from "./branches";
import type { CreateOrderInput, QuoteInput } from "./checkout.schemas";
import { MarketplaceCheckoutService, MIXED_CART_MESSAGE } from "./marketplace-checkout.service";

const COUPON_ERRORS: Record<string, string> = {
  not_found: "That code doesn't exist.",
  inactive: "That code is no longer active.",
  not_started: "That code isn't active yet.",
  expired: "That code has expired.",
  used_up: "That code has reached its usage limit.",
  first_order_only: "That code is for your first order only.",
  below_minimum: "Your order is below this code's minimum.",
  used_by_you: "You've already used this code.",
  not_at_branch: "That code isn't valid at this branch.",
  no_eligible_items: "None of the items in your cart are covered by this code.",
  not_on_marketplace: "Coupons can't be used on marketplace items yet.",
};

/** Raised when a delivery address is outside the delivery area; the checkout offers pickup instead. */
export class OutsideDeliveryArea extends UnprocessableEntityException {
  constructor(city: string | undefined, deliveryCity: string) {
    super({
      message: city
        ? `We do not deliver to ${city} yet. Delivery is only within ${deliveryCity} for now. You can still order and pick up from a Sidi & Sons branch.`
        : "This address is outside our delivery area. Choose pickup instead.",
      code: "outside_delivery_area",
      city: city ?? null,
    });
  }
}

export function couponErrorMessage(code: string): string {
  return COUPON_ERRORS[code] ?? "That code can't be used on this order.";
}

type QuoteResult = QuoteDto & { promotionId: string | null };

@Injectable()
export class CheckoutService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly catalog: CatalogService,
    private readonly payments: PaymentsService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
    private readonly marketplace: MarketplaceCheckoutService,
  ) {}

  listAreas(): { city: string; areas: string[] }[] {
    return Object.entries(DELIVERY_AREAS).map(([city, areas]) => ({ city, areas: Object.keys(areas).sort() }));
  }

  /** Looks a code up and checks the rules that don't depend on the basket. */
  async findCoupon(
    code: string,
    shopperId?: string | null,
    db: DbOrTx = this.db,
  ): Promise<{ coupon: CouponDto; id: string; branchIds: string[] | null } | { error: string }> {
    const [promotion] = await db.select().from(promotions).where(eq(promotions.code, code.toUpperCase()));
    if (!promotion) return { error: "not_found" };
    const now = new Date();
    if (!promotion.isActive) return { error: "inactive" };
    if (promotion.startsAt && promotion.startsAt > now) return { error: "not_started" };
    if (promotion.expiresAt && promotion.expiresAt < now) return { error: "expired" };
    if (promotion.maxUses !== null && promotion.timesUsed >= promotion.maxUses) return { error: "used_up" };
    if (promotion.usesPerCustomer !== null && shopperId) {
      const used = await db
        .select({ id: orders.id })
        .from(orders)
        .where(
          and(
            eq(orders.userId, shopperId),
            eq(orders.promotionId, promotion.id),
            notInArray(orders.status, ["cancelled", "failed", "pending_payment"]),
          ),
        );
      if (used.length >= promotion.usesPerCustomer) return { error: "used_by_you" };
    }
    if (promotion.firstOrderOnly && shopperId) {
      const previous = await db
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.userId, shopperId), notInArray(orders.status, ["cancelled", "failed", "pending_payment"])))
        .limit(1);
      if (previous.length > 0) return { error: "first_order_only" };
    }
    let categorySlugs: string[] | null = null;
    if (promotion.appliesTo === "categories" && promotion.categoryIds?.length) {
      // The chosen categories and everything under them (sub-categories, their leaves).
      const all = await db
        .select({ id: categories.id, slug: categories.slug, parentId: categories.parentId })
        .from(categories);
      const included = new Set(promotion.categoryIds);
      let grew = true;
      while (grew) {
        grew = false;
        for (const row of all) {
          if (row.parentId && included.has(row.parentId) && !included.has(row.id)) {
            included.add(row.id);
            grew = true;
          }
        }
      }
      categorySlugs = all.filter((row) => included.has(row.id)).map((row) => row.slug);
    }
    return {
      id: promotion.id,
      branchIds: promotion.branchIds ?? null,
      coupon: {
        code: promotion.code,
        description: promotion.description,
        discountType: promotion.discountType,
        discountValue:
          promotion.discountType === "percentage"
            ? Number(promotion.discountValue)
            : nairaToKobo(promotion.discountValue),
        minOrderValue: nairaToKobo(promotion.minOrderValue),
        appliesTo: promotion.appliesTo as CouponDto["appliesTo"],
        categorySlugs,
      },
    };
  }

  async quote(input: QuoteInput, shopperId?: string | null, db: DbOrTx = this.db): Promise<QuoteResult> {
    // Vendors' products take their own path: the order splits into one parcel per shop.
    const cart = await this.marketplace.cartKind(
      db,
      input.lines.map((line) => line.variantId),
    );
    if (cart === "mixed") throw new UnprocessableEntityException({ message: MIXED_CART_MESSAGE, code: "mixed_cart" });
    if (cart === "marketplace") return this.marketplace.quote(input, db);

    const settings = await this.settings.get(db);
    const now = new Date();
    const online = (await db.select().from(branches).where(eq(branches.isActive, true))).filter((b) => b.isOnline);

    let branch: (typeof online)[number] | undefined;
    let km: number | null = null;
    let deliveryFee = 0;
    if (input.fulfillmentType === "delivery") {
      // Orders go to the branch nearest the shopper, among those that deliver (Settings > Branches).
      const city = input.address?.city;
      if (city && city !== settings.deliveryCity) throw new OutsideDeliveryArea(city, settings.deliveryCity);
      const delivering = online.filter(
        (b) => b.offersDelivery && b.city === settings.deliveryCity && !settings.pickupOnlyCities.includes(b.city),
      );
      const destination: LatLng | null = !input.address
        ? null
        : input.address.latitude !== undefined && input.address.longitude !== undefined
          ? { latitude: input.address.latitude, longitude: input.address.longitude }
          : areaCentre(input.address.city, input.address.area);
      const ranked = delivering
        .map((b) => ({ branch: b, km: kmFrom(b, destination) }))
        .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
      // The nearest branch that has everything in stock; the nearest one if none does.
      const stock = await db
        .select({
          branchId: inventory.branchId,
          variantId: inventory.productVariantId,
          quantity: inventory.quantityAvailable,
        })
        .from(inventory)
        .where(
          inArray(
            inventory.productVariantId,
            input.lines.map((line) => line.variantId),
          ),
        );
      const hasAll = (branchId: string) =>
        input.lines.every(
          (line) =>
            (stock.find((row) => row.branchId === branchId && row.variantId === line.variantId)?.quantity ?? 0) >=
            line.quantity,
        );
      const chosen =
        ranked.find((row) => hasAll(row.branch.id) && (row.km === null || isDeliverable(row.km))) ?? ranked[0];
      branch = chosen?.branch;
      km = chosen?.km ?? null;
      if (!branch) throw new UnprocessableEntityException("Delivery isn't available right now. Choose pickup.");
      if (km !== null) {
        if (!isDeliverable(km)) throw new OutsideDeliveryArea(undefined, settings.deliveryCity);
        deliveryFee = deliveryFeeForDistance(km, settings.deliveryFee);
      }
    } else {
      const pickup = online.filter((b) => b.offersPickup);
      branch = input.branchId ? pickup.find((b) => b.id === input.branchId) : pickup[0];
      if (!branch) throw new UnprocessableEntityException("That branch doesn't offer pickup. Choose another one.");
    }

    const hours = hoursFor(branch, settings);
    const open = isOpen(hours, now);
    if (!open && !settings.hours.acceptAfterClosing) {
      throw new UnprocessableEntityException(
        `We are closed now. Orders open again at ${nextOpening(hours, now).opensAt}.`,
      );
    }

    const variantIds = input.lines.map((line) => line.variantId);
    const variants = await db.query.productVariants.findMany({
      where: inArray(productVariants.id, variantIds),
      with: {
        product: {
          columns: {
            name: true,
            imageUrl: true,
            isActive: true,
            allowPayOnDelivery: true,
            vendorId: true,
            moderationStatus: true,
          },
          with: { category: { columns: { slug: true } } },
        },
        inventory: { where: eq(inventory.branchId, branch.id), columns: { quantityAvailable: true } },
      },
    });
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    const liveVendors = await sellingVendorIds(
      db,
      variants.map((variant) => variant.product.vendorId),
    );

    const lines = input.lines.map((line) => {
      const variant = byId.get(line.variantId);
      if (!variant) throw new NotFoundException(`Item ${line.variantId} not found`);
      const unitPrice = nairaToKobo(variant.price);
      const stock = variant.inventory[0]?.quantityAvailable ?? 0;
      return {
        variantId: variant.id,
        name: variant.product.name,
        unitLabel: variant.variantName,
        imageUrl: assetUrl(variant.product.imageUrl),
        quantity: line.quantity,
        unitPrice,
        lineTotal: unitPrice * line.quantity,
        // A vendor's product is only for sale while the product is approved and the shop is approved.
        available:
          variant.isActive &&
          variant.product.isActive &&
          (!variant.product.vendorId ||
            (variant.product.moderationStatus === "approved" && liveVendors.has(variant.product.vendorId))) &&
          stock >= line.quantity,
        categorySlug: variant.product.category.slug,
        payOnDelivery: variant.product.allowPayOnDelivery,
      };
    });

    let coupon: CouponDto | null = null;
    let promotionId: string | null = null;
    let couponError: string | null = null;
    if (input.couponCode) {
      const found = await this.findCoupon(input.couponCode, shopperId, db);
      if ("error" in found) couponError = found.error;
      else if (found.branchIds && !found.branchIds.includes(branch.id)) couponError = "not_at_branch";
      else {
        coupon = found.coupon;
        promotionId = found.id;
      }
    }

    const rule: CouponRule | null = coupon
      ? {
          code: coupon.code,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          minOrderValue: coupon.minOrderValue,
          appliesTo: coupon.appliesTo,
          categorySlugs: coupon.categorySlugs,
        }
      : null;
    const totals = computeTotals({ lines, coupon: rule, deliveryFee });
    if (totals.couponError) {
      couponError = totals.couponError;
      coupon = null;
      promotionId = null;
    }

    const paymentMethods = {
      card: settings.payments.card,
      bankTransfer: settings.payments.bankTransfer,
      mobileMoney: settings.payments.mobileMoney,
      payOnDelivery: settings.payments.payOnDelivery,
    };
    return {
      branchId: branch.id,
      branchName: branch.name,
      afterHours: open ? null : nextOpening(hours, now),
      payOnDeliveryAvailable: paymentMethods.payOnDelivery && lines.every((line) => line.payOnDelivery),
      paymentMethods,
      lines: lines.map(({ categorySlug: _slug, payOnDelivery: _pod, ...line }) => line),
      subtotal: totals.subtotal,
      discount: totals.discount,
      deliveryFee: totals.deliveryFee,
      total: totals.total,
      distanceKm: km,
      coupon,
      couponError,
      promotionId,
    };
  }

  async createOrder(input: CreateOrderInput, signedIn: SessionUser | null): Promise<OrderDto> {
    const phone = normalisePhone(input.customer.phone);
    if (!phone) throw new UnprocessableEntityException("Enter a valid Nigerian phone number.");
    if (input.fulfillmentType === "delivery" && !input.address && !input.addressId) {
      throw new UnprocessableEntityException("Choose a delivery address.");
    }
    if (input.addressId && !signedIn) throw new UnprocessableEntityException("Sign in to use a saved address.");

    const placed = await this.db.transaction(async (tx) => {
      let user: typeof users.$inferSelect | undefined;
      if (signedIn) {
        user = signedIn;
        // Signed in with Google, no number yet: keep the checkout number on the account.
        if (!signedIn.phone) {
          const [taken] = await tx.select({ id: users.id }).from(users).where(eq(users.phone, phone));
          if (!taken) {
            [user] = await tx.update(users).set({ phone }).where(eq(users.id, signedIn.id)).returning();
          }
        }
      } else {
        // Guest checkout: the order belongs to the phone number. Signing in with that number
        // (an SMS code proves it's theirs) shows the order in their account.
        await tx
          .insert(users)
          .values({ phone, fullName: input.customer.fullName, email: input.customer.email })
          .onConflictDoNothing({ target: users.phone });
        [user] = await tx.select().from(users).where(eq(users.phone, phone));
      }
      if (!user) throw new ConflictException("Could not create your account, please try again.");

      let addressId: string | null = null;
      let destination: QuoteInput["address"];
      if (input.fulfillmentType === "delivery") {
        if (input.addressId) {
          const [saved] = await tx
            .select()
            .from(addresses)
            .where(and(eq(addresses.id, input.addressId), eq(addresses.userId, user.id), isNull(addresses.archivedAt)));
          if (!saved) throw new NotFoundException("Address not found");
          addressId = saved.id;
          destination = {
            area: saved.area ?? undefined,
            city: saved.city,
            latitude: saved.latitude ? Number(saved.latitude) : undefined,
            longitude: saved.longitude ? Number(saved.longitude) : undefined,
          };
        } else if (input.address) {
          const { isDefault, phone: recipientPhone, latitude, longitude, ...rest } = input.address;
          const userId = user.id;
          if (isDefault) await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, userId));
          const [created] = await tx
            .insert(addresses)
            .values({
              ...rest,
              userId: user.id,
              phone: normalisePhone(recipientPhone) ?? recipientPhone,
              latitude: latitude?.toFixed(6),
              longitude: longitude?.toFixed(6),
              isDefault: Boolean(isDefault),
            })
            .returning();
          addressId = created!.id;
          destination = input.address;
        }
      }

      const cart = await this.marketplace.cartKind(
        tx,
        input.lines.map((line) => line.variantId),
      );
      if (cart === "mixed") throw new UnprocessableEntityException({ message: MIXED_CART_MESSAGE, code: "mixed_cart" });
      if (cart === "marketplace") {
        const marketplaceOrder = await this.marketplace.place(tx, {
          input,
          userId: user.id,
          addressId,
          destination,
        });
        return { order: marketplaceOrder.order, user, total: marketplaceOrder.total };
      }

      // Price the order again on the server; the browser's figures are never trusted.
      const quote = await this.quote({ ...input, address: destination }, user.id, tx);
      const unavailable = quote.lines.filter((line) => !line.available);
      if (unavailable.length > 0) {
        throw new ConflictException({
          message: "Some items are no longer available in the quantity requested.",
          variantIds: unavailable.map((line) => line.variantId),
        });
      }
      if (input.couponCode && quote.couponError) {
        throw new UnprocessableEntityException(couponErrorMessage(quote.couponError));
      }
      const methodOn: Record<CreateOrderInput["paymentMethod"], boolean> = {
        card: quote.paymentMethods.card,
        bank_transfer: quote.paymentMethods.bankTransfer,
        mobile_money: quote.paymentMethods.mobileMoney,
        pay_on_delivery: quote.payOnDeliveryAvailable,
      };
      if (!methodOn[input.paymentMethod]) {
        throw new UnprocessableEntityException("That payment method isn't available for this order. Choose another.");
      }

      const [order] = await tx
        .insert(orders)
        .values({
          orderNumber: nextOrderNumberSql,
          userId: user.id,
          branchId: quote.branchId,
          addressId,
          fulfillmentType: input.fulfillmentType,
          deliveryDistanceKm: quote.distanceKm?.toFixed(1),
          note: input.note,
          paymentMethod: input.paymentMethod,
          subtotal: koboToNaira(quote.subtotal).toFixed(2),
          discountAmount: koboToNaira(quote.discount).toFixed(2),
          deliveryFee: koboToNaira(quote.deliveryFee).toFixed(2),
          totalAmount: koboToNaira(quote.total).toFixed(2),
          promotionId: quote.promotionId,
          placedAfterHours: quote.afterHours !== null,
        })
        .returning();
      if (!order) throw new ConflictException("Could not create the order, please try again.");

      await tx.insert(orderItems).values(
        quote.lines.map((line, position) => ({
          orderId: order.id,
          position,
          productVariantId: line.variantId,
          productNameSnapshot: line.name,
          quantity: line.quantity,
          unitPrice: koboToNaira(line.unitPrice).toFixed(2),
          lineTotal: koboToNaira(line.lineTotal).toFixed(2),
        })),
      );
      if (input.fulfillmentType === "delivery") {
        await tx.insert(deliveries).values({ orderId: order.id });
      }
      await tx.insert(orderStatusEvents).values({ orderId: order.id, status: "pending_payment" });
      if (input.paymentMethod === "pay_on_delivery") {
        // Nothing to pay online: the order goes straight to the branch; the rider collects at the door.
        await this.payments.accept(tx, order, "confirmed");
        return { order: { ...order, status: "confirmed" as const }, user, total: quote.total };
      }
      if (!this.payments.enabled) {
        // No payment step: tell the shopper the order is in. With Paystack on, they hear once it's paid.
        await this.notifications.queue(tx, { userId: user.id, orderId: order.id, event: "order_placed" });
      }

      return { order, user, total: quote.total };
    });

    // Opened after the order is committed, so a slow or failed Paystack call never
    // loses the order. Stock is taken and the coupon counted only once payment is
    // confirmed (PaymentsService.confirm), so abandoned payments don't hold stock.
    const { order, user, total } = placed;
    const payment =
      order.paymentMethod === "pay_on_delivery"
        ? { paymentUrl: null, paymentReference: null }
        : await this.payments.start({
            id: order.id,
            orderNumber: order.orderNumber,
            total,
            paymentMethod: order.paymentMethod,
            customerEmail: input.customer.email ?? user.email,
            customerPhone: phone,
          });
    return {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      fulfillmentType: order.fulfillmentType,
      total,
      createdAt: order.createdAt.toISOString(),
      ...payment,
    };
  }

  async pickupBranches(user: SessionUser | null, from: { addressId?: string; latitude?: number; longitude?: number }) {
    let origin: LatLng | null = null;
    if (from.latitude !== undefined && from.longitude !== undefined) {
      origin = { latitude: from.latitude, longitude: from.longitude };
    } else if (from.addressId && user) {
      const [address] = await this.db
        .select()
        .from(addresses)
        .where(and(eq(addresses.id, from.addressId), eq(addresses.userId, user.id)));
      if (address?.latitude && address.longitude) {
        origin = { latitude: Number(address.latitude), longitude: Number(address.longitude) };
      } else if (address) {
        origin = areaCentre(address.city, address.area ?? undefined);
      }
    } else if (user) {
      const [address] = await this.db
        .select()
        .from(addresses)
        .where(and(eq(addresses.userId, user.id), eq(addresses.isDefault, true)));
      if (address?.latitude && address.longitude) {
        origin = { latitude: Number(address.latitude), longitude: Number(address.longitude) };
      }
    }
    const rows = await this.db.select().from(branches).where(eq(branches.isActive, true));
    return pickupBranches(rows, origin, new Date(), await this.settings.get());
  }
}
