import { Global, Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { SessionMiddleware, SessionService, SignedInGuard } from "./session";

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthService, SessionService, SessionMiddleware, SignedInGuard],
  exports: [AuthService, SessionService, SessionMiddleware, SignedInGuard],
})
export class AuthModule {}
