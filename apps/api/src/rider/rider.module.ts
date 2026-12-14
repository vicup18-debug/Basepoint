import {
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { RateLimiter } from "../common/rate-limit";
import { CurrentRider, SessionService, type AuthedRequest, type SessionUser } from "../auth/session";
import { OrdersModule } from "../orders/orders.module";
import { RiderService } from "./rider.service";

const phoneBody = z.object({ phone: z.string().trim().min(7).max(20) });
const verifyBody = z.object({ phone: z.string().trim().min(7).max(20), code: z.string().trim().min(4).max(10) });
const dutyBody = z.object({ onDuty: z.boolean() });
const deliveredBody = z.object({
  // Transfer or POS only: dispatch riders don't take cash.
  method: z.enum(["transfer", "card"]).optional(),
  handedTo: z.enum(["customer", "someone_else"]).default("customer"),
});
const problemBody = z.object({
  reason: z.enum(["not_answering", "wrong_address", "refused", "other"]),
  note: z.string().trim().max(255).optional(),
});

/** Signed in to the rider app (sidi_rider cookie). */
@Injectable()
class RiderGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const user = ctx.switchToHttp().getRequest<AuthedRequest>().rider;
    if (!user) throw new UnauthorizedException("Please sign in.");
    return true;
  }
}

@Controller("rider")
class RiderController {
  private readonly limiter = new RateLimiter(20, 10 * 60_000);

  constructor(
    private readonly riders: RiderService,
    private readonly sessions: SessionService,
  ) {}

  @Post("auth/start")
  @HttpCode(200)
  start(@Body(new ZodPipe(phoneBody)) body: z.infer<typeof phoneBody>, @Req() request: AuthedRequest) {
    this.limiter.hit(request.ip ?? "?");
    return this.riders.start(body.phone);
  }

  @Post("auth/verify")
  @HttpCode(200)
  async verify(
    @Body(new ZodPipe(verifyBody)) body: z.infer<typeof verifyBody>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const user = await this.riders.verify(body.phone, body.code);
    await this.sessions.create(user.id, response, request.headers["user-agent"], "rider");
    // "Verify and start": signing in starts the shift.
    return this.riders.duty(user, true);
  }

  @Post("auth/sign-out")
  @HttpCode(200)
  async signOut(@Req() request: AuthedRequest, @Res({ passthrough: true }) response: Response) {
    if (request.rider) await this.riders.goOffDuty(request.rider);
    await this.sessions.destroy(request.riderSessionId, response, "rider");
    return { ok: true };
  }

  @Get("home")
  @UseGuards(RiderGuard)
  home(@CurrentRider() user: SessionUser) {
    return this.riders.home(user);
  }

  @Post("duty")
  @HttpCode(200)
  @UseGuards(RiderGuard)
  duty(@CurrentRider() user: SessionUser, @Body(new ZodPipe(dutyBody)) body: z.infer<typeof dutyBody>) {
    return this.riders.duty(user, body.onDuty);
  }

  @Get("deliveries/:orderId")
  @UseGuards(RiderGuard)
  delivery(@CurrentRider() user: SessionUser, @Param("orderId", ParseUUIDPipe) orderId: string) {
    return this.riders.delivery(user, orderId);
  }

  @Post("deliveries/:orderId/accept")
  @HttpCode(200)
  @UseGuards(RiderGuard)
  accept(@CurrentRider() user: SessionUser, @Param("orderId", ParseUUIDPipe) orderId: string) {
    return this.riders.accept(user, orderId);
  }

  @Post("deliveries/:orderId/at-branch")
  @HttpCode(200)
  @UseGuards(RiderGuard)
  atBranch(@CurrentRider() user: SessionUser, @Param("orderId", ParseUUIDPipe) orderId: string) {
    return this.riders.atBranch(user, orderId);
  }

  @Post("deliveries/:orderId/start")
  @HttpCode(200)
  @UseGuards(RiderGuard)
  startDelivery(@CurrentRider() user: SessionUser, @Param("orderId", ParseUUIDPipe) orderId: string) {
    return this.riders.startDelivery(user, orderId);
  }

  @Post("deliveries/:orderId/delivered")
  @HttpCode(200)
  @UseGuards(RiderGuard)
  delivered(
    @CurrentRider() user: SessionUser,
    @Param("orderId", ParseUUIDPipe) orderId: string,
    @Body(new ZodPipe(deliveredBody)) body: z.infer<typeof deliveredBody>,
  ) {
    return this.riders.delivered(user, orderId, body);
  }

  @Post("deliveries/:orderId/problem")
  @HttpCode(200)
  @UseGuards(RiderGuard)
  problem(
    @CurrentRider() user: SessionUser,
    @Param("orderId", ParseUUIDPipe) orderId: string,
    @Body(new ZodPipe(problemBody)) body: z.infer<typeof problemBody>,
  ) {
    return this.riders.problem(user, orderId, body.reason, body.note);
  }

  @Get("history")
  @UseGuards(RiderGuard)
  history(@CurrentRider() user: SessionUser, @Query("range") range?: string) {
    return this.riders.history(user, range === "week" ? "week" : "today");
  }

  @Get("account")
  @UseGuards(RiderGuard)
  account(@CurrentRider() user: SessionUser) {
    return this.riders.account(user);
  }
}

/** The rider app (apps/rider), for riders from the dispatch companies, on their phones. */
@Module({
  imports: [OrdersModule],
  controllers: [RiderController],
  providers: [RiderService, RiderGuard],
})
export class RiderModule {}
