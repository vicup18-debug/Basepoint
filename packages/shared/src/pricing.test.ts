import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTotals, discountPercent, formatNaira, nairaToKobo, deliveryFeeForDistance } from "./index";

const naira = (n: number) => nairaToKobo(n);

// The order shown on the checkout screens in the Figma file.
const designCart = [
  { unitPrice: naira(3240), quantity: 2 }, // Green apples
  { unitPrice: naira(3500), quantity: 1 }, // Ceramic mug
  { unitPrice: naira(2500), quantity: 1 }, // Mixed vegetables
  { unitPrice: naira(7800), quantity: 1 }, // Vitamin D3 supplement
];

const SIDI10 = {
  code: "SIDI10",
  discountType: "percentage" as const,
  discountValue: 10,
  minOrderValue: naira(10_000),
};

test("checkout totals match the design", () => {
  const totals = computeTotals({ lines: designCart, coupon: SIDI10, deliveryFee: naira(1200) });
  assert.equal(formatNaira(totals.subtotal), "₦20,280");
  assert.equal(formatNaira(-totals.discount), "−₦2,028");
  assert.equal(formatNaira(totals.deliveryFee), "₦1,200");
  assert.equal(formatNaira(totals.total), "₦19,452");
});

test("cart estimated total (no delivery yet) matches the cart panel", () => {
  const totals = computeTotals({ lines: designCart, coupon: SIDI10 });
  assert.equal(formatNaira(totals.total), "₦18,252");
});

test("coupon below its minimum order is rejected, not applied", () => {
  const totals = computeTotals({ lines: [{ unitPrice: naira(3200), quantity: 1 }], coupon: SIDI10 });
  assert.equal(totals.discount, 0);
  assert.equal(totals.couponError, "below_minimum");
});

test("fixed-amount coupon never exceeds the subtotal", () => {
  const totals = computeTotals({
    lines: [{ unitPrice: naira(500), quantity: 1 }],
    coupon: { code: "X", discountType: "fixed_amount", discountValue: naira(1000), minOrderValue: 0 },
  });
  assert.equal(totals.total, 0);
});

test("offer badge percentages match the design", () => {
  assert.equal(discountPercent(naira(3240), naira(3600)), 10);
  assert.equal(discountPercent(naira(3570), naira(4200)), 15);
  assert.equal(discountPercent(naira(9200), naira(11500)), 20);
  assert.equal(discountPercent(naira(3200), null), null);
});

test("delivery at 4.2km costs ₦1,200, as in the design", () => {
  assert.equal(formatNaira(deliveryFeeForDistance(4.2)), "₦1,200");
  // Settings > Delivery and hours, "What shoppers pay"
  assert.equal(formatNaira(deliveryFeeForDistance(2)), "₦700");
  assert.equal(formatNaira(deliveryFeeForDistance(10)), "₦2,500");
  assert.equal(formatNaira(deliveryFeeForDistance(15)), "₦3,000");
});

test("delivery-fee, free-delivery and category coupons", () => {
  const lines = [
    { unitPrice: naira(10_000), quantity: 1, categorySlug: "electronics" },
    { unitPrice: naira(6_000), quantity: 1, categorySlug: "fresh-food" },
  ];
  const deliver500 = {
    code: "DELIVER500",
    discountType: "fixed_amount" as const,
    discountValue: naira(500),
    minOrderValue: naira(15_000),
    appliesTo: "delivery_fee" as const,
  };
  assert.equal(computeTotals({ lines, coupon: deliver500, deliveryFee: naira(1200) }).discount, naira(500));
  const free = { code: "FREE", discountType: "free_delivery" as const, discountValue: 0, minOrderValue: 0 };
  assert.equal(computeTotals({ lines, coupon: free, deliveryFee: naira(1200) }).total, naira(16_000));
  const xmas = {
    code: "XMAS15",
    discountType: "percentage" as const,
    discountValue: 15,
    minOrderValue: 0,
    appliesTo: "categories" as const,
    categorySlugs: ["electronics"],
  };
  assert.equal(computeTotals({ lines, coupon: xmas }).discount, naira(1_500));
});
