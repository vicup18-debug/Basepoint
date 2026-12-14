import {
  Controller,
  Get,
  Headers,
  HttpCode,
  Logger,
  Param,
  Post,
  Req,
  UnauthorizedException,
  type RawBodyRequest,
} from "@nestjs/common";
import type { Request } from "express";
import { PaymentsService } from "./payments.service";
import { PayoutsService } from "./payouts.service";
import { PaystackClient, type PaystackTransaction } from "./paystack.client";

/**
 * The reference is the shopper's proof of the attempt: it is random, and only the
 * shopper's browser (via Paystack's redirect) and the order's own tracking page see it.
 */
@Controller("payments")
export class PaymentsController {
  private readonly logger = new Logger("PaystackWebhook");

  constructor(
    private readonly payments: PaymentsService,
    private readonly paystack: PaystackClient,
    private readonly payouts: PayoutsService,
  ) {}

  @Get(":reference")
  status(@Param("reference") reference: string) {
    return this.payments.status(reference);
  }

  @Post(":reference/retry")
  @HttpCode(200)
  retry(@Param("reference") reference: string) {
    return this.payments.retry(reference);
  }

  /** Set this URL as the webhook on the Paystack dashboard (Settings > API Keys & Webhooks). */
  @Post("paystack/webhook")
  @HttpCode(200)
  async webhook(@Req() request: RawBodyRequest<Request>, @Headers("x-paystack-signature") signature?: string) {
    if (!request.rawBody || !this.paystack.isValidSignature(request.rawBody, signature)) {
      throw new UnauthorizedException("Invalid signature");
    }
    const event = request.body as { event?: string; data?: PaystackTransaction & { reason?: string } };
    if (event.event === "charge.success" && event.data) {
      await this.payments.confirm(event.data);
    } else if (event.event?.startsWith("transfer.") && event.data) {
      // The final result of a payout to a shop.
      await this.payouts.onTransferEvent(event.event, event.data);
    } else {
      this.logger.log(`Ignored ${event.event ?? "unknown"} event`);
    }
    return { received: true };
  }
}
