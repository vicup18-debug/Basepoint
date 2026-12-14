import {
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { eq, inArray } from "drizzle-orm";
import { koboToNaira, nairaToKobo, type QuoteDto, type QuoteShopDto } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import {
  branches,
  nextOrderNumberSql,
  orderItems,
  orderStatusEvents,
  orders,
  productVariants,
  products,
  subOrders,
  vendors,
} from "../db/schema";
import { assetUrl } from "../common/assets";
import { reserveVendorStock } from "../common/marketplace-stock";
import { HOUSE_VENDOR_SLUG, sellingVendorIds } from "../common/sellable";
import { SettingsService } from "../settings/settings.service";
import { commissionResolver } from "../vendor/commission";
import { readMarketplaceConfig } from "../vendor/marketplace.service";
import type { CreateOrderInput, QuoteInput } from "./checkout.schemas";

export type MarketplaceQuote = QuoteDto & { promotionId: string | null };

export const MIXED_CART_MESSAGE =
  "Marketplace items and Sidi & Sons groceries are ordered separately for now. Check out one, then the other.";
export const NO_COUPONS_MESSAGE = "Coupons can't be used on marketplace items yet.";

/** A cart line with what the order needs to know about where it comes from. */
interface PricedLine {
  variantId: string;
  vendorId: string;
  vendorName: string;
  categoryId: string;
  name: string;
  unitLabel: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  available: boolean;
}

/**
 * Checkout for vendors' products. One payment, but the order splits into one sub-order per shop:
 * each shop's parcel has its own delivery fee, commission and status, and the shop's stock is
 * held for the shopper from checkout until the order is paid, cancelled or expires.
 * The store's own groceries keep using CheckoutService's branch-based flow.
 */
@Injectable()
export class MarketplaceCheckoutService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly settings: SettingsService,
  ) {}

  /** Which flow a cart belongs to. A cart can't hold both kinds yet. */
  async cartKind(db: DbOrTx, variantIds: string[]): Promise<"store" | "marketplace" | "mixed"> {
    const rows = await db
      .select({ slug: vendors.slug })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .leftJoin(vendors, eq(vendors.id, products.vendorId))
      .where(inArray(productVariants.id, [...new Set(variantIds)]));
    const vendorLines = rows.filter((row) => row.slug && row.slug !== HOUSE_VENDOR_SLUG).length;
    if (vendorLines === 0) return "store";
    return vendorLines === rows.length ? "marketplace" : "mixed";
  }

  async quote(input: QuoteInput, db: DbOrTx = this.db): Promise<MarketplaceQuote> {
    return (await this.price(input, db)).quote;
  }

  private async price(input: QuoteInput, db: DbOrTx): Promise<{ quote: MarketplaceQuote; lines: PricedLine[] }> {
    if (input.fulfillmentType !== "delivery") {
      throw new UnprocessableEntityException("Marketplace items are delivered to you. Choose delivery.");
    }
    const [store, config] = await Promise.all([this.settings.get(db), readMarketplaceConfig(db)]);
    const city = input.address?.city;
    if (city && city.toLowerCase() !== store.deliveryCity.toLowerCase()) {
      throw new UnprocessableEntityException({
        message: `We deliver marketplace orders only within ${store.deliveryCity} for now.`,
        code: "outside_delivery_area",
        city,
      });
    }
    const [hub] = await db.select().from(branches).where(eq(branches.isMarketplace, true));
    if (!hub) throw new InternalServerErrorException("The marketplace isn't set up yet.");

    const variants = await db.query.productVariants.findMany({
      where: inArray(productVariants.id, [...new Set(input.lines.map((line) => line.variantId))]),
      with: {
        product: {
          columns: {
            name: true,
            imageUrl: true,
            isActive: true,
            vendorId: true,
            moderationStatus: true,
            categoryId: true,
          },
          with: { vendor: { columns: { id: true, name: true, city: true } } },
        },
        vendorStock: { columns: { quantityAvailable: true } },
      },
    });
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    const selling = await sellingVendorIds(
      db,
      variants.map((variant) => variant.product.vendorId),
    );
    // The same item can appear on several lines: stock must cover all of them together.
    const wanted = new Map<string, number>();
    for (const line of input.lines) wanted.set(line.variantId, (wanted.get(line.variantId) ?? 0) + line.quantity);

    const lines: PricedLine[] = input.lines.map((line) => {
      const variant = byId.get(line.variantId);
      if (!variant) throw new NotFoundException(`Item ${line.variantId} not found`);
      const vendor = variant.product.vendor;
      const unitPrice = nairaToKobo(variant.price);
      // Only shops in the delivery city can be delivered to; with no address yet, that's checked at checkout.
      const reachable = !city || (vendor?.city ?? "").toLowerCase() === store.deliveryCity.toLowerCase();
      return {
        variantId: variant.id,
        vendorId: vendor?.id ?? "",
        vendorName: vendor?.name ?? "",
        categoryId: variant.product.categoryId,
        name: variant.product.name,
        unitLabel: variant.variantName,
        imageUrl: assetUrl(variant.product.imageUrl),
        quantity: line.quantity,
        unitPrice,
        lineTotal: unitPrice * line.quantity,
        available:
          Boolean(vendor) &&
          variant.isActive &&
          variant.product.isActive &&
          variant.product.moderationStatus === "approved" &&
          selling.has(vendor!.id) &&
          reachable &&
          (variant.vendorStock?.quantityAvailable ?? 0) >= (wanted.get(variant.id) ?? line.quantity),
      };
    });

    const shopMap = new Map<string, QuoteShopDto>();
    for (const line of lines) {
      const shop = shopMap.get(line.vendorId) ?? {
        vendorId: line.vendorId,
        name: line.vendorName,
        variantIds: [],
        subtotal: 0,
        // One parcel per shop: the dispatch companies are paid out of this.
        deliveryFee: config.deliveryFeeKobo,
      };
      shop.variantIds.push(line.variantId);
      shop.subtotal += line.lineTotal;
      shopMap.set(line.vendorId, shop);
    }
    const shops = [...shopMap.values()].sort((a, b) => a.name.localeCompare(b.name));
    const subtotal = shops.reduce((sum, shop) => sum + shop.subtotal, 0);
    const deliveryFee = shops.reduce((sum, shop) => sum + shop.deliveryFee, 0);

    const quote: MarketplaceQuote = {
      branchId: hub.id,
      branchName: hub.publicName ?? hub.name,
      afterHours: null,
      // Vendors are paid out of what the shopper pays, so cash on delivery is not offered.
      payOnDeliveryAvailable: false,
      paymentMethods: {
        card: store.payments.card,
        bankTransfer: store.payments.bankTransfer,
        mobileMoney: store.payments.mobileMoney,
        payOnDelivery: false,
      },
      lines: lines.map(({ vendorId: _v, vendorName: _n, categoryId: _c, ...line }) => line),
      shops,
      subtotal,
      discount: 0,
      deliveryFee,
      total: subtotal + deliveryFee,
      distanceKm: null,
      coupon: null,
      couponError: input.couponCode ? "not_on_marketplace" : null,
      promotionId: null,
    };
    return { quote, lines };
  }

  /**
   * Creates the order, one sub-order per shop, and holds the shops' stock. Runs inside the
   * checkout transaction: if any item is short, nothing is kept.
   */
  async place(
    tx: DbOrTx,
    args: { input: CreateOrderInput; userId: string; addressId: string | null; destination: QuoteInput["address"] },
  ) {
    const { input, userId, addressId, destination } = args;
    // Priced again here: the browser's figures are never trusted.
    const { quote, lines } = await this.price({ ...input, address: destination }, tx);
    const unavailable = quote.lines.filter((line) => !line.available);
    if (unavailable.length > 0) {
      throw new ConflictException({
        message: "Some items are no longer available in the quantity requested.",
        variantIds: unavailable.map((line) => line.variantId),
      });
    }
    if (input.couponCode) throw new UnprocessableEntityException(NO_COUPONS_MESSAGE);
    const methodOn = {
      card: quote.paymentMethods.card,
      bank_transfer: quote.paymentMethods.bankTransfer,
      mobile_money: quote.paymentMethods.mobileMoney,
      pay_on_delivery: false,
    };
    if (!methodOn[input.paymentMethod]) {
      throw new UnprocessableEntityException(
        input.paymentMethod === "pay_on_delivery"
          ? "Pay on delivery isn't available for marketplace items. Pay online instead."
          : "That payment method isn't available for this order. Choose another.",
      );
    }

    const [order] = await tx
      .insert(orders)
      .values({
        orderNumber: nextOrderNumberSql,
        userId,
        branchId: quote.branchId,
        addressId,
        fulfillmentType: "delivery",
        note: input.note,
        paymentMethod: input.paymentMethod,
        subtotal: koboToNaira(quote.subtotal).toFixed(2),
        discountAmount: "0.00",
        deliveryFee: koboToNaira(quote.deliveryFee).toFixed(2),
        totalAmount: koboToNaira(quote.total).toFixed(2),
        isMarketplace: true,
      })
      .returning();
    if (!order) throw new ConflictException("Could not create the order, please try again.");

    // One sub-order per shop, with the commission fixed now so a later rate change can't touch it.
    const subOrderIdByVendor = new Map<string, string>();
    for (const [index, shop] of (quote.shops ?? []).entries()) {
      const rateFor = await commissionResolver(tx, shop.vendorId);
      const shopLines = lines.filter((line) => line.vendorId === shop.vendorId);
      const commission = shopLines.reduce(
        (sum, line) => sum + Math.round((line.lineTotal * rateFor(line.categoryId)) / 10_000),
        0,
      );
      const [subOrder] = await tx
        .insert(subOrders)
        .values({
          orderId: order.id,
          vendorId: shop.vendorId,
          subOrderNumber: `${order.orderNumber}-${index + 1}`,
          status: "pending_payment",
          deliveryMode: "platform_logistics",
          subtotal: koboToNaira(shop.subtotal).toFixed(2),
          deliveryFee: koboToNaira(shop.deliveryFee).toFixed(2),
          // The blended rate across the shop's items (they can be in categories with different rates).
          commissionRateBps: shop.subtotal > 0 ? Math.round((commission * 10_000) / shop.subtotal) : 0,
          commissionAmount: koboToNaira(commission).toFixed(2),
          vendorNet: koboToNaira(shop.subtotal - commission).toFixed(2),
          stockReserved: true,
        })
        .returning({ id: subOrders.id });
      subOrderIdByVendor.set(shop.vendorId, subOrder!.id);
    }

    await tx.insert(orderItems).values(
      lines.map((line, position) => ({
        orderId: order.id,
        subOrderId: subOrderIdByVendor.get(line.vendorId),
        position,
        productVariantId: line.variantId,
        productNameSnapshot: line.name,
        quantity: line.quantity,
        unitPrice: koboToNaira(line.unitPrice).toFixed(2),
        lineTotal: koboToNaira(line.lineTotal).toFixed(2),
      })),
    );

    // Hold the stock now. If someone else took the last one a moment ago, this fails and the order is not kept.
    const short = await reserveVendorStock(
      tx,
      lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity })),
    );
    if (short.length > 0) {
      throw new ConflictException({
        message: "Some items are no longer available in the quantity requested.",
        variantIds: short,
      });
    }
    await tx.insert(orderStatusEvents).values({ orderId: order.id, status: "pending_payment" });
    return { order, total: quote.total };
  }
}
