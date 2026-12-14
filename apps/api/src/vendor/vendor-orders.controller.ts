import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { Vendor, VendorGuard, assertSelling, type VendorContext } from "./vendor.guard";
import { MarketplaceOrdersService, declineBody, orderListQuery } from "./marketplace-orders.service";

/** A shop's orders: accept, decline, mark packed. Always scoped to the signed-in shop. */
@Controller("vendor/orders")
@UseGuards(VendorGuard)
export class VendorOrdersController {
  constructor(private readonly orders: MarketplaceOrdersService) {}

  @Get()
  list(@Vendor() vendor: VendorContext, @Query(new ZodPipe(orderListQuery)) query: z.infer<typeof orderListQuery>) {
    return this.orders.list(query, vendor.vendorId);
  }

  @Get(":id")
  detail(@Vendor() vendor: VendorContext, @Param("id", ParseUUIDPipe) id: string) {
    return this.orders.detail(id, vendor.vendorId);
  }

  @Post(":id/accept")
  @HttpCode(200)
  async accept(@Vendor() vendor: VendorContext, @Param("id", ParseUUIDPipe) id: string) {
    assertSelling(vendor);
    await this.orders.accept(vendor.vendorId, id);
    return this.orders.detail(id, vendor.vendorId);
  }

  /** "I can't fill this": the shopper is refunded this shop's part and the stock goes back. */
  @Post(":id/decline")
  @HttpCode(200)
  async decline(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(declineBody)) body: z.infer<typeof declineBody>,
  ) {
    assertSelling(vendor);
    await this.orders.decline(vendor.vendorId, id, body.reason);
    return this.orders.detail(id, vendor.vendorId);
  }

  /** "Ready for pickup": the dispatch company is told to collect it. */
  @Post(":id/packed")
  @HttpCode(200)
  async packed(@Vendor() vendor: VendorContext, @Param("id", ParseUUIDPipe) id: string) {
    assertSelling(vendor);
    await this.orders.markPacked(vendor.vendorId, id);
    return this.orders.detail(id, vendor.vendorId);
  }
}
