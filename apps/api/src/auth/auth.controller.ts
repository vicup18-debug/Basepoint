import { Body, Controller, Get, HttpCode, Post, Req, Res } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { AuthService } from "./auth.service";
import { CurrentUser, type AuthedRequest, type SessionUser } from "./session";

const startSchema = z.object({ identifier: z.string().trim().min(3).max(150) });
const signUpSchema = z.object({
  phone: z.string().trim().min(7).max(20),
  fullName: z.string().trim().min(2, "Enter your full name.").max(150),
  email: z.union([z.string().trim().email("Enter a valid email address.").max(150), z.literal("")]).optional(),
  marketingOptIn: z.boolean().optional(),
});
const phoneSchema = z.object({ phone: z.string().trim().min(7).max(20) });
const verifySchema = z.object({ phone: z.string().trim().min(7).max(20), code: z.string().trim().min(4).max(10) });
const passwordSchema = z.object({ email: z.string().trim().email().max(150), password: z.string().min(1).max(200) });
const forgotSchema = z.object({ email: z.string().trim().email("Enter a valid email address.").max(150) });
const resetSchema = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(200) });
const googleSchema = z.object({ code: z.string().min(10).max(2000) });

const client = (request: AuthedRequest) => ({
  ip: request.ip ?? "unknown",
  userAgent: request.headers["user-agent"],
});

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  /** Which sign-in options are switched on (Google needs keys). */
  @Get("config")
  config() {
    return this.auth.config();
  }

  @Post("start")
  @HttpCode(200)
  start(@Body(new ZodPipe(startSchema)) body: z.infer<typeof startSchema>, @Req() request: AuthedRequest) {
    return this.auth.start(body.identifier, client(request));
  }

  @Post("sign-up")
  @HttpCode(200)
  signUp(@Body(new ZodPipe(signUpSchema)) body: z.infer<typeof signUpSchema>, @Req() request: AuthedRequest) {
    return this.auth.createAccount({ ...body, email: body.email || undefined }, client(request));
  }

  @Post("resend")
  @HttpCode(200)
  resend(@Body(new ZodPipe(phoneSchema)) body: z.infer<typeof phoneSchema>, @CurrentUser() user: SessionUser | null) {
    return this.auth.resend(body.phone, user);
  }

  @Post("verify")
  @HttpCode(200)
  verify(
    @Body(new ZodPipe(verifySchema)) body: z.infer<typeof verifySchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.auth.verify(body, response, client(request));
  }

  @Post("password")
  @HttpCode(200)
  password(
    @Body(new ZodPipe(passwordSchema)) body: z.infer<typeof passwordSchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.auth.password(body, response, client(request));
  }

  @Post("forgot")
  @HttpCode(200)
  forgot(@Body(new ZodPipe(forgotSchema)) body: z.infer<typeof forgotSchema>, @Req() request: AuthedRequest) {
    return this.auth.forgot(body.email, client(request));
  }

  @Post("reset")
  @HttpCode(200)
  reset(
    @Body(new ZodPipe(resetSchema)) body: z.infer<typeof resetSchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.auth.reset(body, response, client(request));
  }

  @Post("google")
  @HttpCode(200)
  google(
    @Body(new ZodPipe(googleSchema)) body: z.infer<typeof googleSchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    return this.auth.google(body.code, response, client(request));
  }

  @Post("sign-out")
  @HttpCode(200)
  signOut(@Req() request: AuthedRequest, @Res({ passthrough: true }) response: Response) {
    return this.auth.signOut(request.sessionId, response);
  }
}
