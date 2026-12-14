import { Controller, Get, HttpCode, Post, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { PayoutsService, payoutListQuery } from "../payments/payouts.service";
import { Vendor, VendorGuard, assertOwner, assertSelling, type VendorContext } from "./vendor.guard";

const pageQuery = z.object({ page: z.coerce.number().int().min(1).default(1) });

/** A shop's own money: what it has earned, what it can withdraw, and its payouts. Always the signed-in shop's. */
@Controller("vendor")
@UseGuards(VendorGuard)
export class VendorEarningsController {
  constructor(private readonly payouts: PayoutsService) {}

  @Get("earnings")
  overview(@Vendor() vendor: VendorContext) {
    return this.payouts.overview(vendor.vendorId);
  }

  @Get("earnings/entries")
  entries(@Vendor() vendor: VendorContext, @Query(new ZodPipe(pageQuery)) query: z.infer<typeof pageQuery>) {
    return this.payouts.entries(vendor.vendorId, query.page);
  }

  @Get("payouts")
  list(@Vendor() vendor: VendorContext, @Query(new ZodPipe(payoutListQuery)) query: z.infer<typeof payoutListQuery>) {
    return this.payouts.list(query, vendor.vendorId);
  }

  /** "Withdraw": sends the whole available balance to the shop's payout account. Owner only. */
  @Post("payouts")
  @HttpCode(201)
  async withdraw(@Vendor() vendor: VendorContext) {
    assertOwner(vendor);
    assertSelling(vendor);
    const payout = await this.payouts.request(vendor.vendorId, vendor.user.id);
    return { status: payout.status, overview: await this.payouts.overview(vendor.vendorId) };
  }
}
