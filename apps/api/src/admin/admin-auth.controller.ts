import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { and, asc, count, eq, gt, inArray, isNull, or } from "drizzle-orm";
import type { Response } from "express";
import { z } from "zod";
import type { AdminSessionDto, StaffDto } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { branches, orders, staffAlerts, staffInvites, userBranchAssignments, users } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { RateLimiter } from "../common/rate-limit";
import { SessionService, type AuthedRequest, type SessionUser } from "../auth/session";
import { hashPassword, sha256, verifyPassword } from "../auth/crypto";
import { checkPassword } from "../auth/auth.service";
import { STAFF_ROLES, Staff, StaffGuard, loadStaffContext, type StaffContext } from "./staff";

const signInSchema = z.object({
  email: z.string().trim().email("Enter your work email.").max(150),
  password: z.string().min(1).max(200),
});
const acceptSchema = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(200) });

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")).toUpperCase();
}

@Injectable()
export class StaffDirectory {
  constructor(@InjectDb() private readonly db: Database) {}

  async describe(user: SessionUser, context?: StaffContext): Promise<StaffDto> {
    const ctx = context ?? (await loadStaffContext(this.db, user));
    let place = "Head office";
    if (!ctx.isMain && ctx.branchIds?.length) {
      const rows = await this.db
        .select({ name: branches.name })
        .from(branches)
        .where(inArray(branches.id, ctx.branchIds));
      place = rows.map((row) => row.name).join(", ") || "No branch yet";
    }
    return {
      id: user.id,
      fullName: user.fullName,
      firstName: user.fullName.split(" ")[0] ?? user.fullName,
      initials: initials(user.fullName),
      email: user.email ?? "",
      role: user.role === "super_admin" ? "super_admin" : "store_admin",
      roleLabel: user.role === "super_admin" ? "Main admin" : "Branch manager",
      placeLabel: place,
      branchIds: ctx.branchIds ?? [],
      isMainAdmin: ctx.isMain,
    };
  }
}

@Controller("admin")
export class AdminAuthController {
  private readonly limiter = new RateLimiter(10, 15 * 60_000);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly sessions: SessionService,
    private readonly directory: StaffDirectory,
  ) {}

  /** "Staff sign in": work email and password. Shopper accounts can't sign in here. */
  @Post("auth/sign-in")
  @HttpCode(200)
  async signIn(
    @Body(new ZodPipe(signInSchema)) body: z.infer<typeof signInSchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const email = body.email.toLowerCase();
    const key = `${request.ip ?? "?"}:${email}`;
    this.limiter.hit(key);
    const [user] = await this.db.select().from(users).where(eq(users.email, email));
    const ok =
      user &&
      user.isActive &&
      STAFF_ROLES.includes(user.role) &&
      (await verifyPassword(body.password, user.passwordHash));
    if (!ok) throw new UnauthorizedException("That email and password don't match a staff account.");
    this.limiter.reset(key);
    await this.sessions.create(user.id, response, request.headers["user-agent"], "staff");
    await this.db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, user.id));
    return { staff: await this.directory.describe(user) };
  }

  @Post("auth/sign-out")
  @HttpCode(200)
  async signOut(@Req() request: AuthedRequest, @Res({ passthrough: true }) response: Response) {
    await this.sessions.destroy(request.staffSessionId, response, "staff");
    return { ok: true };
  }

  /** "Invite staff" email link: who it's for, before they set a password. */
  @Get("invites/:token")
  async invite(@Param("token") token: string) {
    const [invite] = await this.db
      .select()
      .from(staffInvites)
      .where(
        and(
          eq(staffInvites.tokenHash, sha256(token)),
          isNull(staffInvites.acceptedAt),
          gt(staffInvites.expiresAt, new Date()),
        ),
      );
    if (!invite)
      throw new NotFoundException(
        "This invite has expired or was already used. Ask the General Manager for a new one.",
      );
    return { fullName: invite.fullName, email: invite.email };
  }

  /** Accept an invite: set a password, then signed in. */
  @Post("invites/accept")
  @HttpCode(200)
  async accept(
    @Body(new ZodPipe(acceptSchema)) body: z.infer<typeof acceptSchema>,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    checkPassword(body.password);
    const user = await this.db.transaction(async (tx) => {
      const [invite] = await tx
        .update(staffInvites)
        .set({ acceptedAt: new Date() })
        .where(
          and(
            eq(staffInvites.tokenHash, sha256(body.token)),
            isNull(staffInvites.acceptedAt),
            gt(staffInvites.expiresAt, new Date()),
          ),
        )
        .returning();
      if (!invite)
        throw new BadRequestException(
          "This invite has expired or was already used. Ask the General Manager for a new one.",
        );
      const passwordHash = await hashPassword(body.password);
      const [existing] = await tx.select().from(users).where(eq(users.email, invite.email));
      const [saved] = existing
        ? await tx
            .update(users)
            .set({ role: invite.role, passwordHash, isActive: true, fullName: existing.fullName || invite.fullName })
            .where(eq(users.id, existing.id))
            .returning()
        : await tx
            .insert(users)
            .values({ fullName: invite.fullName, email: invite.email, role: invite.role, passwordHash })
            .returning();
      await tx.delete(userBranchAssignments).where(eq(userBranchAssignments.userId, saved!.id));
      if (invite.branchId)
        await tx.insert(userBranchAssignments).values({ userId: saved!.id, branchId: invite.branchId });
      return saved!;
    });
    await this.sessions.create(user.id, response, request.headers["user-agent"], "staff");
    return { staff: await this.directory.describe(user) };
  }

  /** The sidebar, branch switcher and top bar. */
  @Get("me")
  @UseGuards(StaffGuard)
  async me(@Staff() staff: StaffContext): Promise<AdminSessionDto> {
    const branchRows = await this.db
      .select({ id: branches.id, name: branches.name, city: branches.city })
      .from(branches)
      .where(eq(branches.isActive, true))
      .orderBy(asc(branches.sortOrder), asc(branches.name));
    const visible = staff.branchIds ? branchRows.filter((row) => staff.branchIds!.includes(row.id)) : branchRows;
    const scope = staff.branchIds;
    const [newOrders] = await this.db
      .select({ n: count() })
      .from(orders)
      .where(
        and(
          inArray(orders.status, ["paid", "confirmed"]),
          isNull(orders.pickingStartedAt),
          scope ? inArray(orders.branchId, scope.length ? scope : ["00000000-0000-0000-0000-000000000000"]) : undefined,
        ),
      );
    const readAt = staff.user.notificationsReadAt ?? new Date(0);
    const [unread] = await this.db
      .select({ n: count() })
      .from(staffAlerts)
      .where(
        and(
          gt(staffAlerts.createdAt, readAt),
          scope
            ? or(
                isNull(staffAlerts.branchId),
                inArray(staffAlerts.branchId, scope.length ? scope : ["00000000-0000-0000-0000-000000000000"]),
              )
            : undefined,
        ),
      );
    return {
      staff: await this.directory.describe(staff.user, staff),
      branches: visible,
      newOrders: newOrders?.n ?? 0,
      unreadAlerts: unread?.n ?? 0,
    };
  }
}
