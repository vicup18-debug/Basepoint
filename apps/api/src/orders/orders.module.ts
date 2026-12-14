import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { PaymentsModule } from "../payments/payments.module";
import { OrdersController } from "./orders.controller";
import { OrdersService } from "./orders.service";
import { FulfilmentService } from "./fulfilment.service";

@Module({
  imports: [CatalogModule, PaymentsModule],
  controllers: [OrdersController],
  providers: [OrdersService, FulfilmentService],
  exports: [OrdersService, FulfilmentService],
})
export class OrdersModule {}
