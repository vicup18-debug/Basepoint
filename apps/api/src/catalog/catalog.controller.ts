import { Controller, Get, Param, Query } from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { CurrentUser, type SessionUser } from "../auth/session";
import { CatalogService } from "./catalog.service";

const booleanFlag = z
  .enum(["true", "false", "1", "0"])
  .optional()
  .transform((value) => value === "true" || value === "1");

const idList = z
  .string()
  .optional()
  .transform((value) => (value ? value.split(",").filter(Boolean).slice(0, 100) : undefined))
  .pipe(z.array(z.string().uuid()).optional());

const productQuery = z.object({
  branchId: z.string().uuid().optional(),
  category: z.string().max(120).optional(),
  /** A category chip on Deals or search: narrows the list, but the chip counts still cover every category. */
  chip: z.string().max(120).optional(),
  deals: booleanFlag,
  inStock: booleanFlag,
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["relevance", "featured", "biggest_discount", "price_asc", "price_desc"]).optional(),
  limit: z.coerce.number().int().min(1).max(60).optional(),
  cursor: z.string().regex(/^\d+$/).optional(),
  /** Price range in kobo, for the Price filter chip. */
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  /** Comma-separated product ids, e.g. for Saved items. */
  ids: idList,
  /** Products to leave out, e.g. what's already in the cart ("You might also need"). */
  exclude: idList,
  /** Comma-separated brand names for the Brand filter. */
  brand: z
    .string()
    .max(500)
    .optional()
    .transform((value) =>
      value
        ? value
            .split(",")
            .map((brand) => brand.trim())
            .filter(Boolean)
        : undefined,
    ),
});

const branchQuery = z.object({ branchId: z.string().uuid().optional() });
const suggestQuery = z.object({ q: z.string().trim().max(100).default(""), branchId: z.string().uuid().optional() });

@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get("branches")
  branches() {
    return this.catalog.listBranches();
  }

  @Get("categories")
  categories() {
    return this.catalog.listCategories();
  }

  @Get("categories/menu")
  categoryMenu() {
    return this.catalog.categoryMenu();
  }

  @Get("categories/:slug")
  category(@Param("slug") slug: string) {
    return this.catalog.getCategory(slug);
  }

  @Get("products")
  products(@Query(new ZodPipe(productQuery)) query: z.infer<typeof productQuery>) {
    const { brand, ...rest } = query;
    return this.catalog.listProducts({ ...rest, brands: brand });
  }

  @Get("products/:slug")
  product(@Param("slug") slug: string, @Query(new ZodPipe(branchQuery)) query: z.infer<typeof branchQuery>) {
    return this.catalog.productDetail(slug, query.branchId);
  }

  @Get("search/suggest")
  suggest(@Query(new ZodPipe(suggestQuery)) query: z.infer<typeof suggestQuery>) {
    return this.catalog.suggest(query.q, query.branchId);
  }

  @Get("search/popular")
  popularSearches() {
    return this.catalog.popularSearches();
  }

  @Get("home")
  home(@Query(new ZodPipe(branchQuery)) query: z.infer<typeof branchQuery>, @CurrentUser() user: SessionUser | null) {
    return this.catalog.homeFeed({ branchId: query.branchId, shopperId: user?.id ?? null });
  }
}
