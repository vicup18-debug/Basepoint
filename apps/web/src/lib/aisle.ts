import type { ProductSort } from "@sidi/shared";
import type { ProductFilters } from "./api";

export const PAGE_SIZE = 15;

export const SORTS: { value: ProductSort; label: string }[] = [
  { value: "relevance", label: "Most relevant" },
  { value: "featured", label: "Most popular" },
  { value: "biggest_discount", label: "Biggest discount" },
  { value: "price_asc", label: "Price: low to high" },
  { value: "price_desc", label: "Price: high to low" },
];

export type PriceBand = "any" | "under-5000" | "5000-15000" | "over-15000";

/** Price filter bands, in kobo. */
export const PRICE_BANDS: { value: PriceBand; label: string; min?: number; max?: number }[] = [
  { value: "any", label: "Any price" },
  { value: "under-5000", label: "Under ₦5,000", max: 499_999 },
  { value: "5000-15000", label: "₦5,000 to ₦15,000", min: 500_000, max: 1_500_000 },
  { value: "over-15000", label: "Over ₦15,000", min: 1_500_001 },
];

export interface AisleBase {
  /** Fixed filters for this page: Deals pins deals=true, a category page pins its slug. */
  deals?: boolean;
  category?: string;
  q?: string;
  defaultSort: ProductSort;
}

type Params = { get(name: string): string | null };

/** Sort options for a page: "Most relevant" only makes sense with a search. */
export function sortsFor(base: AisleBase) {
  return base.q ? SORTS : SORTS.filter((option) => option.value !== "relevance");
}

/** Turns a page's fixed filters plus its URL (?sort, ?price, ?inStock, ?category, ?brand) into an API query. */
export function aisleFilters(base: AisleBase, params: Params, chipsNavigate: boolean): ProductFilters {
  const sort = (params.get("sort") as ProductSort | null) ?? base.defaultSort;
  const band = PRICE_BANDS.find((option) => option.value === (params.get("price") ?? "any"));
  const chipCategory = chipsNavigate ? undefined : (params.get("category") ?? undefined);
  const brand = params.get("brand");
  return {
    deals: base.deals,
    q: base.q,
    category: base.category,
    chip: chipCategory,
    brands: brand ? [brand] : undefined,
    sort,
    inStock: params.get("inStock") === "1",
    minPrice: band?.min,
    maxPrice: band?.max,
    limit: PAGE_SIZE,
  };
}

export function searchParamsGetter(searchParams: Record<string, string | string[] | undefined>): Params {
  return {
    get: (name) => {
      const value = searchParams[name];
      return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
    },
  };
}
