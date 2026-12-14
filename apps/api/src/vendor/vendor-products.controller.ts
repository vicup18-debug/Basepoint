import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { categories } from "../db/schema";
import { ZodPipe } from "../common/validation";
import type { UploadedImage } from "../common/storage";
import { Vendor, VendorGuard, assertSelling, type VendorContext } from "./vendor.guard";
import {
  VendorProductsService,
  createBody,
  listQuery,
  updateBody,
  variantInput,
  variantPatch,
} from "./vendor-products.service";

const stockBody = z.object({ quantity: z.number().int().min(0).max(1_000_000) });
const visibleBody = z.object({ visible: z.boolean() });

/** The vendor's catalogue. Every call is scoped to the signed-in vendor's own products. */
@Controller("vendor")
@UseGuards(VendorGuard)
export class VendorProductsController {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly products: VendorProductsService,
  ) {}

  /** For the category picker. */
  @Get("categories")
  async categories() {
    const rows = await this.db
      .select({ id: categories.id, name: categories.name, parentId: categories.parentId })
      .from(categories)
      .where(eq(categories.isActive, true))
      .orderBy(asc(categories.sortOrder), asc(categories.name));
    return { categories: rows };
  }

  @Get("products")
  list(@Vendor() vendor: VendorContext, @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>) {
    return this.products.list(query, vendor.vendorId);
  }

  @Post("products")
  async create(@Vendor() vendor: VendorContext, @Body(new ZodPipe(createBody)) body: z.infer<typeof createBody>) {
    assertSelling(vendor);
    const id = await this.products.create(vendor.vendorId, vendor.user.id, body);
    return this.products.detail(id, vendor.vendorId);
  }

  @Get("products/:id")
  detail(@Vendor() vendor: VendorContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.products.detail(id, vendor.vendorId);
  }

  @Patch("products/:id")
  async update(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateBody)) body: z.infer<typeof updateBody>,
  ) {
    assertSelling(vendor);
    await this.products.update(vendor.vendorId, vendor.user.id, id, body);
    return this.products.detail(id, vendor.vendorId);
  }

  /** "Delete product": gone from the shop and from the vendor's list; past orders keep it. */
  @Delete("products/:id")
  async remove(@Vendor() vendor: VendorContext, @Param("id", ParseUUIDPipe) id: string) {
    assertSelling(vendor);
    await this.products.archive(vendor.vendorId, id);
    return { ok: true };
  }

  /** Show or hide an approved product without deleting it. */
  @Patch("products/:id/visibility")
  async visibility(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(visibleBody)) body: z.infer<typeof visibleBody>,
  ) {
    assertSelling(vendor);
    await this.products.setVisible(vendor.vendorId, id, body.visible);
    return this.products.detail(id, vendor.vendorId);
  }

  /** "Submit for review". */
  @Post("products/:id/submit")
  @HttpCode(200)
  async submit(@Vendor() vendor: VendorContext, @Param("id", ParseUUIDPipe) id: string) {
    assertSelling(vendor);
    await this.products.submit(vendor.vendorId, id);
    return this.products.detail(id, vendor.vendorId);
  }

  // ---------- options and stock ----------

  @Post("products/:id/variants")
  async addVariant(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(variantInput)) body: z.infer<typeof variantInput>,
  ) {
    assertSelling(vendor);
    await this.products.addVariant(vendor.vendorId, id, body);
    return this.products.detail(id, vendor.vendorId);
  }

  @Patch("products/:id/variants/:variantId")
  async updateVariant(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body(new ZodPipe(variantPatch)) body: z.infer<typeof variantPatch>,
  ) {
    assertSelling(vendor);
    await this.products.updateVariant(vendor.vendorId, id, variantId, body);
    return this.products.detail(id, vendor.vendorId);
  }

  /** Sets the number in stock (not "add"): what the vendor counts on the shelf. */
  @Put("products/:id/variants/:variantId/stock")
  async stock(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body(new ZodPipe(stockBody)) body: z.infer<typeof stockBody>,
  ) {
    assertSelling(vendor);
    await this.products.setStock(vendor.vendorId, id, variantId, body.quantity);
    return this.products.detail(id, vendor.vendorId);
  }

  // ---------- photos ----------

  @Post("products/:id/photos")
  @UseInterceptors(FileInterceptor("photo", { limits: { fileSize: 5 * 1024 * 1024 } }))
  async addPhoto(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @UploadedFile() file?: UploadedImage,
  ) {
    assertSelling(vendor);
    await this.products.addPhoto(vendor.vendorId, vendor.user.id, id, file);
    return this.products.detail(id, vendor.vendorId);
  }

  @Delete("products/:id/photos/:photoId")
  async removePhoto(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("photoId", ParseUUIDPipe) photoId: string,
  ) {
    assertSelling(vendor);
    await this.products.removePhoto(vendor.vendorId, id, photoId);
    return this.products.detail(id, vendor.vendorId);
  }
}
