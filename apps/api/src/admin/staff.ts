import {
  createParamDecorator,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { and, eq, inArray, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { InjectDb } from "../db/database.module";
import type { Database, DbOrTx } from "../db/client";
import { branches, userBranchAssignments, users, type Role } from "../db/schema";
import type { AuthedRequest, SessionUser } from "../auth/session";

/** Roles that can use the admin app. The General Manager (super_admin) is the main admin. */
export const STAFF_ROLES: Role[] = [
  "super_admin",
  "store_admin",
  "catalog_admin",
  "support_admin",
  "dispatch_admin",
  "fulfillment_staff",
];

export interface StaffContext {
  user: SessionUser;
  /** Main admin: every branch, settings and staff. */
  isMain: boolean;
  /** Branches this person works in; null = all branches (main admin). */
  branchIds: string[] | null;
}

interface StaffRequest extends AuthedRequest {
  staffContext?: StaffContext;
}

export async function loadStaffContext(db: DbOrTx, user: SessionUser): Promise<StaffContext> {
  const isMain = user.role === "super_admin";
  if (isMain) return { user, isMain, branchIds: null };
  const rows = await db
    .select({ branchId: userBranchAssignments.branchId })
    .from(userBranchAssignments)
    .where(eq(userBranchAssignments.userId, user.id));
  return { user, isMain, branchIds: rows.map((row) => row.branchId) };
}

/** Signed in to the admin app (sidi_staff cookie) with a staff role. */
@Injectable()
export class StaffGuard implements CanActivate {
  constructor(@InjectDb() private readonly db: Database) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const request = ctx.switchToHttp().getRequest<StaffRequest>();
    const user = request.staff;
    if (!user) throw new UnauthorizedException("Please sign in.");
    if (!STAFF_ROLES.includes(user.role)) throw new ForbiddenException("This account can't use the store admin.");
    request.staffContext = await loadStaffContext(this.db, user);
    // "Last active" on Settings > Branches and staff, at most once a minute.
    if (!user.lastActiveAt || Date.now() - user.lastActiveAt.getTime() > 60_000) {
      await this.db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, user.id));
    }
    return true;
  }
}

/** Settings, staff and promotions: the main admin only ("Cannot change settings or staff"). */
@Injectable()
export class MainAdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const context = ctx.switchToHttp().getRequest<StaffRequest>().staffContext;
    if (!context?.isMain) throw new ForbiddenException("Only the main admin can do that.");
    return true;
  }
}

export const Staff = createParamDecorator((_data: unknown, ctx: ExecutionContext): StaffContext => {
  const context = ctx.switchToHttp().getRequest<StaffRequest>().staffContext;
  if (!context) throw new UnauthorizedException("Please sign in.");
  return context;
});

/**
 * The branches a request covers: the branch switcher's choice, limited to the staff
 * member's own branches. null = all branches.
 */
export function branchScope(staff: StaffContext, requested?: string | null): string[] | null {
  if (requested && requested !== "all") {
    if (staff.branchIds && !staff.branchIds.includes(requested)) {
      throw new ForbiddenException("You can only see your own branch.");
    }
    return [requested];
  }
  return staff.branchIds;
}

export function assertBranch(staff: StaffContext, branchId: string): void {
  if (staff.branchIds && !staff.branchIds.includes(branchId)) throw new NotFoundException("Not found");
}

export async function branchExists(db: DbOrTx, id: string): Promise<boolean> {
  const [row] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, id)));
  return Boolean(row);
}

/** Rows in the staff member's branches: no filter for all branches, nothing for none. */
export function inScope(column: AnyColumn, scope: string[] | null): SQL | undefined {
  if (scope === null) return undefined;
  if (scope.length === 0) return sql`false`;
  return inArray(column, scope);
}
