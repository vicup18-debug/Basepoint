import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Response } from "express";
import { displayPhone, looksLikeEmail, normalisePhone, type AuthStepDto, type SignedInDto } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { passwordResetTokens, users, verificationCodes } from "../db/schema";
import { MessagingService } from "../messaging/messaging.service";
import { RateLimiter } from "../common/rate-limit";
import { loadShopper } from "../account/shopper";
import { hashCode, hashPassword, newCode, newToken, safeEqualHex, sha256, verifyPassword } from "./crypto";
import { SessionService, type SessionUser } from "./session";

const CODE_TTL_MS = 10 * 60_000;
const RESEND_AFTER_SECONDS = 60;
const MAX_SENDS_PER_HOUR = 5;
const MAX_CODE_ATTEMPTS = 5;
const RESET_TTL_MS = 60 * 60_000;
export const MIN_PASSWORD_LENGTH = 8;

type CodePurpose = "sign_in" | "sign_up" | "change_phone" | "rider_sign_in";
interface SignUpPayload {
  fullName: string;
  email: string | null;
  marketingOptIn: boolean;
}

interface Client {
  ip: string;
  userAgent?: string;
}

/**
 * Sign-in from the design: phone + SMS code, email + password, Google, and
 * "Forgot password" by email. New accounts are created from a phone number.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger("Auth");
  private readonly startLimiter = new RateLimiter(30, 10 * 60_000);
  private readonly passwordLimiter = new RateLimiter(10, 15 * 60_000);
  private readonly forgotLimiter = new RateLimiter(5, 60 * 60_000);
  private readonly webUrl = (process.env.WEB_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
  private readonly exposeCodes = process.env.AUTH_EXPOSE_CODES === "true" && process.env.NODE_ENV !== "production";
  private readonly googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || null;
  private readonly googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || null;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly sessions: SessionService,
    private readonly messaging: MessagingService,
  ) {
    if (this.exposeCodes) this.logger.warn("AUTH_EXPOSE_CODES is on: sign-in codes are returned to the browser.");
  }

  config() {
    return { google: Boolean(this.googleClientId && this.googleClientSecret), googleClientId: this.googleClientId };
  }

  /** "Phone number or email" → Continue. */
  async start(identifier: string, client: Client): Promise<AuthStepDto> {
    this.startLimiter.hit(client.ip);
    const value = identifier.trim();
    if (looksLikeEmail(value)) {
      const email = value.toLowerCase();
      const [user] = await this.db.select().from(users).where(eq(users.email, email));
      if (user?.passwordHash) return { next: "password", email, firstName: firstName(user.fullName) };
      if (user?.phone) {
        const sent = await this.sendCode(user.phone, "sign_in");
        return { ...sent, message: "This account signs in with a code. We sent one to the phone number on it." };
      }
      if (user?.googleSubject) return { next: "no_account", message: "This email signs in with Google." };
      return {
        next: "no_account",
        message: "We couldn't find an account with that email. Use your phone number to create one.",
      };
    }
    const phone = normalisePhone(value);
    if (!phone) throw new BadRequestException("Enter a Nigerian phone number (0803 123 4567) or an email address.");
    const [user] = await this.db.select().from(users).where(eq(users.phone, phone));
    if (user && !user.isActive) throw new UnauthorizedException("This account is closed. Please contact us.");
    if (user) return this.sendCode(phone, "sign_in");
    return { next: "create_account", phone, displayPhone: displayPhone(phone) };
  }

  /** "Create your account" → Continue: texts a code to confirm the number. */
  async createAccount(
    input: { phone: string; fullName: string; email?: string; marketingOptIn?: boolean },
    client: Client,
  ): Promise<AuthStepDto> {
    this.startLimiter.hit(client.ip);
    const phone = normalisePhone(input.phone);
    if (!phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
    const email = input.email?.trim().toLowerCase() || null;
    if (email) {
      const [taken] = await this.db
        .select({ id: users.id, phone: users.phone })
        .from(users)
        .where(eq(users.email, email));
      if (taken && taken.phone !== phone) throw new ConflictException("That email is already used by another account.");
    }
    const payload: SignUpPayload = {
      fullName: input.fullName.trim(),
      email,
      marketingOptIn: Boolean(input.marketingOptIn),
    };
    return this.sendCode(phone, "sign_up", payload);
  }

  /** "Resend" on the code screen: same purpose and details as the last code. */
  async resend(phoneInput: string, user: SessionUser | null): Promise<AuthStepDto> {
    const phone = normalisePhone(phoneInput);
    if (!phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
    const [last] = await this.db
      .select()
      .from(verificationCodes)
      .where(eq(verificationCodes.phone, phone))
      .orderBy(desc(verificationCodes.createdAt))
      .limit(1);
    if (!last) throw new BadRequestException("Start again from the sign-in screen.");
    if (last.purpose === "change_phone" && last.userId !== user?.id) throw new UnauthorizedException("Please sign in.");
    return this.sendCode(phone, last.purpose, last.payload as SignUpPayload | null, last.userId);
  }

  /** "Enter your code" → Verify. Signs in, creating the account for a new number. */
  async verify(input: { phone: string; code: string }, response: Response, client: Client): Promise<SignedInDto> {
    const phone = normalisePhone(input.phone);
    if (!phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
    const row = await this.consumeCode(phone, input.code, ["sign_in", "sign_up"]);

    let userId: string;
    const [existing] = await this.db.select().from(users).where(eq(users.phone, phone));
    if (existing) {
      const payload = row.purpose === "sign_up" ? (row.payload as SignUpPayload) : null;
      await this.db
        .update(users)
        .set({
          phoneVerifiedAt: existing.phoneVerifiedAt ?? new Date(),
          // A guest checkout may have created this user; the sign-up details win.
          ...(payload
            ? {
                fullName: payload.fullName || existing.fullName,
                email: existing.email ?? payload.email,
                marketingOptIn: payload.marketingOptIn,
              }
            : {}),
        })
        .where(eq(users.id, existing.id));
      userId = existing.id;
    } else {
      if (row.purpose !== "sign_up") throw new BadRequestException("Start again from the sign-in screen.");
      const payload = row.payload as SignUpPayload;
      const [created] = await this.db
        .insert(users)
        .values({
          phone,
          fullName: payload.fullName,
          email: payload.email,
          marketingOptIn: payload.marketingOptIn,
          phoneVerifiedAt: new Date(),
        })
        .returning();
      userId = created!.id;
    }
    return this.signIn(userId, response, client);
  }

  /** "Welcome back" → Sign in with password. */
  async password(input: { email: string; password: string }, response: Response, client: Client): Promise<SignedInDto> {
    const email = input.email.trim().toLowerCase();
    this.passwordLimiter.hit(`${client.ip}:${email}`);
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    if (!user || !user.isActive || !(await verifyPassword(input.password, user.passwordHash))) {
      throw new UnauthorizedException("That password isn't right. Try again or reset it.");
    }
    this.passwordLimiter.reset(`${client.ip}:${email}`);
    return this.signIn(user.id, response, client);
  }

  /** "Send reset link". Always answers the same way, so it can't be used to find accounts. */
  async forgot(emailInput: string, client: Client): Promise<{ ok: true }> {
    this.forgotLimiter.hit(client.ip);
    const email = emailInput.trim().toLowerCase();
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    if (user?.isActive) {
      const token = newToken();
      await this.db
        .insert(passwordResetTokens)
        .values({ userId: user.id, tokenHash: sha256(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) });
      const link = `${this.webUrl}/reset-password?token=${token}`;
      await this.messaging
        .email({
          to: email,
          subject: "Reset your Sidi and Sons password",
          text: `Hello ${firstName(user.fullName)},\n\nUse this link to set a new password. It works for one hour.\n\n${link}\n\nIf you didn't ask for this, you can ignore this email.`,
        })
        .catch((error: unknown) => this.logger.error(`Reset email to ${email} failed: ${String(error)}`));
    }
    return { ok: true };
  }

  async reset(input: { token: string; password: string }, response: Response, client: Client): Promise<SignedInDto> {
    checkPassword(input.password);
    const [row] = await this.db
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(passwordResetTokens.tokenHash, sha256(input.token)),
          isNull(passwordResetTokens.usedAt),
          gt(passwordResetTokens.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!row) throw new BadRequestException("This reset link has expired or was already used. Ask for a new one.");
    await this.db
      .update(users)
      .set({ passwordHash: await hashPassword(input.password) })
      .where(eq(users.id, row.userId));
    // Signed out everywhere else, in case the old password was known to someone.
    await this.sessions.destroyAllFor(row.userId);
    return this.signIn(row.userId, response, client);
  }

  /** "Continue with Google": the popup returns a one-time code, exchanged here for the ID token. */
  async google(code: string, response: Response, client: Client): Promise<SignedInDto> {
    if (!this.googleClientId || !this.googleClientSecret) {
      throw new ServiceUnavailableException("Google sign-in isn't set up yet. Use your phone number.");
    }
    const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this.googleClientId,
        client_secret: this.googleClientSecret,
        redirect_uri: "postmessage",
        grant_type: "authorization_code",
      }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    const tokens = (await tokenResponse?.json().catch(() => null)) as { id_token?: string } | null;
    if (!tokenResponse?.ok || !tokens?.id_token) throw new UnauthorizedException("Google sign-in failed. Try again.");
    const infoResponse = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(tokens.id_token)}`,
      { signal: AbortSignal.timeout(15_000) },
    );
    const info = (await infoResponse.json().catch(() => null)) as {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
    } | null;
    if (!infoResponse.ok || !info?.sub || info.aud !== this.googleClientId) {
      throw new UnauthorizedException("Google sign-in failed. Try again.");
    }
    const verifiedEmail =
      info.email && (info.email_verified === true || info.email_verified === "true") ? info.email.toLowerCase() : null;

    const [bySubject] = await this.db.select().from(users).where(eq(users.googleSubject, info.sub));
    let user = bySubject;
    if (!user && verifiedEmail) {
      const [byEmail] = await this.db.select().from(users).where(eq(users.email, verifiedEmail));
      if (byEmail) {
        await this.db.update(users).set({ googleSubject: info.sub }).where(eq(users.id, byEmail.id));
        user = byEmail;
      }
    }
    if (!user) {
      const [created] = await this.db
        .insert(users)
        .values({ fullName: info.name?.trim() || "Sidi shopper", email: verifiedEmail, googleSubject: info.sub })
        .returning();
      user = created!;
    }
    if (!user.isActive) throw new UnauthorizedException("This account is closed. Please contact us.");
    return this.signIn(user.id, response, client);
  }

  async signOut(sessionId: string | undefined, response: Response): Promise<{ ok: true }> {
    await this.sessions.destroy(sessionId, response);
    return { ok: true };
  }

  /** Account > Personal details: a code to the new number before it replaces the old one. */
  async requestPhoneChange(user: SessionUser, phoneInput: string): Promise<AuthStepDto> {
    const phone = normalisePhone(phoneInput);
    if (!phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
    if (phone === user.phone) throw new BadRequestException("That's already your number.");
    const [taken] = await this.db.select({ id: users.id }).from(users).where(eq(users.phone, phone));
    if (taken) throw new ConflictException("That number is already used by another account.");
    return this.sendCode(phone, "change_phone", null, user.id);
  }

  async confirmPhoneChange(user: SessionUser, input: { phone: string; code: string }): Promise<{ ok: true }> {
    const phone = normalisePhone(input.phone);
    if (!phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
    const row = await this.consumeCode(phone, input.code, ["change_phone"]);
    if (row.userId !== user.id) throw new UnauthorizedException("Please sign in.");
    try {
      await this.db.update(users).set({ phone, phoneVerifiedAt: new Date() }).where(eq(users.id, user.id));
    } catch {
      throw new ConflictException("That number is already used by another account.");
    }
    return { ok: true };
  }

  private async signIn(userId: string, response: Response, client: Client): Promise<SignedInDto> {
    await this.sessions.create(userId, response, client.userAgent);
    const shopper = await loadShopper(this.db, userId);
    if (!shopper) throw new NotFoundException("Account not found");
    return { shopper };
  }

  /** Also used by the rider app ("rider_sign_in"). */
  async sendCode(
    phone: string,
    purpose: CodePurpose,
    payload: SignUpPayload | null = null,
    userId: string | null = null,
  ): Promise<AuthStepDto> {
    const recent = await this.db
      .select({ id: verificationCodes.id, createdAt: verificationCodes.createdAt, purpose: verificationCodes.purpose })
      .from(verificationCodes)
      .where(and(eq(verificationCodes.phone, phone), gt(verificationCodes.createdAt, new Date(Date.now() - 3_600_000))))
      .orderBy(desc(verificationCodes.createdAt));
    const latest = recent[0];
    if (latest) {
      const wait = RESEND_AFTER_SECONDS - Math.floor((Date.now() - latest.createdAt.getTime()) / 1000);
      if (wait > 0 && latest.purpose === purpose) {
        // A code is already on its way: keep it (with any corrected sign-up details) and show the countdown.
        if (payload)
          await this.db.update(verificationCodes).set({ payload }).where(eq(verificationCodes.id, latest.id));
        return { next: "code", phone, displayPhone: displayPhone(phone), resendInSeconds: wait };
      }
    }
    if (recent.length >= MAX_SENDS_PER_HOUR) {
      throw new HttpException(
        "Too many codes sent to this number. Try again in an hour.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const code = newCode();
    await this.db.insert(verificationCodes).values({
      phone,
      purpose,
      codeHash: hashCode(code, phone),
      payload,
      userId,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    });
    await this.messaging
      .sms({
        to: phone,
        text:
          purpose === "rider_sign_in"
            ? `Your Sidi and Sons rider code is ${code}. It expires in 10 minutes. Never share it with anyone.`
            : `Your Sidi and Sons code is ${code}. It expires in 10 minutes. Never share it with anyone.`,
      })
      .catch((error: unknown) => {
        this.logger.error(`SMS to ${phone} failed: ${String(error)}`);
        throw new ServiceUnavailableException("We couldn't send the code. Please try again.");
      });
    return {
      next: "code",
      phone,
      displayPhone: displayPhone(phone),
      resendInSeconds: RESEND_AFTER_SECONDS,
      ...(this.exposeCodes ? { devCode: code } : {}),
    };
  }

  async consumeCode(phone: string, codeInput: string, purposes: CodePurpose[]) {
    const code = codeInput.replace(/\D/g, "");
    const [row] = await this.db
      .select()
      .from(verificationCodes)
      .where(
        and(
          eq(verificationCodes.phone, phone),
          inArray(verificationCodes.purpose, purposes),
          isNull(verificationCodes.consumedAt),
        ),
      )
      .orderBy(desc(verificationCodes.createdAt))
      .limit(1);
    if (!row || row.expiresAt < new Date())
      throw new BadRequestException("That code has expired. Tap Resend for a new one.");
    if (row.attempts >= MAX_CODE_ATTEMPTS) {
      throw new BadRequestException("Too many wrong tries. Tap Resend for a new code.");
    }
    if (code.length !== 6 || !safeEqualHex(hashCode(code, phone), row.codeHash)) {
      await this.db
        .update(verificationCodes)
        .set({ attempts: row.attempts + 1 })
        .where(eq(verificationCodes.id, row.id));
      throw new BadRequestException("That code isn't right. Check the SMS and try again.");
    }
    const [consumed] = await this.db
      .update(verificationCodes)
      .set({ consumedAt: new Date() })
      .where(and(eq(verificationCodes.id, row.id), isNull(verificationCodes.consumedAt)))
      .returning();
    if (!consumed) throw new BadRequestException("That code was already used. Tap Resend for a new one.");
    return consumed;
  }
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

export function checkPassword(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new BadRequestException(`Use at least ${MIN_PASSWORD_LENGTH} characters for your password.`);
  }
}
