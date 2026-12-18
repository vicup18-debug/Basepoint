import {
  createParamDecorator,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
  type NestMiddleware,
} from "@nestjs/common";
import { and, eq, gt, ne } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { sessions, users, type SessionKind } from "../db/schema";
import { newToken, sha256 } from "./crypto";

export const SESSION_COOKIE = "sidi_session";
/** Shoppers, staff (admin app) and riders each have their own cookie, so one can't stand in for another. */
export const SESSION_COOKIES: Record<SessionKind, string> = {
  shop: SESSION_COOKIE,
  staff: "sidi_staff",
  rider: "sidi_rider",
  vendor: "sidi_vendor",
};
const SESSION_DAYS_BY_KIND: Record<SessionKind, number> = { shop: 30, staff: 7, rider: 30, vendor: 7 };
/** Sessions are extended at most once a day, so most requests don't write. */
const TOUCH_AFTER_MS = 24 * 60 * 60 * 1000;

export type SessionUser = typeof users.$inferSelect;

export interface AuthedRequest extends Request {
  user?: SessionUser;
  sessionId?: string;
  /** Signed in to the admin app. */
  staff?: SessionUser;
  staffSessionId?: string;
  /** Signed in to the rider app. */
  rider?: SessionUser;
  riderSessionId?: string;
  /** Signed in to the vendor portal. */
  vendor?: SessionUser;
  vendorSessionId?: string;
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function cookieOptions(maxAgeSeconds: number): string {
  const parts = [`Path=/`, `HttpOnly`, `SameSite=Lax`, `Max-Age=${maxAgeSeconds}`];
  // In production the storefront and API share a parent domain, e.g. COOKIE_DOMAIN=basepoint.name.ng
  const domain = process.env.COOKIE_DOMAIN?.trim();
  if (domain) parts.push(`Domain=${domain}`);
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

@Injectable()
export class SessionService {
  constructor(@InjectDb() private readonly db: Database) {}

  async create(userId: string, response: Response, userAgent?: string, kind: SessionKind = "shop"): Promise<void> {
    const token = newToken();
    const days = SESSION_DAYS_BY_KIND[kind];
    await this.db.insert(sessions).values({
      userId,
      kind,
      tokenHash: sha256(token),
      userAgent: userAgent?.slice(0, 255),
      expiresAt: new Date(Date.now() + days * 86_400_000),
    });
    response.setHeader("Set-Cookie", `${SESSION_COOKIES[kind]}=${token}; ${cookieOptions(days * 86_400)}`);
  }

  async resolve(token: string, kind: SessionKind = "shop"): Promise<{ user: SessionUser; sessionId: string } | null> {
    const [row] = await this.db
      .select({ session: sessions, user: users })
      .from(sessions)
      .innerJoin(users, eq(users.id, sessions.userId))
      .where(and(eq(sessions.tokenHash, sha256(token)), eq(sessions.kind, kind), gt(sessions.expiresAt, new Date())))
      .limit(1);
    if (!row || !row.user.isActive) return null;
    if (Date.now() - row.session.lastSeenAt.getTime() > TOUCH_AFTER_MS) {
      const days = SESSION_DAYS_BY_KIND[kind];
      await this.db
        .update(sessions)
        .set({ lastSeenAt: new Date(), expiresAt: new Date(Date.now() + days * 86_400_000) })
        .where(eq(sessions.id, row.session.id));
    }
    return { user: row.user, sessionId: row.session.id };
  }

  async destroy(sessionId: string | undefined, response: Response, kind: SessionKind = "shop"): Promise<void> {
    if (sessionId) await this.db.delete(sessions).where(eq(sessions.id, sessionId));
    response.setHeader("Set-Cookie", `${SESSION_COOKIES[kind]}=; ${cookieOptions(0)}`);
  }

  async destroyAllFor(userId: string): Promise<void> {
    await this.db.delete(sessions).where(eq(sessions.userId, userId));
  }

  async destroyAllExcept(userId: string, keepSessionId?: string): Promise<void> {
    await this.db
      .delete(sessions)
      .where(
        keepSessionId ? and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)) : eq(sessions.userId, userId),
      );
  }
}

/** Attaches the signed-in user (if any) to every request. */
@Injectable()
export class SessionMiddleware implements NestMiddleware {
  constructor(private readonly sessions: SessionService) {}

  async use(request: AuthedRequest, _response: Response, next: NextFunction) {
    const cookie = request.headers.cookie;
    const shop = readCookie(cookie, SESSION_COOKIES.shop);
    const staff = readCookie(cookie, SESSION_COOKIES.staff);
    const rider = readCookie(cookie, SESSION_COOKIES.rider);
    const vendor = readCookie(cookie, SESSION_COOKIES.vendor);
    const [a, b, c, d] = await Promise.all([
      shop ? this.sessions.resolve(shop, "shop").catch(() => null) : null,
      staff ? this.sessions.resolve(staff, "staff").catch(() => null) : null,
      rider ? this.sessions.resolve(rider, "rider").catch(() => null) : null,
      vendor ? this.sessions.resolve(vendor, "vendor").catch(() => null) : null,
    ]);
    if (a) {
      request.user = a.user;
      request.sessionId = a.sessionId;
    }
    if (b) {
      request.staff = b.user;
      request.staffSessionId = b.sessionId;
    }
    if (c) {
      request.rider = c.user;
      request.riderSessionId = c.sessionId;
    }
    if (d) {
      request.vendor = d.user;
      request.vendorSessionId = d.sessionId;
    }
    next();
  }
}

/** The signed-in shopper, or null for guests. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): SessionUser | null => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().user ?? null;
});

/** For routes that need a signed-in shopper. */
@Injectable()
export class SignedInGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    if (!ctx.switchToHttp().getRequest<AuthedRequest>().user) {
      throw new UnauthorizedException("Please sign in.");
    }
    return true;
  }
}

/** The signed-in staff member (admin app), or null. */
export const CurrentStaff = createParamDecorator((_data: unknown, ctx: ExecutionContext): SessionUser | null => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().staff ?? null;
});

/** The signed-in rider (rider app), or null. */
export const CurrentRider = createParamDecorator((_data: unknown, ctx: ExecutionContext): SessionUser | null => {
  return ctx.switchToHttp().getRequest<AuthedRequest>().rider ?? null;
});
