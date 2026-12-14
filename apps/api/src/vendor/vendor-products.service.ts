import { randomBytes } from "node:crypto";
import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, count, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { nairaToKobo } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import { auditLogs, categories, productImages, productVariants, products, variantStock, vendors } from "../db/schema";
import { assetUrl } from "../common/assets";
import { HOUSE_VENDOR_SLUG } from "../common/sellable";
import { removeImage, saveImage, type UploadedImage } from "../common/storage";
import { MarketplaceService } from "./marketplace.service";
import { isUniqueViolation, slugify } from "./vendor.service";

/** Staff review vendors' products only: the store's own (house vendor) products are never in the queue. */
const staffScope = sql`(${products.vendorId} IS NOT NULL AND NOT EXISTS (SELECT 1 FROM vendors h WHERE h.id = ${products.vendorId} AND h.slug = ${HOUSE_VENDOR_SLUG}))`;

export const MODERATION = ["draft", "pending_review", "approved", "rejected"] as const;
export type Moderation = (typeof MODERATION)[number];

const MAX_PHOTOS = 8;
const PAGE_SIZE = 20;
const toNaira = (kobo: number) => (kobo / 100).toFixed(2);
const MAX_KOBO = 100_000_000_00; // ₦100 million

export const variantInput = z.object({
  variantName: z.string().trim().min(1, "Name this option (for example “Pack of 4”).").max(100).default("Each"),
  optionValue: z.string().trim().max(60).nullable().optional(),
  sku: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{1,40}$/, "A SKU can use letters, numbers, dots, dashes and underscores.")
    .optional(),
  price: z.number().int().positive("Enter the price.").max(MAX_KOBO),
  compareAtPrice: z.number().int().positive().max(MAX_KOBO).nullable().optional(),
  stock: z.number().int().min(0).max(1_000_000).default(0),
});
export const createBody = z.object({
  name: z.string().trim().min(2, "Enter the product name.").max(200),
  categoryId: z.string().uuid("Choose a category."),
  description: z.string().trim().max(2000).optional(),
  brand: z.string().trim().max(100).optional(),
  variants: z.array(variantInput).min(1, "Add at least one option to sell.").max(20),
});
// Only these can be changed by a vendor. Anything else in the body is dropped.
export const updateBody = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  categoryId: z.string().uuid().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  brand: z.string().trim().max(100).nullable().optional(),
  optionLabel: z.string().trim().max(60).nullable().optional(),
  keyFeatures: z.array(z.string().trim().min(1).max(120)).max(12).optional(),
  returnWindowHours: z
    .number()
    .int()
    .min(0)
    .max(24 * 90)
    .nullable()
    .optional(),
});
export const variantPatch = z.object({
  variantName: z.string().trim().min(1).max(100).optional(),
  optionValue: z.string().trim().max(60).nullable().optional(),
  price: z.number().int().positive().max(MAX_KOBO).optional(),
  compareAtPrice: z.number().int().positive().max(MAX_KOBO).nullable().optional(),
  isActive: z.boolean().optional(),
  isDefault: z.boolean().optional(),
});
export const listQuery = z.object({
  status: z.enum(MODERATION).optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
});

type Product = typeof products.$inferSelect;

/** Everything a vendor (and the staff who review them) does with a vendor's products. */
@Injectable()
export class VendorProductsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly marketplace: MarketplaceService,
  ) {}

  // ---------- reading ----------

  /** The vendor's own products (or, with no vendor given, everyone's, for staff). */
  async list(query: z.infer<typeof listQuery>, vendorId?: string) {
    const search = query.q ? `%${query.q.replace(/[%_]/g, "")}%` : null;
    const base = and(
      isNull(products.archivedAt),
      vendorId ? eq(products.vendorId, vendorId) : staffScope,
      search ? or(ilike(products.name, search)) : undefined,
    );
    const rows = await this.db
      .select()
      .from(products)
      .where(and(base, query.status ? eq(products.moderationStatus, query.status) : undefined))
      // Waiting-for-review items oldest first (fair queue); everything else newest first.
      .orderBy(query.status === "pending_review" ? asc(products.updatedAt) : desc(products.updatedAt))
      .limit(PAGE_SIZE)
      .offset((query.page - 1) * PAGE_SIZE);
    const tabs = await this.db
      .select({ status: products.moderationStatus, n: count() })
      .from(products)
      .where(base)
      .groupBy(products.moderationStatus);
    const ids = rows.map((row) => row.id);
    const variants = ids.length
      ? await this.db.select().from(productVariants).where(inArray(productVariants.productId, ids))
      : [];
    const stocks = variants.length
      ? await this.db
          .select()
          .from(variantStock)
          .where(
            inArray(
              variantStock.productVariantId,
              variants.map((variant) => variant.id),
            ),
          )
      : [];
    const vendorIds = [...new Set(rows.map((row) => row.vendorId).filter((id): id is string => Boolean(id)))];
    const owners = vendorIds.length
      ? await this.db
          .select({ id: vendors.id, name: vendors.name, status: vendors.status })
          .from(vendors)
          .where(inArray(vendors.id, vendorIds))
      : [];
    const marketplaceOn = await this.marketplace.isLive();
    const items = rows.map((row) => {
      const mine = variants.filter((variant) => variant.productId === row.id);
      const active = mine.filter((variant) => variant.isActive);
      const prices = (active.length ? active : mine).map((variant) => nairaToKobo(variant.price));
      const owner = owners.find((entry) => entry.id === row.vendorId);
      return {
        id: row.id,
        name: row.name,
        status: row.moderationStatus,
        rejectionReason: row.rejectionReason,
        isVisible: row.isActive,
        isLive: this.isLive(row, owner?.status, marketplaceOn),
        fromPrice: prices.length ? Math.min(...prices) : null,
        stock: stocks
          .filter((stock) => mine.some((variant) => variant.id === stock.productVariantId))
          .reduce((sum, stock) => sum + stock.quantityAvailable, 0),
        variantCount: mine.length,
        photoUrl: assetUrl(row.imageUrl),
        vendor: owner ? { id: owner.id, name: owner.name } : null,
        updatedAt: row.updatedAt,
      };
    });
    const num = (status: string) => tabs.find((tab) => tab.status === status)?.n ?? 0;
    return {
      items,
      page: query.page,
      pageSize: PAGE_SIZE,
      counts: {
        draft: num("draft"),
        pending_review: num("pending_review"),
        approved: num("approved"),
        rejected: num("rejected"),
      },
    };
  }

  /** One product in full. With a vendorId it must be that vendor's; staff pass none. */
  async detail(productId: string, vendorId?: string) {
    const product = await this.load(this.db, productId, vendorId);
    const [category, variants, photos, owner, marketplaceOn] = await Promise.all([
      this.db.select({ name: categories.name }).from(categories).where(eq(categories.id, product.categoryId)),
      this.db
        .select()
        .from(productVariants)
        .where(eq(productVariants.productId, productId))
        .orderBy(asc(productVariants.position), asc(productVariants.variantName)),
      this.db
        .select()
        .from(productImages)
        .where(eq(productImages.productId, productId))
        .orderBy(asc(productImages.sortOrder)),
      product.vendorId
        ? this.db
            .select({ id: vendors.id, name: vendors.name, status: vendors.status })
            .from(vendors)
            .where(eq(vendors.id, product.vendorId))
        : Promise.resolve([]),
      this.marketplace.isLive(),
    ]);
    const stocks = variants.length
      ? await this.db
          .select()
          .from(variantStock)
          .where(
            inArray(
              variantStock.productVariantId,
              variants.map((variant) => variant.id),
            ),
          )
      : [];
    const missing = this.missing(product, variants, photos.length);
    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      description: product.description,
      brand: product.brand,
      categoryId: product.categoryId,
      categoryName: category[0]?.name ?? null,
      optionLabel: product.optionLabel,
      keyFeatures: product.keyFeatures ?? [],
      returnWindowHours: product.returnWindowHours,
      status: product.moderationStatus,
      rejectionReason: product.rejectionReason,
      isVisible: product.isActive,
      isLive: this.isLive(product, owner[0]?.status, marketplaceOn),
      photos: photos.map((photo) => ({ id: photo.id, url: assetUrl(photo.url) })),
      variants: variants.map((variant) => ({
        id: variant.id,
        variantName: variant.variantName,
        optionValue: variant.optionValue,
        sku: variant.sku,
        price: nairaToKobo(variant.price),
        compareAtPrice: variant.compareAtPrice ? nairaToKobo(variant.compareAtPrice) : null,
        isActive: variant.isActive,
        isDefault: variant.isDefault,
        stock: stocks.find((stock) => stock.productVariantId === variant.id)?.quantityAvailable ?? 0,
      })),
      vendor: owner[0] ? { id: owner[0].id, name: owner[0].name } : null,
      missing,
      canSubmit:
        missing.length === 0 && (product.moderationStatus === "draft" || product.moderationStatus === "rejected"),
      createdAt: product.createdAt,
      updatedAt: product.updatedAt,
    };
  }

  /** What shoppers can actually see right now (the same rule the storefront uses). */
  private isLive(product: Product, vendorStatus: string | undefined, marketplaceOn: boolean): boolean {
    return product.isActive && product.moderationStatus === "approved" && vendorStatus === "approved" && marketplaceOn;
  }

  private missing(product: Product, variants: (typeof productVariants.$inferSelect)[], photoCount: number): string[] {
    const missing: string[] = [];
    if ((product.description ?? "").trim().length < 20) missing.push("A description (at least 20 characters)");
    if (photoCount < 1) missing.push("At least one photo");
    if (!variants.some((variant) => variant.isActive && Number(variant.price) > 0))
      missing.push("At least one option on sale");
    return missing;
  }

  // ---------- creating and editing ----------

  async create(vendorId: string, actorId: string, body: z.infer<typeof createBody>): Promise<string> {
    const [category] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.id, body.categoryId), eq(categories.isActive, true)));
    if (!category) throw new BadRequestException("Choose a category.");
    for (const variant of body.variants) this.checkPrices(variant.price, variant.compareAtPrice);
    const slug = await this.uniqueSlug(body.name);
    try {
      return await this.db.transaction(async (tx) => {
        const first = body.variants[0]!;
        const [product] = await tx
          .insert(products)
          .values({
            vendorId,
            categoryId: body.categoryId,
            name: body.name,
            slug,
            description: body.description ?? null,
            brand: body.brand ?? null,
            basePrice: toNaira(first.price),
            isActive: false, // switched on when staff approve it
            moderationStatus: "draft",
            returnWindowHours: 168,
            lastEditedBy: actorId,
          })
          .returning();
        await this.insertVariants(tx, vendorId, product!.id, body.variants, 0);
        await this.syncBasePrice(tx, product!.id);
        return product!.id;
      });
    } catch (error) {
      if (isUniqueViolation(error, "sku"))
        throw new ConflictException("One of those SKUs is already in use. Choose another.");
      throw error;
    }
  }

  async update(vendorId: string, actorId: string, productId: string, body: z.infer<typeof updateBody>): Promise<void> {
    const product = await this.load(this.db, productId, vendorId);
    if (Object.keys(body).length === 0) throw new BadRequestException("There's nothing to change.");
    if (body.categoryId) {
      const [category] = await this.db
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.id, body.categoryId), eq(categories.isActive, true)));
      if (!category) throw new BadRequestException("Choose a category.");
    }
    const contentChanged = ["name", "categoryId", "description", "brand", "optionLabel", "keyFeatures"].some(
      (key) =>
        (body as Record<string, unknown>)[key] !== undefined &&
        JSON.stringify((body as Record<string, unknown>)[key]) !==
          JSON.stringify((product as Record<string, unknown>)[key]),
    );
    await this.db
      .update(products)
      .set({ ...body, lastEditedBy: actorId, ...this.reviewAfterEdit(product, contentChanged) })
      .where(eq(products.id, productId));
  }

  async setVisible(vendorId: string, productId: string, visible: boolean): Promise<void> {
    const product = await this.load(this.db, productId, vendorId);
    if (visible && product.moderationStatus !== "approved") {
      throw new ConflictException("A product can only be shown once staff have approved it.");
    }
    await this.db.update(products).set({ isActive: visible }).where(eq(products.id, productId));
  }

  async archive(vendorId: string, productId: string): Promise<void> {
    await this.load(this.db, productId, vendorId);
    await this.db
      .update(products)
      .set({ archivedAt: new Date(), isActive: false, dealRank: null, popularRank: null })
      .where(eq(products.id, productId));
  }

  /** Changing what shoppers read on an approved product sends it back to review and takes it down meanwhile. */
  private reviewAfterEdit(product: Product, contentChanged: boolean): Partial<typeof products.$inferInsert> {
    if (!contentChanged || product.moderationStatus !== "approved") return {};
    return { moderationStatus: "pending_review", isActive: false, rejectionReason: null };
  }

  // ---------- options (variants) and stock ----------

  async addVariant(vendorId: string, productId: string, input: z.infer<typeof variantInput>): Promise<void> {
    const product = await this.load(this.db, productId, vendorId);
    this.checkPrices(input.price, input.compareAtPrice);
    const existing = await this.db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(eq(productVariants.productId, productId));
    if (existing.length >= 20) throw new BadRequestException("A product can have up to 20 options.");
    try {
      await this.db.transaction(async (tx) => {
        await this.insertVariants(tx, vendorId, productId, [input], existing.length);
        await this.syncBasePrice(tx, productId);
        const set = this.reviewAfterEdit(product, true);
        if (Object.keys(set).length) await tx.update(products).set(set).where(eq(products.id, productId));
      });
    } catch (error) {
      if (isUniqueViolation(error, "sku")) throw new ConflictException("That SKU is already in use. Choose another.");
      throw error;
    }
  }

  async updateVariant(
    vendorId: string,
    productId: string,
    variantId: string,
    patch: z.infer<typeof variantPatch>,
  ): Promise<void> {
    const product = await this.load(this.db, productId, vendorId);
    const [variant] = await this.db
      .select()
      .from(productVariants)
      .where(and(eq(productVariants.id, variantId), eq(productVariants.productId, productId)));
    if (!variant) throw new NotFoundException("Not found");
    if (Object.keys(patch).length === 0) throw new BadRequestException("There's nothing to change.");
    const price = patch.price ?? nairaToKobo(variant.price);
    const compare =
      patch.compareAtPrice === undefined
        ? variant.compareAtPrice
          ? nairaToKobo(variant.compareAtPrice)
          : null
        : patch.compareAtPrice;
    this.checkPrices(price, compare);
    const nameChanged =
      (patch.variantName !== undefined && patch.variantName !== variant.variantName) ||
      (patch.optionValue !== undefined && patch.optionValue !== variant.optionValue);
    await this.db.transaction(async (tx) => {
      if (patch.isDefault === true)
        await tx.update(productVariants).set({ isDefault: false }).where(eq(productVariants.productId, productId));
      await tx
        .update(productVariants)
        .set({
          ...(patch.variantName !== undefined ? { variantName: patch.variantName } : {}),
          ...(patch.optionValue !== undefined ? { optionValue: patch.optionValue } : {}),
          ...(patch.price !== undefined ? { price: toNaira(patch.price) } : {}),
          ...(patch.compareAtPrice !== undefined
            ? { compareAtPrice: patch.compareAtPrice === null ? null : toNaira(patch.compareAtPrice) }
            : {}),
          ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
          ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
        })
        .where(eq(productVariants.id, variantId));
      await this.syncBasePrice(tx, productId);
      const set = this.reviewAfterEdit(product, nameChanged);
      if (Object.keys(set).length) await tx.update(products).set(set).where(eq(products.id, productId));
    });
  }

  /** Stock is the vendor's own number and never needs review. */
  async setStock(vendorId: string, productId: string, variantId: string, quantity: number): Promise<void> {
    await this.load(this.db, productId, vendorId);
    const [variant] = await this.db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(and(eq(productVariants.id, variantId), eq(productVariants.productId, productId)));
    if (!variant) throw new NotFoundException("Not found");
    await this.db
      .insert(variantStock)
      .values({ productVariantId: variantId, quantityAvailable: quantity })
      .onConflictDoUpdate({
        target: variantStock.productVariantId,
        set: { quantityAvailable: quantity, updatedAt: new Date() },
      });
  }

  // ---------- photos ----------

  async addPhoto(vendorId: string, actorId: string, productId: string, file: UploadedImage | undefined): Promise<void> {
    const product = await this.load(this.db, productId, vendorId);
    const existing = await this.db.select().from(productImages).where(eq(productImages.productId, productId));
    if (existing.length >= MAX_PHOTOS) throw new BadRequestException(`A product can have up to ${MAX_PHOTOS} photos.`);
    const url = await saveImage(file, "products");
    await this.db.transaction(async (tx) => {
      await tx.insert(productImages).values({ productId, url, sortOrder: existing.length });
      await tx
        .update(products)
        .set({
          ...(product.imageUrl ? {} : { imageUrl: url }),
          lastEditedBy: actorId,
          ...this.reviewAfterEdit(product, true),
        })
        .where(eq(products.id, productId));
    });
  }

  async removePhoto(vendorId: string, productId: string, photoId: string): Promise<void> {
    const product = await this.load(this.db, productId, vendorId);
    const [photo] = await this.db
      .select()
      .from(productImages)
      .where(and(eq(productImages.id, photoId), eq(productImages.productId, productId)));
    if (!photo) throw new NotFoundException("Not found");
    await this.db.transaction(async (tx) => {
      await tx.delete(productImages).where(eq(productImages.id, photoId));
      const [first] = await tx
        .select()
        .from(productImages)
        .where(eq(productImages.productId, productId))
        .orderBy(asc(productImages.sortOrder))
        .limit(1);
      await tx
        .update(products)
        .set({ imageUrl: first?.url ?? null, ...this.reviewAfterEdit(product, true) })
        .where(eq(products.id, productId));
    });
    await removeImage(photo.url);
  }

  // ---------- review ----------

  async submit(vendorId: string, productId: string): Promise<void> {
    const product = await this.load(this.db, productId, vendorId);
    if (product.moderationStatus !== "draft" && product.moderationStatus !== "rejected") {
      throw new ConflictException(
        product.moderationStatus === "approved"
          ? "This product is already approved."
          : "This product is already waiting for review.",
      );
    }
    const [variants, photos] = await Promise.all([
      this.db.select().from(productVariants).where(eq(productVariants.productId, productId)),
      this.db.select({ id: productImages.id }).from(productImages).where(eq(productImages.productId, productId)),
    ]);
    const missing = this.missing(product, variants, photos.length);
    if (missing.length)
      throw new BadRequestException({ message: `Finish these first: ${missing.join(", ")}.`, missing });
    const [updated] = await this.db
      .update(products)
      .set({ moderationStatus: "pending_review", rejectionReason: null })
      .where(
        and(
          eq(products.id, productId),
          eq(products.vendorId, vendorId),
          or(eq(products.moderationStatus, "draft"), eq(products.moderationStatus, "rejected")),
        ),
      )
      .returning({ id: products.id });
    if (!updated) throw new ConflictException("This product is already waiting for review.");
  }

  /** Staff: approve a product that is waiting for review. It goes on sale as soon as the marketplace is open. */
  async approve(staffId: string, productId: string): Promise<void> {
    const [updated] = await this.db
      .update(products)
      .set({ moderationStatus: "approved", rejectionReason: null, isActive: true, lastEditedBy: staffId })
      .where(
        and(
          eq(products.id, productId),
          staffScope,
          eq(products.moderationStatus, "pending_review"),
          isNull(products.archivedAt),
        ),
      )
      .returning({ id: products.id });
    if (!updated) throw new ConflictException("Only a product waiting for review can be approved.");
    await this.db
      .insert(auditLogs)
      .values({ actorUserId: staffId, action: "vendor_product_approved", entityType: "product", entityId: productId });
  }

  /** Staff: send a product back with a reason, or take down one that is already approved. */
  async reject(staffId: string, productId: string, reason: string): Promise<void> {
    const [updated] = await this.db
      .update(products)
      .set({
        moderationStatus: "rejected",
        rejectionReason: reason,
        isActive: false,
        dealRank: null,
        popularRank: null,
        lastEditedBy: staffId,
      })
      .where(
        and(
          eq(products.id, productId),
          staffScope,
          or(eq(products.moderationStatus, "pending_review"), eq(products.moderationStatus, "approved")),
          isNull(products.archivedAt),
        ),
      )
      .returning({ id: products.id });
    if (!updated) throw new ConflictException("Only a product that is waiting for review or approved can be rejected.");
    await this.db.insert(auditLogs).values({
      actorUserId: staffId,
      action: "vendor_product_rejected",
      entityType: "product",
      entityId: productId,
      details: { reason },
    });
  }

  // ---------- helpers ----------

  /** A product by id, only if it is this vendor's (or any vendor's, for staff) and not deleted. */
  private async load(db: DbOrTx, productId: string, vendorId?: string): Promise<Product> {
    const [product] = await db
      .select()
      .from(products)
      .where(
        and(
          eq(products.id, productId),
          isNull(products.archivedAt),
          vendorId ? eq(products.vendorId, vendorId) : staffScope,
        ),
      );
    if (!product) throw new NotFoundException("Not found");
    return product;
  }

  private checkPrices(price: number, compareAtPrice: number | null | undefined) {
    if (compareAtPrice && compareAtPrice <= price)
      throw new BadRequestException("The “was” price must be higher than the price.");
  }

  private async uniqueSlug(name: string): Promise<string> {
    const base = slugify(name);
    const taken = await this.db
      .select({ slug: products.slug })
      .from(products)
      .where(ilike(products.slug, `${base}%`));
    return taken.some((row) => row.slug === base) ? `${base}-${randomBytes(3).toString("hex")}` : base;
  }

  private async insertVariants(
    tx: DbOrTx,
    vendorId: string,
    productId: string,
    inputs: z.infer<typeof variantInput>[],
    startPosition: number,
  ) {
    const prefix = `V${vendorId.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
    for (const [index, input] of inputs.entries()) {
      // SKUs are unique across the whole store, so each vendor's own are prefixed with the shop's code.
      const sku = `${prefix}-${(input.sku ?? randomBytes(3).toString("hex")).toUpperCase()}`;
      const [variant] = await tx
        .insert(productVariants)
        .values({
          productId,
          variantName: input.variantName,
          optionValue: input.optionValue ?? null,
          sku,
          price: toNaira(input.price),
          compareAtPrice: input.compareAtPrice ? toNaira(input.compareAtPrice) : null,
          isDefault: startPosition + index === 0,
          position: startPosition + index,
        })
        .returning({ id: productVariants.id });
      await tx.insert(variantStock).values({ productVariantId: variant!.id, quantityAvailable: input.stock });
    }
  }

  /** The product's "from" price follows its default (or cheapest) option that is on sale. */
  private async syncBasePrice(tx: DbOrTx, productId: string) {
    const variants = await tx
      .select()
      .from(productVariants)
      .where(and(eq(productVariants.productId, productId), eq(productVariants.isActive, true)));
    if (!variants.length) return;
    const chosen =
      variants.find((variant) => variant.isDefault) ?? variants.sort((a, b) => Number(a.price) - Number(b.price))[0]!;
    await tx.update(products).set({ basePrice: chosen.price }).where(eq(products.id, productId));
  }
}
