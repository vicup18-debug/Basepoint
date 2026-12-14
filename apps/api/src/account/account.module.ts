import { Module } from "@nestjs/common";
import { CatalogModule } from "../catalog/catalog.module";
import { AccountController } from "./account.controller";
import { AccountService } from "./account.service";

@Module({
  imports: [CatalogModule],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
