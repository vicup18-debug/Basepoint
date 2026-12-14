import { Module } from "@nestjs/common";
import { PaymentsModule } from "../payments/payments.module";
import { VendorAuthController } from "./vendor-auth.controller";
import { VendorOnboardingController } from "./vendor-onboarding.controller";
import { MarketplaceOrdersService } from "./marketplace-orders.service";
import { VendorEarningsController } from "./vendor-earnings.controller";
import { VendorOrdersController } from "./vendor-orders.controller";
import { VendorProductsController } from "./vendor-products.controller";
import { VendorProductsService } from "./vendor-products.service";
import { MarketplaceService } from "./marketplace.service";
import { VendorGuard } from "./vendor.guard";
import { VendorService } from "./vendor.service";

/** The vendor portal's API: apply, sign in, get approved. Cookie: sidi_vendor. */
@Module({
  imports: [PaymentsModule],
  controllers: [
    VendorAuthController,
    VendorOnboardingController,
    VendorProductsController,
    VendorOrdersController,
    VendorEarningsController,
  ],
  providers: [VendorService, VendorGuard, VendorProductsService, MarketplaceService, MarketplaceOrdersService],
  exports: [VendorService, VendorProductsService, MarketplaceService, MarketplaceOrdersService],
})
export class VendorModule {}
