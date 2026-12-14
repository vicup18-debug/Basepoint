import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { AuthService } from "../auth/auth.service";
import { CurrentUser, SignedInGuard, type AuthedRequest, type SessionUser } from "../auth/session";
import { addressSchema, type AddressInputParsed } from "../checkout/checkout.schemas";
import { AccountService } from "./account.service";
import { loadShopper } from "./shopper";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";

const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name.").max(150),
  email: z.union([z.string().trim().email("Enter a valid email address.").max(150), z.literal("")]).optional(),
});
const passwordSchema = z.object({
  currentPassword: z.string().max(200).optional(),
  newPassword: z.string().min(1).max(200),
});
const phoneSchema = z.object({ phone: z.string().trim().min(7).max(20) });
const phoneVerifySchema = z.object({ phone: z.string().trim().min(7).max(20), code: z.string().trim().min(4).max(10) });
const notificationsSchema = z.object({
  sms: z.boolean().optional(),
  whatsapp: z.boolean().optional(),
  email: z.boolean().optional(),
  deals: z.boolean().optional(),
});
const mergeSchema = z.object({ productIds: z.array(z.string().uuid()).max(200) });

@Controller("me")
export class AccountController {
  constructor(
    private readonly account: AccountService,
    private readonly auth: AuthService,
    @InjectDb() private readonly db: Database,
  ) {}

  /** Who is signed in (null for guests). */
  @Get()
  async me(@CurrentUser() user: SessionUser | null) {
    return { shopper: user ? await loadShopper(this.db, user.id) : null };
  }

  @Get("account")
  @UseGuards(SignedInGuard)
  overview(@CurrentUser() user: SessionUser) {
    return this.account.account(user);
  }

  @Patch("profile")
  @UseGuards(SignedInGuard)
  profile(@CurrentUser() user: SessionUser, @Body(new ZodPipe(profileSchema)) body: z.infer<typeof profileSchema>) {
    return this.account.updateProfile(user, body);
  }

  @Post("password")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  password(
    @CurrentUser() user: SessionUser,
    @Req() request: AuthedRequest,
    @Body(new ZodPipe(passwordSchema)) body: z.infer<typeof passwordSchema>,
  ) {
    return this.account.changePassword(user, body, request.sessionId);
  }

  @Post("phone/code")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  phoneCode(@CurrentUser() user: SessionUser, @Body(new ZodPipe(phoneSchema)) body: z.infer<typeof phoneSchema>) {
    return this.auth.requestPhoneChange(user, body.phone);
  }

  @Post("phone/verify")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  phoneVerify(
    @CurrentUser() user: SessionUser,
    @Body(new ZodPipe(phoneVerifySchema)) body: z.infer<typeof phoneVerifySchema>,
  ) {
    return this.auth.confirmPhoneChange(user, body);
  }

  @Patch("notifications")
  @UseGuards(SignedInGuard)
  notifications(
    @CurrentUser() user: SessionUser,
    @Body(new ZodPipe(notificationsSchema)) body: z.infer<typeof notificationsSchema>,
  ) {
    return this.account.updateNotifications(user, body);
  }

  @Get("addresses")
  addresses(@CurrentUser() user: SessionUser | null) {
    return user ? this.account.addresses(user) : [];
  }

  @Post("addresses")
  @UseGuards(SignedInGuard)
  addAddress(@CurrentUser() user: SessionUser, @Body(new ZodPipe(addressSchema)) body: AddressInputParsed) {
    return this.account.addAddress(user, body);
  }

  @Put("addresses/:id")
  @UseGuards(SignedInGuard)
  updateAddress(
    @CurrentUser() user: SessionUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(addressSchema)) body: AddressInputParsed,
  ) {
    return this.account.updateAddress(user, id, body);
  }

  @Delete("addresses/:id")
  @UseGuards(SignedInGuard)
  deleteAddress(@CurrentUser() user: SessionUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.account.deleteAddress(user, id);
  }

  @Post("addresses/:id/default")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  defaultAddress(@CurrentUser() user: SessionUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.account.setDefaultAddress(user, id);
  }

  @Delete("cards/:id")
  @UseGuards(SignedInGuard)
  removeCard(@CurrentUser() user: SessionUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.account.removeCard(user, id);
  }

  @Post("cards/:id/default")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  defaultCard(@CurrentUser() user: SessionUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.account.setDefaultCard(user, id);
  }

  @Get("saved")
  @UseGuards(SignedInGuard)
  saved(@CurrentUser() user: SessionUser) {
    return this.account.savedItems(user);
  }

  @Put("saved/:productId")
  @UseGuards(SignedInGuard)
  save(@CurrentUser() user: SessionUser, @Param("productId", ParseUUIDPipe) productId: string) {
    return this.account.save(user, productId);
  }

  @Delete("saved/:productId")
  @UseGuards(SignedInGuard)
  unsave(@CurrentUser() user: SessionUser, @Param("productId", ParseUUIDPipe) productId: string) {
    return this.account.unsave(user, productId);
  }

  @Post("saved/merge")
  @HttpCode(200)
  @UseGuards(SignedInGuard)
  merge(@CurrentUser() user: SessionUser, @Body(new ZodPipe(mergeSchema)) body: z.infer<typeof mergeSchema>) {
    return this.account.mergeSaved(user, body.productIds);
  }
}
