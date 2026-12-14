import type { Kobo } from "./money";

export type DiscountType = "percentage" | "fixed_amount" | "free_delivery";
/** What the discount comes off: the items, the delivery fee, or items in some categories only. */
export type CouponAppliesTo = "subtotal" | "delivery_fee" | "categories";

export interface CouponRule {
  code: string;
  discountType: DiscountType;
  /** Percent (e.g. 10) for percentage coupons, kobo for fixed-amount coupons. */
  discountValue: number;
  minOrderValue: Kobo;
  appliesTo?: CouponAppliesTo;
  /** appliesTo "categories": the category slugs (with their sub-categories) it covers. */
  categorySlugs?: string[] | null;
}

export interface PricedLine {
  unitPrice: Kobo;
  quantity: number;
  /** For category coupons. */
  categorySlug?: string;
}

export interface Totals {
  subtotal: Kobo;
  discount: Kobo;
  deliveryFee: Kobo;
  total: Kobo;
  /** Set when a coupon was supplied but could not be applied. */
  couponError: string | null;
}

export function lineTotal(line: PricedLine): Kobo {
  return line.unitPrice * line.quantity;
}

export function subtotalOf(lines: PricedLine[]): Kobo {
  return lines.reduce((sum, line) => sum + lineTotal(line), 0);
}

export function couponDiscount(
  subtotal: Kobo,
  coupon: CouponRule,
  options: { lines?: PricedLine[]; deliveryFee?: Kobo } = {},
): { discount: Kobo; error: string | null } {
  if (subtotal < coupon.minOrderValue) {
    return { discount: 0, error: "below_minimum" };
  }
  const deliveryFee = options.deliveryFee ?? 0;
  if (coupon.discountType === "free_delivery") return { discount: deliveryFee, error: null };
  if (coupon.appliesTo === "delivery_fee") {
    const raw =
      coupon.discountType === "percentage"
        ? Math.round((deliveryFee * coupon.discountValue) / 100)
        : coupon.discountValue;
    return { discount: Math.min(raw, deliveryFee), error: null };
  }
  let base = subtotal;
  if (coupon.appliesTo === "categories" && options.lines) {
    const slugs = new Set(coupon.categorySlugs ?? []);
    base = subtotalOf(options.lines.filter((line) => line.categorySlug && slugs.has(line.categorySlug)));
    if (base === 0) return { discount: 0, error: "no_eligible_items" };
  }
  const raw =
    coupon.discountType === "percentage" ? Math.round((base * coupon.discountValue) / 100) : coupon.discountValue;
  return { discount: Math.min(raw, base), error: null };
}

/**
 * The single source of truth for order maths. The storefront uses it to show
 * the cart and checkout summary; the API uses it again when it creates the
 * order, so the shopper is never charged a figure they did not see.
 */
export function computeTotals(input: { lines: PricedLine[]; coupon?: CouponRule | null; deliveryFee?: Kobo }): Totals {
  const subtotal = subtotalOf(input.lines);
  const deliveryFee = input.deliveryFee ?? 0;
  let discount = 0;
  let couponError: string | null = null;
  if (input.coupon) {
    const result = couponDiscount(subtotal, input.coupon, { lines: input.lines, deliveryFee });
    discount = result.discount;
    couponError = result.error;
  }
  return {
    subtotal,
    discount,
    deliveryFee,
    total: subtotal - discount + deliveryFee,
    couponError,
  };
}
