import { Module } from "@nestjs/common";
import { PaymentsController } from "./payments.controller";
import { PaymentsService } from "./payments.service";
import { PayoutsService } from "./payouts.service";
import { PaystackClient } from "./paystack.client";

@Module({
  controllers: [PaymentsController],
  providers: [PaymentsService, PayoutsService, PaystackClient],
  exports: [PaymentsService, PayoutsService, PaystackClient],
})
export class PaymentsModule {}
