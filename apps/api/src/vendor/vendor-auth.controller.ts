import { randomBytes } from "node:crypto";
import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
  BadRequestException,
} from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import type { Response } from "express";
import { z } from "zod";
import { normalisePhone } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { users, vendorMembers, vendors } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { RateLimiter } from "../common/rate-limit";
import { SessionService, type AuthedRequest, type SessionUser } from "../auth/session";
import { hashPassword, verifyPassword } from "../auth/crypto";
import { checkPassword } from "../auth/auth.service";
import { Vendor, VendorGuard, type VendorContext } from "./vendor.guard";
import { VendorService, isUniqueViolation, slugify } from "./vendor.service";

const applySchema = z.object({
  ownerName: z.string().trim().min(2, "Enter your full name.").max(150),
  email: z.string().trim().email("Enter a valid email address.").max(150),
  phone: z.string().trim().min(7, "Enter a valid Nigerian phone number.").max(20),
  password: z.string().min(1).max(200),
  businessName: z.string().trim().min(2, "Enter your shop name.").max(150),
  state: z.string().trim().min(2).max(60).optional(),
  city: z.string().trim().min(2).max(100).optional(),
});
const signInSchema = z.object({
  email: z.string().trim().email("Enter your email.").max(150),
  password: z.string().min(1).max(200),
});

/** Vendor sign-up (an application, reviewed by staff), sign-in and "who am I". */
@Controller("vendor")
export class VendorAuthController {
  // In memory, like the other limiters: move to Redis when the API runs on more than one machine.
  private readonly signInLimiter = new RateLimiter(10, 15 * 60_000);
  // VENDOR_APPLY_LIMIT is only for repeated local test runs; the default is right for production.
  private readonly applyLimiter = new RateLimiter(Number(process.env.VENDOR_APPLY_LIMIT) || 10, 60 * 60_000);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly sessions: SessionService,
    private readonly vendorService: VendorService,
  ) {}

  /**
   * "Sell on Base Point": creates the owner's account, the shop (status "applied") and signs them in
   * so they can finish onboarding. It never touches an existing account: an email that is
   * already registered (shopper, staff or vendor) is refused, so nobody can take over an account.
   */
  @Post("auth/apply")
  async apply(
    @Body(new ZodPipe(applySchema)) body: z.infer<typeof applySchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    checkPassword(body.password);
    const phone = normalisePhone(body.phone);
    if (!phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
    this.applyLimiter.hit(request.ip ?? "?", "Too many applications from this connection. Try again later.");
    const email = body.email.toLowerCase();
    const passwordHash = await hashPassword(body.password);
    const taken = new ConflictException("An account with this email already exists. Sign in instead.");

    let created: { user: SessionUser; vendorId: string };
    try {
      created = await this.db.transaction(async (tx) => {
        const [existing] = await tx.select({ id: users.id }).from(users).where(eq(users.email, email));
        if (existing) throw taken;
        const [user] = await tx
          .insert(users)
          .values({ fullName: body.ownerName, email, passwordHash, role: "vendor" })
          .returning();
        let slug = slugify(body.businessName);
        const [clash] = await tx.select({ id: vendors.id }).from(vendors).where(eq(vendors.slug, slug));
        if (clash) slug = `${slug.slice(0, 55)}-${randomBytes(2).toString("hex")}`;
        const [vendor] = await tx
          .insert(vendors)
          .values({ name: body.businessName, slug, phone, email, state: body.state, city: body.city })
          .returning();
        await tx.insert(vendorMembers).values({ vendorId: vendor!.id, userId: user!.id, role: "owner" });
        return { user: user!, vendorId: vendor!.id };
      });
    } catch (error) {
      if (isUniqueViolation(error, "email")) throw taken;
      throw error;
    }
    await this.sessions.create(created.user.id, response, request.headers["user-agent"], "vendor");
    return this.sessionDto(created.user, created.vendorId, "owner");
  }

  /** Email and password. Shopper and staff accounts can't sign in here, and vice versa. */
  @Post("auth/sign-in")
  @HttpCode(200)
  async signIn(
    @Body(new ZodPipe(signInSchema)) body: z.infer<typeof signInSchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const email = body.email.toLowerCase();
    const key = `${request.ip ?? "?"}:${email}`;
    this.signInLimiter.hit(key);
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    const passwordOk = user ? await verifyPassword(body.password, user.passwordHash) : false;
    const [member] =
      user && passwordOk && user.isActive && user.role === "vendor"
        ? await this.db
            .select({ vendorId: vendorMembers.vendorId, role: vendorMembers.role })
            .from(vendorMembers)
            .where(eq(vendorMembers.userId, user.id))
            .orderBy(asc(vendorMembers.createdAt))
            .limit(1)
        : [];
    if (!user || !member) throw new UnauthorizedException("That email and password don't match a vendor account.");
    this.signInLimiter.reset(key);
    await this.sessions.create(user.id, response, request.headers["user-agent"], "vendor");
    await this.db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, user.id));
    return this.sessionDto(user, member.vendorId, member.role);
  }

  @Post("auth/sign-out")
  @HttpCode(200)
  async signOut(@Req() request: AuthedRequest, @Res({ passthrough: true }) response: Response) {
    await this.sessions.destroy(request.vendorSessionId, response, "vendor");
    return { ok: true };
  }

  /** The portal's top bar and the onboarding checklist. */
  @Get("me")
  @UseGuards(VendorGuard)
  me(@Vendor() vendor: VendorContext) {
    return this.sessionDto(vendor.user, vendor.vendorId, vendor.memberRole);
  }

  private async sessionDto(user: SessionUser, vendorId: string, memberRole: string) {
    const state = await this.vendorService.onboarding(vendorId);
    return {
      user: { id: user.id, fullName: user.fullName, email: user.email ?? "", role: memberRole },
      vendor: this.vendorService.vendorDto(state.vendor),
      onboarding: {
        missing: state.missing,
        canSubmit: state.canSubmit,
        documents: state.docs.map((doc) => this.vendorService.documentDto(doc)),
        bankAccount: state.activeBank ? this.vendorService.bankDto(state.activeBank) : null,
        pendingBankAccount: state.pendingBank ? this.vendorService.bankDto(state.pendingBank) : null,
      },
    };
  }
}
