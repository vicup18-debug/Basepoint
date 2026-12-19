import { Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNotNull, isNull, notInArray, type SQL } from "drizzle-orm";
import {
  discountPercent,
  formatNaira,
  nairaToKobo,
  type BranchDto,
  type CategoryDto,
  type CategoryMenuDto,
  type FacetCount,
  type HomeCouponDto,
  type HomeFeedDto,
  type HomeSectionDto,
  type ProductDetailDto,
  type ProductDto,
  type ProductPage,
  type ProductSort,
  type SearchSuggestDto,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import {
  branches,
  categories,
  inventory,
  orderItems,
  orders,
  popularSearches,
  productImages,
  products,
  productVariants,
  promotions,
  searchLogs,
} from "../db/schema";
import { HOUSE_VENDOR_SLUG, sellableProduct } from "../common/sellable";
import { assetUrl } from "../common/assets";

export interface ProductQuery {
  branchId?: string;
  category?: string;
  chip?: string;
  deals?: boolean;
  inStock?: boolean;
  q?: string;
  sort?: ProductSort;
  limit?: number;
  cursor?: string;
  minPrice?: number;
  maxPrice?: number;
  ids?: string[];
  exclude?: string[];
  brands?: string[];
}

/** Top-level categories shoppers think of as food; "You might also like" keeps food with food. */
const FOOD_CATEGORIES = new Set(["fresh-food", "meat-and-fish", "drinks", "snacks-and-pantry"]);

/** Loads products with their category chain, active variants and stock at one branch. */
function loadProducts(db: DbOrTx, branchId: string, where?: SQL) {
  return db.query.products.findMany({
    where: and(sellableProduct, where),
    orderBy: [desc(products.popularity), asc(products.name)],
    with: {
      category: { with: { parent: { with: { parent: true } } } },
      // MARKETPLACE: who sells it (a vendor's stock is counted by shop, the store's own by branch).
      vendor: { columns: { id: true, slug: true, name: true } },
      variants: {
        where: eq(productVariants.isActive, true),
        orderBy: [desc(productVariants.isDefault), asc(productVariants.price)],
        with: {
          inventory: { where: eq(inventory.branchId, branchId), columns: { quantityAvailable: true } },
          vendorStock: { columns: { quantityAvailable: true } },
        },
      },
    },
  });
}

type ProductRow = Awaited<ReturnType<typeof loadProducts>>[number];

/**
 * How many are in stock. A vendor's product is stocked by its shop; the store's own products
 * (including the built-in house vendor's) by branch.
 */
function stockOf(
  product: { vendor: { slug: string } | null },
  variant: { inventory: { quantityAvailable: number }[]; vendorStock: { quantityAvailable: number } | null },
): number {
  if (product.vendor && product.vendor.slug !== HOUSE_VENDOR_SLUG) return variant.vendorStock?.quantityAvailable ?? 0;
  return variant.inventory[0]?.quantityAvailable ?? 0;
}
type CategoryRow = typeof categories.$inferSelect;

/** Category, group and top-level category of a product, whichever depth it sits at. */
function categoryChain(product: ProductRow): { top: CategoryRow; leaf: CategoryRow | null } {
  const leaf = product.category;
  const chain: CategoryRow[] = [leaf];
  if (leaf.parent) chain.push(leaf.parent);
  if (leaf.parent?.parent) chain.push(leaf.parent.parent);
  const top = chain[chain.length - 1]!;
  return { top, leaf: top.id === leaf.id ? null : leaf };
}

const words = (value: string) =>
  value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Name, brand and category names, all lower case: what search matches against. */
function searchText(product: ProductRow): string {
  const { top, leaf } = categoryChain(product);
  return [product.name, product.brand, top.name, leaf?.name].filter(Boolean).join(" ").toLowerCase();
}

/** Every word of the query must start a word in the product's text ("veg" finds "vegetables"). */
function matchesQuery(product: ProductRow, query: string): boolean {
  const haystack = words(searchText(product));
  return words(query).every((term) => haystack.some((word) => word.startsWith(term)));
}

function relevance(product: ProductRow, query: string): number {
  const name = product.name.toLowerCase();
  const q = query.toLowerCase().trim();
  if (name.startsWith(q)) return 3;
  if (words(name).some((word) => word.startsWith(q))) return 2;
  return 1;
}

@Injectable()
export class CatalogService {
  constructor(@InjectDb() private readonly db: Database) {}

  async listBranches(): Promise<BranchDto[]> {
    const rows = await this.db
      .select()
      .from(branches)
      .where(and(eq(branches.isActive, true), eq(branches.isOnline, true)))
      .orderBy(asc(branches.sortOrder), asc(branches.createdAt));
    return rows.map((branch) => ({
      id: branch.id,
      name: branch.name,
      city: branch.city,
      latitude: branch.latitude ? Number(branch.latitude) : null,
      longitude: branch.longitude ? Number(branch.longitude) : null,
    }));
  }

  /** Prices and stock come from the store deliveries leave from, unless a branch is chosen (pickup). */
  async resolveBranch(branchId?: string, db: DbOrTx = this.db) {
    const [branch] = await db
      .select()
      .from(branches)
      .where(
        branchId
          ? and(eq(branches.id, branchId), eq(branches.isActive, true))
          : and(eq(branches.isActive, true), eq(branches.isOnline, true)),
      )
      .orderBy(desc(branches.offersDelivery), asc(branches.sortOrder), asc(branches.createdAt))
      .limit(1);
    if (!branch) {
      throw new NotFoundException(
        branchId ? "Branch not found" : "No active branch. Run `pnpm db:seed` or create one.",
      );
    }
    return branch;
  }

  private async allCategories(): Promise<CategoryRow[]> {
    return this.db
      .select()
      .from(categories)
      .where(eq(categories.isActive, true))
      .orderBy(asc(categories.sortOrder), asc(categories.name));
  }

  /** The category and everything under it (groups and subcategories). */
  private async descendantIds(slug: string): Promise<string[] | null> {
    const all = await this.allCategories();
    const root = all.find((category) => category.slug === slug);
    if (!root) return null;
    const ids = [root.id];
    for (let i = 0; i < ids.length; i++) {
      for (const child of all) if (child.parentId === ids[i]) ids.push(child.id);
    }
    return ids;
  }

  async listCategories(): Promise<CategoryDto[]> {
    const all = await this.allCategories();
    return all.filter((category) => category.parentId === null).map((category) => toCategoryDto(category, null, []));
  }

  async getCategory(slug: string): Promise<CategoryDto> {
    const all = await this.allCategories();
    const category = all.find((row) => row.slug === slug);
    if (!category) throw new NotFoundException("Category not found");
    const byId = new Map(all.map((row) => [row.id, row]));
    let top = category;
    while (top.parentId && byId.get(top.parentId)) top = byId.get(top.parentId)!;

    // Chips on a category page: the top category's subcategories that have something on the
    // shelf. A subcategory page shows the same row, with itself selected.
    const groupIds = new Set(all.filter((row) => row.parentId === top.id).map((row) => row.id));
    const leaves = all.filter((row) => row.parentId && groupIds.has(row.parentId));
    const stocked = leaves.length
      ? await this.db
          .selectDistinct({ categoryId: products.categoryId })
          .from(products)
          .where(
            and(
              sellableProduct,
              inArray(
                products.categoryId,
                leaves.map((leaf) => leaf.id),
              ),
            ),
          )
      : [];
    const stockedIds = new Set(stocked.map((row) => row.categoryId));
    return toCategoryDto(
      category,
      top.id === category.id ? null : { slug: top.slug, name: top.name },
      leaves.filter((leaf) => stockedIds.has(leaf.id)).map((leaf) => ({ slug: leaf.slug, name: leaf.name })),
    );
  }

  /** The fly-out menus for the sidebar categories. */
  async categoryMenu(): Promise<CategoryMenuDto[]> {
    const all = await this.allCategories();
    return all
      .filter((category) => category.parentId === null)
      .map((top) => ({
        slug: top.slug,
        name: top.name,
        groups: all
          .filter((group) => group.parentId === top.id)
          .map((group) => ({
            name: group.name,
            items: all
              .filter((leaf) => leaf.parentId === group.id)
              .map((leaf) => ({ slug: leaf.slug, name: leaf.name })),
          })),
        promo:
          top.menuPromoTitle && top.menuPromoHref
            ? {
                title: top.menuPromoTitle,
                subtitle: top.menuPromoSubtitle ?? "",
                imageUrl: assetUrl(top.menuPromoImageUrl),
                href: top.menuPromoHref,
              }
            : null,
      }));
  }

  async listProducts(query: ProductQuery): Promise<ProductPage> {
    const branch = await this.resolveBranch(query.branchId);
    const filters: SQL[] = [];
    if (query.category) {
      const ids = await this.descendantIds(query.category);
      if (!ids) return { items: [], total: 0, nextCursor: null, facets: { categories: [], brands: [] } };
      filters.push(inArray(products.categoryId, ids));
    }
    if (query.ids) filters.push(inArray(products.id, query.ids));

    // A branch carries a few thousand items at most, so search, stock and discount filtering
    // and the sorts run in memory. Move to SQL or Meilisearch if that changes.
    let rows = await loadProducts(this.db, branch.id, filters.length ? and(...filters) : undefined);
    if (query.q) rows = rows.filter((row) => matchesQuery(row, query.q!));
    if (query.exclude?.length) rows = rows.filter((row) => !query.exclude!.includes(row.id));

    let items = rows.map(toProductDto).filter((p): p is ProductDto => p !== null);
    if (query.inStock) items = items.filter((p) => p.inStock);
    if (query.deals) items = items.filter((p) => discountPercent(p.price, p.compareAtPrice) !== null);
    if (query.minPrice !== undefined) items = items.filter((p) => p.price >= query.minPrice!);
    if (query.maxPrice !== undefined) items = items.filter((p) => p.price <= query.maxPrice!);

    // Category chips and the Brand menu count everything else that matches, so a chip
    // never leads to an empty page.
    const rowById = new Map(rows.map((row) => [row.id, row]));
    const categoryFacet = new Map<string, FacetWithSort>();
    for (const item of items) {
      const { top } = categoryChain(rowById.get(item.id)!);
      const facet = categoryFacet.get(top.slug) ?? { value: top.slug, label: top.name, count: 0, sort: top.sortOrder };
      facet.count += 1;
      categoryFacet.set(top.slug, facet);
    }
    if (query.chip) items = items.filter((item) => categoryChain(rowById.get(item.id)!).top.slug === query.chip);
    const brandFacet = new Map<string, FacetCount>();
    for (const item of items) {
      if (!item.brand) continue;
      const facet = brandFacet.get(item.brand) ?? { value: item.brand, label: item.brand, count: 0 };
      facet.count += 1;
      brandFacet.set(item.brand, facet);
    }
    if (query.brands?.length) items = items.filter((p) => p.brand !== null && query.brands!.includes(p.brand));

    const sort = query.sort ?? (query.q ? "relevance" : query.deals ? "biggest_discount" : "featured");
    items =
      sort === "relevance" && query.q
        ? [...items].sort(
            (a, b) =>
              relevance(rowById.get(b.id)!, query.q!) - relevance(rowById.get(a.id)!, query.q!) ||
              Number(b.inStock) - Number(a.inStock),
          )
        : sortProducts(items, sort);

    if (query.q && !query.cursor) {
      // Fire and forget: searches that find nothing show staff what to stock.
      void this.db
        .insert(searchLogs)
        .values({ query: query.q.slice(0, 120).toLowerCase(), resultCount: items.length })
        .catch(() => undefined);
    }

    const limit = Math.min(Math.max(query.limit ?? 20, 1), 60);
    const offset = query.cursor ? Number(query.cursor) || 0 : 0;
    const page = items.slice(offset, offset + limit);
    const nextOffset = offset + page.length;
    return {
      items: page,
      total: items.length,
      nextCursor: nextOffset < items.length ? String(nextOffset) : null,
      facets: {
        categories: [...categoryFacet.values()]
          .sort((a, b) => ((a as FacetWithSort).sort ?? 0) - ((b as FacetWithSort).sort ?? 0))
          .map(({ value, label, count }) => ({ value, label, count })),
        brands: [...brandFacet.values()].sort((a, b) => a.label.localeCompare(b.label)),
      },
    };
  }

  async productsByIds(productIds: string[], branchId?: string): Promise<ProductDto[]> {
    if (productIds.length === 0) return [];
    const branch = await this.resolveBranch(branchId);
    const rows = await loadProducts(this.db, branch.id, inArray(products.id, productIds));
    const byId = new Map(rows.map((row) => [row.id, toProductDto(row)]));
    return productIds.map((id) => byId.get(id)).filter((p): p is ProductDto => Boolean(p));
  }

  async productDetail(slug: string, branchId?: string): Promise<ProductDetailDto> {
    const branch = await this.resolveBranch(branchId);
    const [row] = await loadProducts(this.db, branch.id, eq(products.slug, slug));
    const product = row ? toProductDto(row) : null;
    if (!row || !product) throw new NotFoundException("Product not found");
    const { top, leaf } = categoryChain(row);
    const images = await this.db
      .select({ url: productImages.url })
      .from(productImages)
      .where(eq(productImages.productId, row.id))
      .orderBy(asc(productImages.sortOrder));

    // "You might also like": the same department first, then what's popular.
    const sameDepartment = await this.listProducts({
      branchId: branch.id,
      category: top.slug,
      exclude: [row.id],
      limit: 6,
    });
    let related = sameDepartment.items;
    if (related.length < 6) {
      // Then popular items from the same side of the store (food with food, home goods with home goods).
      const popular = await this.listProducts({
        branchId: branch.id,
        exclude: [row.id, ...related.map((item) => item.id)],
        limit: 60,
      });
      const all = await this.allCategories();
      const bySlug = new Map(all.map((category) => [category.slug, category]));
      const byId = new Map(all.map((category) => [category.id, category]));
      const topSlug = (slug: string) => {
        let category = bySlug.get(slug);
        while (category?.parentId && byId.get(category.parentId)) category = byId.get(category.parentId);
        return category?.slug ?? slug;
      };
      const isFood = (slug: string) => FOOD_CATEGORIES.has(topSlug(slug));
      const food = isFood(top.slug);
      const ranked = [...popular.items].sort(
        (a, b) => Number(isFood(b.categorySlug) === food) - Number(isFood(a.categorySlug) === food),
      );
      related = [...related, ...ranked].slice(0, 6);
    }

    return {
      product,
      description: row.description,
      category: { slug: top.slug, name: top.name },
      subcategory: leaf ? { slug: leaf.slug, name: leaf.name } : null,
      images: images.length
        ? images.map((image) => assetUrl(image.url)!)
        : ([product.imageUrl].filter(Boolean) as string[]),
      optionLabel: row.variants.length > 1 ? row.optionLabel : null,
      // Chips in the merchandised order ("500g, 1kg, 2kg"), whichever is the default.
      variants: [...row.variants]
        .sort((a, b) => a.position - b.position)
        .map((variant) => ({
          id: variant.id,
          optionValue: variant.optionValue,
          unitLabel: variant.variantName,
          price: nairaToKobo(variant.price),
          compareAtPrice: variant.compareAtPrice ? nairaToKobo(variant.compareAtPrice) : null,
          inStock: stockOf(row, variant) > 0,
          isDefault: variant.isDefault,
        })),
      keyFeatures: row.keyFeatures ?? [],
      boxLabel: row.boxLabel ?? "What is in the box",
      boxContents: row.boxContents ?? [],
      isPerishable: row.isPerishable,
      returnWindowHours: row.returnWindowHours,
      payOnDelivery: row.allowPayOnDelivery,
      related,
    };
  }

  /** The dropdown while typing in search. */
  async suggest(q: string, branchId?: string): Promise<SearchSuggestDto> {
    const query = q.trim().toLowerCase();
    if (query.length < 2) return { suggestions: [], categories: [], products: [] };
    const branch = await this.resolveBranch(branchId);
    const rows = await loadProducts(this.db, branch.id);
    const startsWord = (text: string) => words(text).some((word) => word.startsWith(query)) || text.startsWith(query);

    const all = await this.allCategories();
    const byId = new Map(all.map((row) => [row.id, row]));
    const topOf = (category: CategoryRow) => {
      let top = category;
      while (top.parentId && byId.get(top.parentId)) top = byId.get(top.parentId)!;
      return top;
    };
    // Subcategories only (groups are just menu headings).
    const leaves = all.filter((row) => row.parentId && byId.get(row.parentId)?.parentId);

    const popular = await this.db.select().from(popularSearches).orderBy(asc(popularSearches.sortOrder));
    const candidates = new Set<string>();
    for (const leaf of leaves) if (startsWord(leaf.name.toLowerCase())) candidates.add(leaf.name.toLowerCase());
    for (const row of rows) if (startsWord(row.name.toLowerCase())) candidates.add(row.name.toLowerCase());
    for (const term of popular) if (startsWord(term.term.toLowerCase())) candidates.add(term.term.toLowerCase());

    const onOffer = (row: ProductRow) => {
      const dto = toProductDto(row);
      return dto !== null && discountPercent(dto.price, dto.compareAtPrice) !== null;
    };
    const suggestions = [...candidates]
      .map((term) => {
        const matching = rows.filter((row) => matchesQuery(row, term));
        return { term, offerCount: matching.filter(onOffer).length, results: matching.length };
      })
      .filter((suggestion) => suggestion.results > 0)
      .sort(
        (a, b) => Number(b.term.startsWith(query)) - Number(a.term.startsWith(query)) || a.term.length - b.term.length,
      )
      .slice(0, 3)
      .map(({ term, offerCount }) => ({ term, offerCount }));

    const categoryMatches = leaves
      .filter((leaf) => startsWord(leaf.name.toLowerCase()))
      .filter((leaf) => rows.some((row) => row.categoryId === leaf.id))
      .slice(0, 2)
      .map((leaf) => ({ slug: leaf.slug, name: leaf.name, parentName: topOf(leaf).name }));

    const productMatches = rows
      .filter((row) => matchesQuery(row, query))
      .sort((a, b) => relevance(b, query) - relevance(a, query))
      .map(toProductDto)
      .filter((p): p is ProductDto => p !== null)
      .slice(0, 3);

    return { suggestions, categories: categoryMatches, products: productMatches };
  }

  async popularSearches(): Promise<string[]> {
    const rows = await this.db.select().from(popularSearches).orderBy(asc(popularSearches.sortOrder));
    return rows.map((row) => row.term);
  }

  async homeFeed(options: { branchId?: string; shopperId?: string | null }): Promise<HomeFeedDto> {
    let branch;
    try {
      branch = await this.resolveBranch(options.branchId);
    } catch (error) {
      // A brand-new store has no online branch yet: show an empty Home, not an error.
      if (!options.branchId && error instanceof NotFoundException) return { sections: [], coupons: [], categories: [] };
      throw error;
    }
    const sections: HomeSectionDto[] = [];

    if (options.shopperId) {
      // "Buy again": what was in the shopper's last delivered order.
      const [last] = await this.db
        .select({ id: orders.id })
        .from(orders)
        .where(and(eq(orders.userId, options.shopperId), eq(orders.status, "delivered")))
        .orderBy(desc(orders.createdAt))
        .limit(1);
      if (last) {
        const lines = await this.db
          .select({ productId: productVariants.productId })
          .from(orderItems)
          .innerJoin(productVariants, eq(productVariants.id, orderItems.productVariantId))
          .where(eq(orderItems.orderId, last.id))
          .orderBy(asc(orderItems.position));
        const productIds = [...new Set(lines.map((row) => row.productId))].slice(0, 5);
        const items = await this.productsByIds(productIds, branch.id);
        if (items.length > 0) {
          sections.push({
            key: "buy_again",
            title: "Buy again",
            linkLabel: "Reorder your last order",
            linkHref: "/orders?tab=delivered",
            products: items,
          });
        }
      }
    }

    // Staff pick the deals shown on Home (deal_rank); the rest of the row fills with the biggest discounts.
    const allDeals = await this.listProducts({ branchId: branch.id, deals: true, inStock: true, limit: 60 });
    const featured = await this.db
      .select({ id: products.id, rank: products.dealRank })
      .from(products)
      .where(and(sellableProduct, isNotNull(products.dealRank)))
      .orderBy(asc(products.dealRank));
    const rank = new Map(featured.map((row, index) => [row.id, index]));
    const deals = {
      items: [...allDeals.items].sort((a, b) => (rank.get(a.id) ?? 999) - (rank.get(b.id) ?? 999)).slice(0, 5),
    };
    sections.push({
      key: "deals",
      title: "Deals this week",
      linkLabel: "See all deals",
      linkHref: "/deals",
      products: deals.items,
    });

    // "Feature on Home: Popular this week" picks go first; the rest by popularity.
    const popularAll = await this.listProducts({ branchId: branch.id, sort: "featured", limit: 60 });
    const picked = await this.db
      .select({ id: products.id })
      .from(products)
      .where(and(sellableProduct, isNotNull(products.popularRank)))
      .orderBy(asc(products.popularRank));
    const pickRank = new Map(picked.map((row, index) => [row.id, index]));
    const popular = {
      items: [...popularAll.items]
        .sort((a, b) => (pickRank.get(a.id) ?? 999) - (pickRank.get(b.id) ?? 999))
        .slice(0, 5),
    };
    sections.push({
      key: "popular",
      title: "Popular this week",
      linkLabel: "View all",
      linkHref: "/popular",
      products: popular.items,
    });

    const categoryRows = await this.db
      .select()
      .from(categories)
      .where(and(eq(categories.isActive, true), eq(categories.showOnHome, true), isNull(categories.parentId)))
      .orderBy(asc(categories.sortOrder));
    // "Coupons for you": promotions switched on for Home in the admin.
    const now = new Date();
    const hasOrdered = options.shopperId
      ? (
          await this.db
            .select({ id: orders.id })
            .from(orders)
            .where(
              and(
                eq(orders.userId, options.shopperId),
                notInArray(orders.status, ["cancelled", "failed", "pending_payment"]),
              ),
            )
            .limit(1)
        ).length > 0
      : false;
    const coupons = (
      await this.db
        .select()
        .from(promotions)
        .where(and(eq(promotions.isActive, true), eq(promotions.showOnHome, true)))
        .orderBy(asc(promotions.createdAt))
    )
      .filter((p) => (!p.startsAt || p.startsAt <= now) && (!p.expiresAt || p.expiresAt > now))
      .filter((p) => p.maxUses === null || p.timesUsed < p.maxUses)
      // First-order codes only for shoppers who haven't ordered yet (same rule as checkout).
      .filter((p) => !p.firstOrderOnly || !hasOrdered)
      .slice(0, 4)
      .map((p): HomeCouponDto => {
        const onDelivery = p.discountType === "free_delivery" || p.appliesTo === "delivery_fee";
        const minimum = nairaToKobo(p.minOrderValue);
        return {
          code: p.code,
          value:
            p.discountType === "free_delivery"
              ? "Free"
              : p.discountType === "percentage"
                ? `${Number(p.discountValue)}%`
                : formatNaira(nairaToKobo(p.discountValue)),
          unit: p.discountType === "free_delivery" ? "DELIVERY" : "OFF",
          title: p.firstOrderOnly
            ? "Your first order"
            : onDelivery
              ? "Delivery fee"
              : p.appliesTo === "categories"
                ? "Selected categories"
                : "Your order",
          condition: minimum > 0 ? `On orders above ${formatNaira(minimum)}` : "On any order",
          tone: onDelivery ? "brand" : "offer",
        };
      });
    return { sections, coupons, categories: categoryRows.map((category) => toCategoryDto(category, null, [])) };
  }
}

type FacetWithSort = FacetCount & { sort?: number };

function toCategoryDto(
  category: CategoryRow,
  parent: CategoryDto["parent"],
  subcategories: CategoryDto["subcategories"],
): CategoryDto {
  return {
    id: category.id,
    slug: category.slug,
    name: category.name,
    imageUrl: assetUrl(category.imageUrl),
    shortName: category.shortName ?? category.name,
    showOnHome: category.showOnHome,
    parent,
    subcategories,
  };
}

export function toProductDto(
  product: Pick<
    ProductRow,
    "id" | "slug" | "name" | "imageUrl" | "soldByWeight" | "brand" | "variants" | "category" | "vendor"
  >,
): ProductDto | null {
  const variant = product.variants[0];
  if (!variant) return null;
  const stock = stockOf(product, variant);
  const isShop = Boolean(product.vendor) && product.vendor!.slug !== HOUSE_VENDOR_SLUG;
  return {
    id: product.id,
    slug: product.slug,
    name: product.name,
    unitLabel: variant.variantName,
    imageUrl: assetUrl(product.imageUrl),
    categorySlug: product.category.slug,
    variantId: variant.id,
    price: nairaToKobo(variant.price),
    compareAtPrice: variant.compareAtPrice ? nairaToKobo(variant.compareAtPrice) : null,
    soldByWeight: product.soldByWeight,
    inStock: stock > 0,
    brand: product.brand,
    seller: isShop ? { id: product.vendor!.id, name: product.vendor!.name } : null,
  };
}

export function sortProducts(items: ProductDto[], sort: ProductSort): ProductDto[] {
  const copy = [...items];
  switch (sort) {
    case "biggest_discount":
      return copy.sort(
        (a, b) => (discountPercent(b.price, b.compareAtPrice) ?? 0) - (discountPercent(a.price, a.compareAtPrice) ?? 0),
      );
    case "price_asc":
      return copy.sort((a, b) => a.price - b.price);
    case "price_desc":
      return copy.sort((a, b) => b.price - a.price);
    default:
      // Featured keeps the popularity order, but out-of-stock items sink to the end.
      return copy.sort((a, b) => Number(b.inStock) - Number(a.inStock));
  }
}
