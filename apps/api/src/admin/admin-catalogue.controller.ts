import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { and, asc, count, desc, eq, ilike, inArray, isNull, max, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  nairaToKobo,
  type AdminCategoryRow,
  type AdminProductDetailDto,
  type AdminProductListDto,
  type AdminProductRow,
  type ProductTab,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import {
  auditLogs,
  branches,
  categories,
  inventory,
  productImages,
  productVariants,
  products,
  stockSyncRuns,
  users,
  vendors,
} from "../db/schema";
import { ZodPipe } from "../common/validation";
import { assetUrl } from "../common/assets";
import { ago } from "../common/time";
import { removeImage, saveImage, type UploadedImage } from "../common/storage";
import { MainAdminGuard, Staff, StaffGuard, branchScope, type StaffContext } from "./staff";

const PAGE_SIZE = 20;

const listQuery = z.object({
  tab: z.enum(["all", "on_website", "hidden", "low_stock", "out_of_stock"]).default("all"),
  category: z.string().uuid().optional(),
  branch: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  q: z.string().trim().max(100).optional(),
});

const specLine = z.object({ name: z.string().trim().min(1).max(60), value: z.string().trim().min(1).max(200) });
const updateBody = z.object({
  name: z.string().trim().min(2).max(200).optional(),
  categoryId: z.string().uuid().optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  specs: z.array(specLine).max(20).optional(),
  options: z
    .object({ label: z.string().trim().min(1).max(60), values: z.array(z.string().trim().min(1).max(60)).max(20) })
    .nullable()
    .optional(),
  onWebsite: z.boolean().optional(),
  allowPayOnDelivery: z.boolean().optional(),
  soldByWeight: z.boolean().optional(),
  returnWindowHours: z
    .number()
    .int()
    .min(0)
    .max(24 * 90)
    .nullable()
    .optional(),
  featureDeals: z.boolean().optional(),
  featurePopular: z.boolean().optional(),
  photoOrder: z.array(z.string().uuid()).max(12).optional(),
  shelfLocation: z.string().trim().max(60).nullable().optional(),
});
const createBody = z.object({
  sku: z.string().trim().min(1).max(60),
  name: z.string().trim().min(2, "Enter the product name.").max(200),
  categoryId: z.string().uuid("Choose a category."),
  price: z.number().int().positive("Enter the price."),
  salePrice: z.number().int().positive().nullable().optional(),
  variantName: z.string().trim().max(100).optional(),
  soldByWeight: z.boolean().default(false),
});
const categoryBody = z.object({
  name: z.string().trim().min(2).max(100),
  parentId: z.string().uuid().nullable().optional(),
  shown: z.boolean().optional(),
});
const categoryPatch = z.object({ name: z.string().trim().min(2).max(100).optional(), shown: z.boolean().optional() });
const reorderBody = z.object({ ids: z.array(z.string().uuid()).max(200) });

const slugify = (text: string) =>
  text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);

/** "Power: 50W" ⇄ { name: "Power", value: "50W" } */
function toSpec(line: string): { name: string; value: string } {
  const at = line.indexOf(":");
  return at > 0 ? { name: line.slice(0, at).trim(), value: line.slice(at + 1).trim() } : { name: line, value: "" };
}

@Controller("admin")
@UseGuards(StaffGuard)
export class AdminCatalogueController {
  constructor(@InjectDb() private readonly db: Database) {}

  // ---------- Products ----------

  @Get("products")
  async list(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>,
  ): Promise<AdminProductListDto> {
    const scope = branchScope(staff, query.branch);
    const branchRows = await this.db
      .select()
      .from(branches)
      .where(and(eq(branches.isActive, true), eq(branches.isMarketplace, false)))
      .orderBy(asc(branches.sortOrder), asc(branches.name));
    const visibleBranches = scope ? branchRows.filter((b) => scope.includes(b.id)) : branchRows;
    const all = await this.db.query.products.findMany({
      where: and(isNull(products.archivedAt), query.q ? ilike(products.name, `%${query.q}%`) : undefined),
      orderBy: [asc(products.name)],
      with: {
        category: { with: { parent: { with: { parent: true } } } },
        variants: {
          where: eq(productVariants.isActive, true),
          orderBy: [desc(productVariants.isDefault), asc(productVariants.position)],
          with: { inventory: true },
        },
      },
    });
    const topOf = (c: (typeof all)[number]["category"]) =>
      (c.parent?.parent ?? c.parent ?? c) as { id: string; name: string };
    const rows = all
      .filter((p) => !query.category || topOf(p.category).id === query.category || p.categoryId === query.category)
      .map((p) => {
        const variant = p.variants[0];
        const perBranch = visibleBranches.map((b) => {
          const qty = p.variants.reduce(
            (sum, v) => sum + (v.inventory.find((i) => i.branchId === b.id)?.quantityAvailable ?? 0),
            0,
          );
          const threshold = variant?.inventory.find((i) => i.branchId === b.id)?.lowStockThreshold ?? 5;
          return { branch: b, qty, low: qty > 0 && qty <= threshold };
        });
        const total = perBranch.reduce((sum, row) => sum + row.qty, 0);
        const outAt = perBranch.filter((row) => row.qty <= 0);
        const lowAt = perBranch.filter((row) => row.low);
        const unit = p.soldByWeight ? "kg" : "";
        let stockLabel = `${total}${unit} in stock`;
        let stockDetail =
          outAt.length === 0
            ? visibleBranches.length === 1
              ? `${visibleBranches[0]!.name}`
              : `All ${visibleBranches.length === 3 ? "three" : visibleBranches.length} branches`
            : `Out at ${outAt.map((row) => row.branch.name).join(", ")}`;
        let tone: AdminProductRow["stockTone"] = "default";
        if (total <= 0) {
          stockLabel = "Out of stock";
          stockDetail = visibleBranches.length === 1 ? visibleBranches[0]!.name : "All branches";
          tone = "error";
        } else if (lowAt.length && lowAt.length + outAt.length === perBranch.length) {
          stockLabel = `Low: ${total} left`;
          stockDetail = perBranch
            .filter((row) => row.qty > 0)
            .map((row) => `${row.branch.name} ${row.qty}`)
            .join(" · ");
          tone = "warning";
        } else if (outAt.length && perBranch.filter((row) => row.qty > 0).length === 1) {
          const only = perBranch.find((row) => row.qty > 0)!;
          stockDetail = `${only.branch.name} ${only.qty}`;
        } else if (outAt.length === 0 && perBranch.filter((row) => row.qty > 0).length < visibleBranches.length) {
          stockDetail = perBranch
            .filter((row) => row.qty > 0)
            .map((row) => `${row.branch.name} ${row.qty}`)
            .join(" · ");
        }
        const tags: string[] = [];
        if (p.allowPayOnDelivery) tags.push("Pay on delivery");
        if (p.soldByWeight) tags.push("By weight");
        const row: AdminProductRow & { low: boolean; out: boolean } = {
          id: p.id,
          name: p.name,
          sku: variant?.sku.replace(/^SS-/, "") ?? "",
          imageUrl: assetUrl(p.imageUrl),
          tags,
          category: topOf(p.category).name,
          price: variant ? nairaToKobo(variant.price) : nairaToKobo(p.basePrice),
          compareAtPrice: variant?.compareAtPrice ? nairaToKobo(variant.compareAtPrice) : null,
          stockLabel,
          stockDetail,
          stockTone: tone,
          onWebsite: p.isActive,
          low: lowAt.length > 0 && total > 0,
          out: total <= 0,
        };
        return row;
      });
    const counts: Record<ProductTab, number> = {
      all: rows.length,
      on_website: rows.filter((r) => r.onWebsite).length,
      hidden: rows.filter((r) => !r.onWebsite).length,
      low_stock: rows.filter((r) => r.low).length,
      out_of_stock: rows.filter((r) => r.out).length,
    };
    const filtered = rows.filter((r) =>
      query.tab === "on_website"
        ? r.onWebsite
        : query.tab === "hidden"
          ? !r.onWebsite
          : query.tab === "low_stock"
            ? r.low
            : query.tab === "out_of_stock"
              ? r.out
              : true,
    );
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const page = Math.min(query.page, pageCount);
    const [lastSync] = await this.db.select().from(stockSyncRuns).orderBy(desc(stockSyncRuns.createdAt)).limit(1);
    const [cats] = await this.db.select({ n: count() }).from(categories).where(isNull(categories.parentId));
    return {
      total: rows.length,
      categoryCount: cats?.n ?? 0,
      counts,
      lastSync: lastSync ? ago(lastSync.createdAt) : null,
      rows: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(({ low: _l, out: _o, ...row }) => row),
      page,
      pageCount,
    };
  }

  @Get("products/:id")
  async detail(@Param("id", ParseUUIDPipe) id: string): Promise<AdminProductDetailDto> {
    const p = await this.db.query.products.findFirst({
      where: and(eq(products.id, id), isNull(products.archivedAt)),
      with: {
        category: { with: { parent: { with: { parent: true } } } },
        images: { orderBy: asc(productImages.sortOrder) },
        variants: { orderBy: [asc(productVariants.position)], with: { inventory: { with: { branch: true } } } },
      },
    });
    if (!p) throw new NotFoundException("Product not found");
    const main = p.variants.find((v) => v.isDefault) ?? p.variants[0];
    const branchRows = await this.db
      .select()
      .from(branches)
      .where(and(eq(branches.isActive, true), eq(branches.isMarketplace, false)))
      .orderBy(asc(branches.sortOrder), asc(branches.name));
    const [editor] = p.lastEditedBy
      ? await this.db.select({ name: users.fullName }).from(users).where(eq(users.id, p.lastEditedBy))
      : [];
    const top = (p.category.parent?.parent ?? p.category.parent ?? p.category) as { id: string };
    const specs = (p.keyFeatures ?? []).map(toSpec);
    if (p.boxContents?.length)
      specs.push({
        name: p.boxLabel === "In the pack" ? "In the pack" : "In the box",
        value: p.boxContents.join(", "),
      });
    const optionValues = p.variants.map((v) => v.optionValue).filter((v): v is string => Boolean(v));
    return {
      id: p.id,
      name: p.name,
      syncedName: p.syncedName,
      sku: main?.sku.replace(/^SS-/, "") ?? "",
      lastEdited: editor ? `Last edited by ${editor.name}, ${ago(p.updatedAt).toLowerCase()}` : null,
      categoryId: p.categoryId,
      topCategoryId: top.id,
      description: p.description,
      photos: p.images.length
        ? p.images.map((image) => ({ id: image.id, url: assetUrl(image.url)! }))
        : p.imageUrl
          ? [{ id: "main", url: assetUrl(p.imageUrl)! }]
          : [],
      options: p.variants.length > 1 && p.optionLabel ? { label: p.optionLabel, values: optionValues } : null,
      specs,
      boxContents: p.boxContents ?? [],
      price: main?.compareAtPrice
        ? nairaToKobo(main.compareAtPrice)
        : main
          ? nairaToKobo(main.price)
          : nairaToKobo(p.basePrice),
      salePrice: main?.compareAtPrice ? nairaToKobo(main.price) : null,
      stock: branchRows.map((b) => ({
        branch: `${b.name} branch`,
        quantity: p.variants.reduce(
          (sum, v) => sum + (v.inventory.find((i) => i.branchId === b.id)?.quantityAvailable ?? 0),
          0,
        ),
      })),
      synced: true,
      onWebsite: p.isActive,
      allowPayOnDelivery: p.allowPayOnDelivery,
      soldByWeight: p.soldByWeight,
      returnWindowHours: p.returnWindowHours,
      featureDeals: p.dealRank !== null,
      featurePopular: p.popularRank !== null,
      slug: p.slug,
    };
  }

  @Patch("products/:id")
  async update(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateBody)) body: z.infer<typeof updateBody>,
  ) {
    const [p] = await this.db
      .select()
      .from(products)
      .where(and(eq(products.id, id), isNull(products.archivedAt)));
    if (!p) throw new NotFoundException("Product not found");
    // Branch managers edit photos and descriptions; what shoppers can buy is the main admin's call.
    const restricted = [
      "onWebsite",
      "allowPayOnDelivery",
      "soldByWeight",
      "returnWindowHours",
      "featureDeals",
      "featurePopular",
      "categoryId",
    ] as const;
    if (!staff.isMain && restricted.some((key) => body[key] !== undefined)) {
      throw new BadRequestException("Only the main admin can change selling options and categories.");
    }
    // A vendor's product can only go on the website once staff approved it and its shop is approved.
    if (body.onWebsite === true && p.vendorId) {
      const [vendor] = await this.db.select({ status: vendors.status }).from(vendors).where(eq(vendors.id, p.vendorId));
      if (p.moderationStatus !== "approved" || vendor?.status !== "approved") {
        throw new ConflictException("This product can only go on the website once it and its shop are approved.");
      }
    }
    await this.db.transaction(async (tx) => {
      const set: Partial<typeof products.$inferInsert> = { lastEditedBy: staff.user.id };
      if (body.name !== undefined) set.name = body.name;
      if (body.description !== undefined) set.description = body.description;
      if (body.categoryId !== undefined) {
        const [category] = await tx
          .select({ id: categories.id })
          .from(categories)
          .where(eq(categories.id, body.categoryId));
        if (!category) throw new BadRequestException("Choose a category.");
        set.categoryId = body.categoryId;
      }
      if (body.specs !== undefined) {
        const box = body.specs.find((line) => /^in the (box|pack)$/i.test(line.name));
        set.keyFeatures = body.specs.filter((line) => line !== box).map((line) => `${line.name}: ${line.value}`);
        set.boxContents = box ? box.value.split(/,\s*/).filter(Boolean) : [];
        if (box) set.boxLabel = /pack/i.test(box.name) ? "In the pack" : "What is in the box";
      }
      if (body.onWebsite !== undefined) set.isActive = body.onWebsite;
      if (body.allowPayOnDelivery !== undefined) set.allowPayOnDelivery = body.allowPayOnDelivery;
      if (body.soldByWeight !== undefined) set.soldByWeight = body.soldByWeight;
      if (body.returnWindowHours !== undefined) set.returnWindowHours = body.returnWindowHours;
      if (body.shelfLocation !== undefined) set.shelfLocation = body.shelfLocation;
      if (body.featureDeals !== undefined) {
        if (!body.featureDeals) set.dealRank = null;
        else if (p.dealRank === null)
          set.dealRank = ((await tx.select({ m: max(products.dealRank) }).from(products))[0]?.m ?? 0) + 1;
      }
      if (body.featurePopular !== undefined) {
        if (!body.featurePopular) set.popularRank = null;
        else if (p.popularRank === null)
          set.popularRank = ((await tx.select({ m: max(products.popularRank) }).from(products))[0]?.m ?? 0) + 1;
      }
      await tx.update(products).set(set).where(eq(products.id, id));
      if (body.options !== undefined && body.options) {
        // Option names come from the stock system's variants; staff can only rename them.
        await tx.update(products).set({ optionLabel: body.options.label }).where(eq(products.id, id));
        const variants = await tx
          .select()
          .from(productVariants)
          .where(eq(productVariants.productId, id))
          .orderBy(asc(productVariants.position));
        for (const [index, variant] of variants.entries()) {
          const value = body.options.values[index];
          if (value)
            await tx.update(productVariants).set({ optionValue: value }).where(eq(productVariants.id, variant.id));
        }
      }
      if (body.photoOrder) {
        for (const [index, imageId] of body.photoOrder.entries()) {
          await tx
            .update(productImages)
            .set({ sortOrder: index })
            .where(and(eq(productImages.id, imageId), eq(productImages.productId, id)));
        }
        const [first] = await tx
          .select()
          .from(productImages)
          .where(eq(productImages.productId, id))
          .orderBy(asc(productImages.sortOrder))
          .limit(1);
        if (first) await tx.update(products).set({ imageUrl: first.url }).where(eq(products.id, id));
      }
      await tx.insert(auditLogs).values({
        actorUserId: staff.user.id,
        action: "product_updated",
        entityType: "product",
        entityId: id,
        details: body,
      });
    });
    return this.detail(id);
  }

  /**
   * "Add product": a product the stock system doesn't send yet (or an unmatched SKU from the feed).
   * It starts hidden from shoppers with no stock; add photos, then switch "On website" on.
   */
  @Post("products")
  @UseGuards(MainAdminGuard)
  async create(@Staff() staff: StaffContext, @Body(new ZodPipe(createBody)) body: z.infer<typeof createBody>) {
    const [taken] = await this.db
      .select({ id: productVariants.id })
      .from(productVariants)
      .where(eq(productVariants.sku, body.sku));
    if (taken) throw new ConflictException(`SKU ${body.sku} is already on a product.`);
    const [category] = await this.db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.id, body.categoryId));
    if (!category) throw new BadRequestException("Choose a category.");
    if (body.salePrice && body.salePrice >= body.price)
      throw new BadRequestException("The sale price must be lower than the price.");
    const base =
      body.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 200) || "product";
    const clash = await this.db
      .select({ slug: products.slug })
      .from(products)
      .where(ilike(products.slug, `${base}%`));
    const slug = clash.some((row) => row.slug === base)
      ? `${base}-${body.sku.toLowerCase().replace(/[^a-z0-9]+/g, "")}`
      : base;
    const naira = (kobo: number) => (kobo / 100).toFixed(2);
    const selling = body.salePrice ?? body.price;
    const id = await this.db.transaction(async (tx) => {
      const [product] = await tx
        .insert(products)
        .values({
          categoryId: body.categoryId,
          name: body.name,
          syncedName: body.name,
          slug,
          basePrice: naira(selling),
          soldByWeight: body.soldByWeight,
          isActive: false,
          returnWindowHours: 168,
          lastEditedBy: staff.user.id,
        })
        .returning();
      const [variant] = await tx
        .insert(productVariants)
        .values({
          productId: product!.id,
          variantName: body.variantName || "Each",
          sku: body.sku,
          price: naira(selling),
          compareAtPrice: body.salePrice ? naira(body.price) : null,
          isDefault: true,
        })
        .returning();
      const branchRows = await tx
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.isActive, true), eq(branches.isMarketplace, false)));
      if (branchRows.length) {
        await tx
          .insert(inventory)
          .values(branchRows.map((b) => ({ branchId: b.id, productVariantId: variant!.id, quantityAvailable: 0 })));
      }
      await tx.insert(auditLogs).values({
        actorUserId: staff.user.id,
        action: "product_created",
        entityType: "product",
        entityId: product!.id,
        details: body,
      });
      return product!.id;
    });
    return { id };
  }

  /** "Delete product": gone from the shop and the admin lists; past orders keep it. */
  @Delete("products/:id")
  @UseGuards(MainAdminGuard)
  async remove(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.db
      .update(products)
      .set({ archivedAt: new Date(), isActive: false, dealRank: null, popularRank: null })
      .where(eq(products.id, id));
    await this.db
      .insert(auditLogs)
      .values({ actorUserId: staff.user.id, action: "product_deleted", entityType: "product", entityId: id });
    return { ok: true };
  }

  /** "Add photo". The first photo is the main one. */
  @Post("products/:id/photos")
  @UseInterceptors(FileInterceptor("photo", { limits: { fileSize: 5 * 1024 * 1024 } }))
  async addPhoto(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() file?: UploadedImage,
  ) {
    const [p] = await this.db.select().from(products).where(eq(products.id, id));
    if (!p) throw new NotFoundException("Product not found");
    const url = await saveImage(file, "products");
    await this.db.transaction(async (tx) => {
      const existing = await tx.select().from(productImages).where(eq(productImages.productId, id));
      if (existing.length === 0 && p.imageUrl) {
        // Keep the current card photo as the first gallery photo.
        await tx.insert(productImages).values({ productId: id, url: p.imageUrl, sortOrder: 0 });
      }
      if (existing.length >= 12) throw new BadRequestException("A product can have up to 12 photos.");
      await tx.insert(productImages).values({ productId: id, url, sortOrder: existing.length + 1 });
      if (!p.imageUrl) await tx.update(products).set({ imageUrl: url }).where(eq(products.id, id));
      await tx.update(products).set({ lastEditedBy: staff.user.id }).where(eq(products.id, id));
    });
    return this.detail(id);
  }

  @Delete("products/:id/photos/:photoId")
  async removePhoto(@Param("id", ParseUUIDPipe) id: string, @Param("photoId", ParseUUIDPipe) photoId: string) {
    const [image] = await this.db
      .select()
      .from(productImages)
      .where(and(eq(productImages.id, photoId), eq(productImages.productId, id)));
    if (!image) throw new NotFoundException("Photo not found");
    await this.db.delete(productImages).where(eq(productImages.id, photoId));
    const [first] = await this.db
      .select()
      .from(productImages)
      .where(eq(productImages.productId, id))
      .orderBy(asc(productImages.sortOrder))
      .limit(1);
    await this.db
      .update(products)
      .set({ imageUrl: first?.url ?? null })
      .where(eq(products.id, id));
    await removeImage(image.url);
    return this.detail(id);
  }

  // ---------- Categories ----------

  /** Top-level categories with their sub-category groups ("Kitchen", "Home", "Cleaning"). */
  @Get("categories")
  async categories(): Promise<AdminCategoryRow[]> {
    const all = await this.db.select().from(categories).orderBy(asc(categories.sortOrder), asc(categories.name));
    const productCounts = await this.db
      .select({ categoryId: products.categoryId, n: count() })
      .from(products)
      .where(isNull(products.archivedAt))
      .groupBy(products.categoryId);
    const countOf = new Map(productCounts.map((row) => [row.categoryId, row.n]));
    const childrenOf = (id: string) => all.filter((c) => c.parentId === id);
    const descendants = (id: string): string[] => childrenOf(id).flatMap((c) => [c.id, ...descendants(c.id)]);
    return all
      .filter((c) => c.parentId === null)
      .map((top) => {
        const ids = [top.id, ...descendants(top.id)];
        const groups = childrenOf(top.id).map((group) => ({
          id: group.id,
          name: group.name,
          subs: childrenOf(group.id).map((leaf) => ({ id: leaf.id, name: leaf.name })),
        }));
        const leaves = groups.reduce((n, g) => n + Math.max(g.subs.length, 1), 0);
        return {
          id: top.id,
          name: top.name,
          imageUrl: assetUrl(top.imageUrl),
          subCount: leaves,
          productCount: ids.reduce((n, id) => n + (countOf.get(id) ?? 0), 0),
          shown: top.isActive,
          groups,
        };
      });
  }

  @Post("categories")
  @UseGuards(MainAdminGuard)
  async addCategory(@Body(new ZodPipe(categoryBody)) body: z.infer<typeof categoryBody>) {
    let slug = slugify(body.name);
    const [clash] = await this.db.select({ id: categories.id }).from(categories).where(eq(categories.slug, slug));
    if (clash) slug = `${slug}-${Date.now().toString(36)}`;
    const [{ m } = { m: 0 }] = await this.db.select({ m: max(categories.sortOrder) }).from(categories);
    const [created] = await this.db
      .insert(categories)
      .values({
        name: body.name,
        slug,
        parentId: body.parentId ?? null,
        isActive: body.shown ?? true,
        sortOrder: (m ?? 0) + 1,
      })
      .returning();
    return { id: created!.id };
  }

  @Patch("categories/:id")
  @UseGuards(MainAdminGuard)
  async updateCategory(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(categoryPatch)) body: z.infer<typeof categoryPatch>,
  ) {
    await this.db
      .update(categories)
      .set({ ...(body.name ? { name: body.name } : {}), ...(body.shown !== undefined ? { isActive: body.shown } : {}) })
      .where(eq(categories.id, id));
    return { ok: true };
  }

  /** Drag to change the order in the menu. */
  @Post("categories/reorder")
  @UseGuards(MainAdminGuard)
  @HttpCode(200)
  async reorder(@Body(new ZodPipe(reorderBody)) body: z.infer<typeof reorderBody>) {
    await this.db.transaction(async (tx) => {
      for (const [index, id] of body.ids.entries())
        await tx
          .update(categories)
          .set({ sortOrder: index + 1 })
          .where(eq(categories.id, id));
    });
    return { ok: true };
  }

  @Post("categories/:id/image")
  @UseGuards(MainAdminGuard)
  @UseInterceptors(FileInterceptor("image", { limits: { fileSize: 5 * 1024 * 1024 } }))
  async categoryImage(@Param("id", ParseUUIDPipe) id: string, @UploadedFile() file?: UploadedImage) {
    const url = await saveImage(file, "categories");
    await this.db.update(categories).set({ imageUrl: url }).where(eq(categories.id, id));
    return { imageUrl: url };
  }

  /** "Delete category": only when nothing is filed under it. */
  @Delete("categories/:id")
  @UseGuards(MainAdminGuard)
  async deleteCategory(@Param("id", ParseUUIDPipe) id: string) {
    const ids = [id];
    for (let i = 0; i < ids.length; i += 1) {
      const kids = await this.db.select({ id: categories.id }).from(categories).where(eq(categories.parentId, ids[i]!));
      ids.push(...kids.map((k) => k.id));
    }
    const [used] = await this.db
      .select({ n: count() })
      .from(products)
      .where(and(inArray(products.categoryId, ids), isNull(products.archivedAt)));
    if ((used?.n ?? 0) > 0) throw new ConflictException(`Move its ${used!.n} products to another category first.`);
    await this.db.delete(categories).where(inArray(categories.id, ids.reverse()));
    return { ok: true };
  }

  static readonly or = or;
  static readonly sql = sql;
}
