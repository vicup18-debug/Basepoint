import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { MarketplaceOrdersService, orderListQuery } from "../vendor/marketplace-orders.service";
import { MainAdminGuard, Staff, StaffGuard, type StaffContext } from "./staff";

/** Every shop's parts of marketplace orders, for the main admin: where to collect from and deliver to, and the dispatch steps. */
@Controller("admin/marketplace-orders")
@UseGuards(StaffGuard, MainAdminGuard)
export class AdminMarketplaceOrdersController {
  constructor(private readonly orders: MarketplaceOrdersService) {}

  @Get()
  list(@Query(new ZodPipe(orderListQuery)) query: z.infer<typeof orderListQuery>) {
    return this.orders.list(query);
  }

  @Get(":id")
  detail(@Param("id", ParseUUIDPipe) id: string) {
    return this.orders.detail(id);
  }

  /** The dispatch company has collected the parcel from the shop. */
  @Post(":id/picked-up")
  @HttpCode(200)
  async pickedUp(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.orders.markPickedUp(staff.user.id, id);
    return this.orders.detail(id);
  }

  /** The parcel has reached the customer. This starts the clock on the shop's payment. */
  @Post(":id/delivered")
  @HttpCode(200)
  async delivered(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.orders.markDelivered(staff.user.id, id);
    return this.orders.detail(id);
  }
}
