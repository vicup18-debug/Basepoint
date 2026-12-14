/**
 * All money in the platform is handled as integer kobo (₦1 = 100 kobo).
 * The database stores NUMERIC(12,2) naira; the API converts at the edge,
 * so every calculation here is exact integer arithmetic.
 */
export type Kobo = number;

export const KOBO_PER_NAIRA = 100;

export function nairaToKobo(naira: number | string): Kobo {
  const value = typeof naira === "string" ? Number(naira) : naira;
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid naira amount: ${naira}`);
  }
  return Math.round(value * KOBO_PER_NAIRA);
}

export function koboToNaira(kobo: Kobo): number {
  return kobo / KOBO_PER_NAIRA;
}

const nairaFormatter = new Intl.NumberFormat("en-NG", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/**
 * Formats kobo as the design shows prices: "₦20,280". Kobo only appear when
 * non-zero ("₦1,250.50"). Negative amounts use a true minus sign, as in
 * the design's discount rows ("−₦2,028").
 */
export function formatNaira(kobo: Kobo): string {
  const sign = kobo < 0 ? "−" : "";
  return `${sign}₦${nairaFormatter.format(Math.abs(kobo) / KOBO_PER_NAIRA)}`;
}

/** Whole-number discount shown on offer badges, e.g. ₦3,240 from ₦3,600 is 10. */
export function discountPercent(price: Kobo, compareAtPrice: Kobo | null | undefined): number | null {
  if (!compareAtPrice || compareAtPrice <= price) return null;
  return Math.round(((compareAtPrice - price) / compareAtPrice) * 100);
}
