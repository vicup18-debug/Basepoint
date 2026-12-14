import { Controller, Get, Module, type MiddlewareConsumer, type NestModule } from "@nestjs/common";
import { DatabaseModule } from "./db/database.module";
import { MessagingModule } from "./messaging/messaging.service";
import { NotificationsModule } from "./notifications/notifications.service";
import { AuthModule } from "./auth/auth.module";
import { SessionMiddleware } from "./auth/session";
import { CatalogModule } from "./catalog/catalog.module";
import { CheckoutModule } from "./checkout/checkout.module";
import { AccountModule } from "./account/account.module";
import { OrdersModule } from "./orders/orders.module";
import { AdminModule } from "./admin/admin.module";
import { SettingsModule } from "./settings/settings.service";
import { AlertsModule } from "./alerts/alerts.service";
import { RiderModule } from "./rider/rider.module";
import { VendorModule } from "./vendor/vendor.module";

@Controller("health")
class HealthController {
  @Get()
  health() {
    return { status: "ok" };
  }
}

@Module({
  imports: [
    DatabaseModule,
    SettingsModule,
    MessagingModule,
    AlertsModule,
    NotificationsModule,
    AuthModule,
    CatalogModule,
    CheckoutModule,
    AccountModule,
    OrdersModule,
    AdminModule,
    RiderModule,
    VendorModule,
  ],
  controllers: [HealthController],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(SessionMiddleware).forRoutes("*");
  }
}
