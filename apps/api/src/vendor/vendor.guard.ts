import {
  createParamDecorator,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { asc, eq } from "drizzle-orm";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { users, vendorMembers, vendors, type Role } from "../db/schema";
import type { AuthedRequest, SessionUser } from "../auth/session";

type MemberRole = (typeof vendorMembers.$inferSelect)["role"];

/**
 * Who is calling, and for WHICH vendor. Every vendor-owned query must filter on `vendorId`
 * from this context, never on an id taken from the URL or body. That is the isolation rule:
 * vendor A can't reach vendor B's data, even by guessing ids.
 */
export interface VendorContext {
  user: SessionUser;
  vendorId: string;
  memberRole: MemberRole;
  vendorStatus: (typeof vendors.$inferSelect)["status"];
}

interface VendorRequest extends AuthedRequest {
  vendorContext?: VendorContext;
}

const VENDOR_ROLE: Role = "vendor";

/** Signed in to the vendor portal (sidi_vendor cookie) as a member of a vendor. */
@Injectable()
export class VendorGuard implements CanActivate {
  constructor(@InjectDb() private readonly db: Database) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const request = ctx.switchToHttp().getRequest<VendorRequest>();
    const user = request.vendor;
    if (!user) throw new UnauthorizedException("Please sign in.");
    if (user.role !== VENDOR_ROLE) throw new ForbiddenException("This account can't use the vendor portal.");
    // One shop per sign-in for now: the earliest membership.
    const [row] = await this.db
      .select({ vendorId: vendorMembers.vendorId, memberRole: vendorMembers.role, status: vendors.status })
      .from(vendorMembers)
      .innerJoin(vendors, eq(vendors.id, vendorMembers.vendorId))
      .where(eq(vendorMembers.userId, user.id))
      .orderBy(asc(vendorMembers.createdAt))
      .limit(1);
    if (!row) throw new ForbiddenException("This account isn't linked to a shop.");
    request.vendorContext = { user, vendorId: row.vendorId, memberRole: row.memberRole, vendorStatus: row.status };
    if (!user.lastActiveAt || Date.now() - user.lastActiveAt.getTime() > 60_000) {
      await this.db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, user.id));
    }
    return true;
  }
}

export const Vendor = createParamDecorator((_data: unknown, ctx: ExecutionContext): VendorContext => {
  const context = ctx.switchToHttp().getRequest<VendorRequest>().vendorContext;
  if (!context) throw new UnauthorizedException("Please sign in.");
  return context;
});

/** Money and account settings (payout account, submitting the application) are the owner's. */
export function assertOwner(vendor: VendorContext): void {
  if (vendor.memberRole !== "owner") throw new ForbiddenException("Only the shop owner can do that.");
}

/** Only an approved shop can create or change anything; anyone signed in to it can look. */
export function assertSelling(vendor: VendorContext): void {
  if (vendor.vendorStatus !== "approved")
    throw new ForbiddenException("Your shop needs to be approved before you can sell.");
}
