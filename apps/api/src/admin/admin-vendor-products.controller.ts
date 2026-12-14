import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { MessagingService } from "../messaging/messaging.service";
import { MarketplaceService } from "../vendor/marketplace.service";
import { VendorProductsService, listQuery } from "../vendor/vendor-products.service";
import { VendorService } from "../vendor/vendor.service";
import { MainAdminGuard, Staff, StaffGuard, type StaffContext } from "./staff";

const reasonBody = z.object({
  reason: z.string().trim().min(5, "Tell the vendor what to fix (at least 5 characters).").max(255),
});
const configBody = z
  .object({
    live: z.boolean(),
    defaultCommissionBps: z.number().int().min(0).max(5000),
    deliveryFeeKobo: z.number().int().min(0).max(1_000_000),
    unpaidExpiryMinutes: z.number().int().min(5).max(1440),
    vendorAcceptHours: z.number().int().min(1).max(168),
    returnWindowDays: z.number().int().min(0).max(60),
    minPayoutKobo: z.number().int().min(0).max(100_000_000),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, "Nothing to change.");

/** Reviewing vendors' products. Main admin only: it decides what shoppers can buy. */
@Controller("admin/vendor-products")
@UseGuards(StaffGuard, MainAdminGuard)
export class AdminVendorProductsController {
  constructor(
    private readonly products: VendorProductsService,
    private readonly vendors: VendorService,
    private readonly messaging: MessagingService,
  ) {}

  /** The review queue (ask for status=pending_review: oldest first). */
  @Get()
  list(@Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>) {
    return this.products.list(query);
  }

  @Get(":id")
  detail(@Param("id", ParseUUIDPipe) id: string) {
    return this.products.detail(id);
  }

  @Post(":id/approve")
  @HttpCode(200)
  async approve(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    const before = await this.products.detail(id);
    await this.products.approve(staff.user.id, id);
    await this.tell(before.vendor?.id, "Your product is approved", `“${before.name}” has been approved.`);
    return this.products.detail(id);
  }

  @Post(":id/reject")
  @HttpCode(200)
  async reject(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reasonBody)) body: z.infer<typeof reasonBody>,
  ) {
    const before = await this.products.detail(id);
    await this.products.reject(staff.user.id, id, body.reason);
    await this.tell(
      before.vendor?.id,
      "Your product needs changes",
      `“${before.name}” wasn't approved: ${body.reason}. Fix it in the vendor portal and submit it again.`,
    );
    return this.products.detail(id);
  }

  private async tell(vendorId: string | undefined, subject: string, text: string): Promise<void> {
    if (!vendorId) return;
    const owner = await this.vendors.ownerOf(vendorId);
    if (owner?.email) await this.messaging.email({ to: owner.email, subject, text }).catch(() => undefined);
  }
}

/** The master switch: until it is on, approved vendor products stay hidden from shoppers. */
@Controller("admin/marketplace")
@UseGuards(StaffGuard, MainAdminGuard)
export class AdminMarketplaceController {
  constructor(private readonly marketplace: MarketplaceService) {}

  /** The switch and the marketplace's rules (commission, delivery fee, how long things may wait). */
  @Get()
  get() {
    return this.marketplace.config();
  }

  @Put()
  set(@Staff() staff: StaffContext, @Body(new ZodPipe(configBody)) body: z.infer<typeof configBody>) {
    return this.marketplace.update(body, staff.user.id);
  }
}
