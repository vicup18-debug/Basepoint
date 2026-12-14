import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { PaymentsModule } from "../payments/payments.module";
import { CheckoutController } from "./checkout.controller";
import { CheckoutService } from "./checkout.service";
import { MarketplaceCheckoutService } from "./marketplace-checkout.service";

@Module({
  imports: [CatalogModule, PaymentsModule],
  controllers: [CheckoutController],
  providers: [CheckoutService, MarketplaceCheckoutService],
})
export class CheckoutModule {}
