import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query } from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { CurrentUser, type SessionUser } from "../auth/session";
import { CheckoutService, couponErrorMessage } from "./checkout.service";
import { createOrderSchema, quoteSchema, type CreateOrderInput, type QuoteInput } from "./checkout.schemas";

const pickupQuery = z.object({
  addressId: z.string().uuid().optional(),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
});

@Controller()
export class CheckoutController {
  constructor(private readonly checkout: CheckoutService) {}

  @Get("areas")
  areas() {
    return this.checkout.listAreas();
  }

  /** "Choose a branch" on Checkout 1: Pickup, nearest to the shopper's address first. */
  @Get("checkout/pickup-branches")
  pickupBranches(
    @Query(new ZodPipe(pickupQuery)) query: z.infer<typeof pickupQuery>,
    @CurrentUser() user: SessionUser | null,
  ) {
    return this.checkout.pickupBranches(user, query);
  }

  @Get("promotions/:code")
  async promotion(@Param("code") code: string, @CurrentUser() user: SessionUser | null) {
    const result = await this.checkout.findCoupon(code, user?.id ?? null);
    if ("error" in result)
      throw new NotFoundException({ code: result.error, message: couponErrorMessage(result.error) });
    return result.coupon;
  }

  @Post("checkout/quote")
  @HttpCode(200)
  async quote(@Body(new ZodPipe(quoteSchema)) body: QuoteInput, @CurrentUser() user: SessionUser | null) {
    const { promotionId: _promotionId, ...quote } = await this.checkout.quote(body, user?.id ?? null);
    return { ...quote, couponMessage: quote.couponError ? couponErrorMessage(quote.couponError) : null };
  }

  @Post("orders")
  createOrder(@Body(new ZodPipe(createOrderSchema)) body: CreateOrderInput, @CurrentUser() user: SessionUser | null) {
    return this.checkout.createOrder(body, user);
  }
}
