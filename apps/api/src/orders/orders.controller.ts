import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { CurrentUser, SignedInGuard, type SessionUser } from "../auth/session";
import { OrdersService } from "./orders.service";

const listQuery = z.object({ tab: z.enum(["active", "delivered", "cancelled"]).default("active") });
const statusSchema = z.object({
  status: z.enum(["packed", "ready_for_pickup", "dispatched", "delivered", "cancelled"]),
  riderId: z.string().uuid().optional(),
});
const orderNumber = (value: string) => value.toUpperCase().slice(0, 30);

@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get("me/orders")
  @UseGuards(SignedInGuard)
  list(@CurrentUser() user: SessionUser, @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>) {
    return this.orders.list(user, query.tab);
  }

  @Get("me/orders/:orderNumber")
  @UseGuards(SignedInGuard)
  detail(@CurrentUser() user: SessionUser, @Param("orderNumber") number: string) {
    return this.orders.detail(user, orderNumber(number));
  }

  @Post("me/orders/:orderNumber/reorder")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  reorder(@CurrentUser() user: SessionUser, @Param("orderNumber") number: string) {
    return this.orders.reorder(user, orderNumber(number));
  }

  @Post("me/orders/:orderNumber/cancel")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  cancel(@CurrentUser() user: SessionUser, @Param("orderNumber") number: string) {
    return this.orders.cancel(user, orderNumber(number));
  }

  /** "Thank you, Ada. Your order is in." after paying, for guests too (the reference proves the order is theirs). */
  @Get("payments/:reference/order")
  byPayment(@Param("reference") reference: string) {
    return this.orders.detailByReference(reference.slice(0, 120));
  }

  /** The Home banner and the sidebar's Orders badge. */
  @Get("me/active-order")
  async active(@CurrentUser() user: SessionUser | null) {
    if (!user) return { order: null, activeCount: 0 };
    const [order, activeCount] = await Promise.all([this.orders.activeOrder(user), this.orders.activeCount(user)]);
    return { order, activeCount };
  }

  /**
   * Staff: move an order along (packed, dispatched with a rider, ready for pickup, delivered).
   * The admin dashboard isn't designed yet; until it is, staff use this from a tool such as curl.
   */
  @Post("staff/orders/:orderNumber/status")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  updateStatus(
    @CurrentUser() user: SessionUser,
    @Param("orderNumber") number: string,
    @Body(new ZodPipe(statusSchema)) body: z.infer<typeof statusSchema>,
  ) {
    return this.orders.updateStatus(user, orderNumber(number), body);
  }
}
