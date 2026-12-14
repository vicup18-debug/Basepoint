import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  Logger,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { and, asc, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { z } from "zod";
import { WEEKDAYS, withDefaults, type SettingsDto, type StoreSettings } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { auditLogs, branches, sessions, staffInvites, userBranchAssignments, users } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { ago } from "../common/time";
import { newToken, sha256 } from "../auth/crypto";
import { MessagingService } from "../messaging/messaging.service";
import { SettingsService } from "../settings/settings.service";
import { PaystackClient } from "../payments/paystack.client";
import { clockLabel } from "../checkout/branches";
import { initials } from "./admin-auth.controller";
import { MainAdminGuard, STAFF_ROLES, Staff, StaffGuard, type StaffContext } from "./staff";

const kobo = z.number().int().min(0).max(100_000_000);
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const channels = z.object({ sms: z.boolean(), whatsapp: z.boolean(), email: z.boolean() });
const settingsBody = z.object({
  deliveryFee: z
    .object({ baseFee: kobo, perKm: kobo, roundTo: kobo, minFee: kobo, maxFee: kobo })
    .refine((f) => f.maxFee >= f.minFee, { message: "The maximum fee must be at least the minimum." }),
  deliveryCity: z.string().trim().min(2).max(100),
  pickupOnlyCities: z.array(z.string().trim().min(2).max(100)).max(20),
  hours: z.object({
    sameForAll: z.boolean(),
    opensAt: hhmm,
    closesAt: hhmm,
    days: z.array(z.enum(WEEKDAYS as [string, ...string[]])).min(1, "Choose at least one day."),
    acceptAfterClosing: z.boolean(),
  }),
  payments: z.object({
    card: z.boolean(),
    bankTransfer: z.boolean(),
    mobileMoney: z.boolean(),
    payOnDelivery: z.boolean(),
    refundAutomatically: z.boolean(),
    refundApprovalAbove: kobo,
  }),
  alerts: z.object({
    newOrderPopup: z.boolean(),
    newOrderSms: z.boolean(),
    waitWarningMinutes: z.number().int().min(5).max(240),
    riderWaiting: z.boolean(),
    lowStock: z.boolean(),
    lowStockEmail: z.boolean(),
    outOfStockSms: z.boolean(),
    dailySummary: z.boolean(),
    defaultAlertLevel: z.number().int().min(0).max(100_000),
  }),
  messages: z.object({
    order_confirmed: channels,
    ready: channels,
    handed_to_rider: channels,
    delivered: channels,
    refund_sent: channels,
    cancelled: channels,
  }),
});
const branchBody = z.object({
  name: z.string().trim().min(2).max(150),
  address: z.string().trim().min(3).max(255),
  area: z.string().trim().max(100).nullable().default(null),
  city: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(20).nullable().default(null),
  offersDelivery: z.boolean().default(true),
  offersPickup: z.boolean().default(true),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  opensAt: hhmm.optional(),
  closesAt: hhmm.optional(),
});
const branchPatch = branchBody
  .partial()
  .extend({ online: z.boolean().optional(), managerId: z.string().uuid().nullable().optional() });
const inviteBody = z.object({
  fullName: z.string().trim().min(2, "Enter their full name.").max(150),
  email: z
    .string()
    .trim()
    .email("Enter their work email.")
    .max(150)
    .transform((e) => e.toLowerCase()),
  role: z.enum(["super_admin", "store_admin"]),
  branchId: z.string().uuid().nullable(),
});
const staffPatch = z.object({
  role: z.enum(["super_admin", "store_admin"]).optional(),
  branchId: z.string().uuid().nullable().optional(),
});

const ADMIN_URL = () => (process.env.ADMIN_URL?.trim() || "http://localhost:3001").replace(/\/$/, "");
const ROLE_LABEL: Record<string, string> = { super_admin: "Main admin", store_admin: "Branch manager" };

@Controller("admin/settings")
@UseGuards(StaffGuard)
export class AdminSettingsController {
  private readonly logger = new Logger("Settings");

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly settings: SettingsService,
    private readonly messaging: MessagingService,
    private readonly paystack: PaystackClient,
  ) {}

  @Get()
  async get(): Promise<SettingsDto> {
    const s = await this.settings.get();
    const branchRows = await this.db
      .select()
      .from(branches)
      .where(and(eq(branches.isActive, true), eq(branches.isMarketplace, false)))
      .orderBy(asc(branches.sortOrder), asc(branches.name));
    const staffRows = await this.db
      .select()
      .from(users)
      .where(inArray(users.role, STAFF_ROLES))
      .orderBy(asc(users.createdAt));
    const assignments = await this.db.select().from(userBranchAssignments);
    const invites = await this.db
      .select()
      .from(staffInvites)
      .where(and(isNull(staffInvites.acceptedAt), gt(staffInvites.expiresAt, new Date())))
      .orderBy(desc(staffInvites.createdAt));
    const managerOf = (branchId: string) => {
      const ids = assignments.filter((a) => a.branchId === branchId).map((a) => a.userId);
      return staffRows.find((u) => ids.includes(u.id) && u.role === "store_admin" && u.isActive) ?? null;
    };
    const branchName = (id: string) => branchRows.find((b) => b.id === id)?.name ?? "";
    const now = new Date();
    return {
      settings: s,
      branches: branchRows.map((b) => {
        const delivers = b.offersDelivery && !s.pickupOnlyCities.includes(b.city);
        const opens = s.hours.sameForAll ? s.hours.opensAt : b.opensAt;
        const closes = s.hours.sameForAll ? s.hours.closesAt : b.closesAt;
        const manager = managerOf(b.id);
        return {
          id: b.id,
          name: b.name,
          city: b.city,
          servicesLabel: delivers ? (b.offersPickup ? "Delivery and pickup" : "Delivery only") : "Pickup only",
          delivers,
          hoursLabel: `${clockLabel(opens)} to ${clockLabel(closes)}`,
          manager: manager?.fullName ?? null,
          managerId: manager?.id ?? null,
          online: b.isOnline,
          edit: {
            name: b.name,
            address: b.address,
            area: b.area ?? null,
            city: b.city,
            phone: b.phone,
            offersDelivery: b.offersDelivery,
            offersPickup: b.offersPickup,
            latitude: b.latitude ? Number(b.latitude) : null,
            longitude: b.longitude ? Number(b.longitude) : null,
            opensAt: b.opensAt,
            closesAt: b.closesAt,
          },
        };
      }),
      staff: [
        ...staffRows
          .filter((u) => u.isActive)
          .map((u) => {
            const mine = assignments
              .filter((a) => a.userId === u.id)
              .map((a) => branchName(a.branchId))
              .filter(Boolean);
            return {
              id: u.id,
              name: u.fullName,
              initials: initials(u.fullName),
              email: u.email ?? "",
              role: (u.role === "super_admin" ? "super_admin" : "store_admin") as "super_admin" | "store_admin",
              roleLabel: ROLE_LABEL[u.role] ?? "Staff",
              access:
                u.role === "super_admin"
                  ? "All branches and settings"
                  : mine.length
                    ? `${mine.join(", ")} only`
                    : "No branch yet",
              lastActive: u.lastActiveAt ? ago(u.lastActiveAt, now) : "Not yet",
              pending: false,
            };
          }),
        ...invites.map((invite) => ({
          id: invite.id,
          name: invite.fullName,
          initials: initials(invite.fullName),
          email: invite.email,
          role: invite.role === "super_admin" ? ("super_admin" as const) : ("store_admin" as const),
          roleLabel: ROLE_LABEL[invite.role] ?? "Staff",
          access:
            invite.role === "super_admin"
              ? "All branches and settings"
              : invite.branchId
                ? `${branchName(invite.branchId)} only`
                : "No branch yet",
          lastActive: "Invited",
          pending: true,
        })),
      ],
      paymentProvider: {
        name: "[Payment provider]",
        connected: this.paystack.enabled,
        detail: this.paystack.enabled
          ? "Payouts to the Sidi & Sons account, daily"
          : "Not connected. Set up by the developers.",
      },
    };
  }

  /** "Save changes" (main admin). Applies to the website straight away. */
  @Put()
  @UseGuards(MainAdminGuard)
  async save(@Staff() staff: StaffContext, @Body(new ZodPipe(settingsBody)) body: z.infer<typeof settingsBody>) {
    if (
      !body.payments.card &&
      !body.payments.bankTransfer &&
      !body.payments.mobileMoney &&
      !body.payments.payOnDelivery
    ) {
      throw new BadRequestException("Keep at least one payment method on.");
    }
    const saved = await this.settings.save(withDefaults(body as StoreSettings), staff.user.id);
    await this.db.insert(auditLogs).values({
      actorUserId: staff.user.id,
      action: "settings_saved",
      entityType: "settings",
      entityId: staff.user.id,
    });
    return saved;
  }

  // ---------- Branches ----------

  @Post("branches")
  @UseGuards(MainAdminGuard)
  async addBranch(@Staff() staff: StaffContext, @Body(new ZodPipe(branchBody)) body: z.infer<typeof branchBody>) {
    const [created] = await this.db
      .insert(branches)
      .values({
        name: body.name,
        address: body.address,
        area: body.area,
        city: body.city,
        phone: body.phone,
        offersDelivery: body.offersDelivery,
        offersPickup: body.offersPickup,
        latitude: body.latitude?.toFixed(6),
        longitude: body.longitude?.toFixed(6),
        ...(body.opensAt ? { opensAt: body.opensAt } : {}),
        ...(body.closesAt ? { closesAt: body.closesAt } : {}),
      })
      .returning();
    await this.db.insert(auditLogs).values({
      actorUserId: staff.user.id,
      action: "branch_added",
      entityType: "branch",
      entityId: created!.id,
      details: { name: body.name },
    });
    return { id: created!.id };
  }

  @Patch("branches/:id")
  @UseGuards(MainAdminGuard)
  async updateBranch(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(branchPatch)) body: z.infer<typeof branchPatch>,
  ) {
    const [branch] = await this.db.select().from(branches).where(eq(branches.id, id));
    if (!branch) throw new NotFoundException("Branch not found");
    // The marketplace's own branch holds every marketplace order; making it a store would break checkout.
    if (branch.isMarketplace)
      throw new BadRequestException("This is the marketplace's own branch. It can't be changed.");
    if (body.online === false) {
      const [other] = await this.db
        .select()
        .from(branches)
        .where(and(ne(branches.id, id), eq(branches.isActive, true), eq(branches.isOnline, true)));
      if (!other) throw new BadRequestException("Keep at least one branch online.");
    }
    await this.db
      .update(branches)
      .set({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.address !== undefined ? { address: body.address } : {}),
        ...(body.area !== undefined ? { area: body.area } : {}),
        ...(body.city !== undefined ? { city: body.city } : {}),
        ...(body.phone !== undefined ? { phone: body.phone } : {}),
        ...(body.offersDelivery !== undefined ? { offersDelivery: body.offersDelivery } : {}),
        ...(body.offersPickup !== undefined ? { offersPickup: body.offersPickup } : {}),
        ...(body.online !== undefined ? { isOnline: body.online } : {}),
        ...(body.opensAt ? { opensAt: body.opensAt } : {}),
        ...(body.closesAt ? { closesAt: body.closesAt } : {}),
        ...(body.latitude !== undefined ? { latitude: body.latitude?.toFixed(6) ?? null } : {}),
        ...(body.longitude !== undefined ? { longitude: body.longitude?.toFixed(6) ?? null } : {}),
      })
      .where(eq(branches.id, id));
    if (body.managerId !== undefined && body.managerId) {
      const [manager] = await this.db.select().from(users).where(eq(users.id, body.managerId));
      if (!manager || manager.role !== "store_admin") throw new BadRequestException("Choose a branch manager.");
      await this.db.insert(userBranchAssignments).values({ userId: manager.id, branchId: id }).onConflictDoNothing();
    }
    await this.db.insert(auditLogs).values({
      actorUserId: staff.user.id,
      action: "branch_updated",
      entityType: "branch",
      entityId: id,
      details: body,
    });
    return { ok: true };
  }

  // ---------- Staff ----------

  /** "Invite staff": an email link to set their password. Only the main admin can invite. */
  @Post("staff/invite")
  @UseGuards(MainAdminGuard)
  async invite(@Staff() staff: StaffContext, @Body(new ZodPipe(inviteBody)) body: z.infer<typeof inviteBody>) {
    if (body.role === "store_admin" && !body.branchId) throw new BadRequestException("Choose their branch.");
    const [existing] = await this.db.select().from(users).where(eq(users.email, body.email));
    if (existing && STAFF_ROLES.includes(existing.role) && existing.isActive) {
      throw new ConflictException("That person already has staff access.");
    }
    const token = newToken();
    await this.db.insert(staffInvites).values({
      fullName: body.fullName,
      email: body.email,
      role: body.role,
      branchId: body.role === "store_admin" ? body.branchId : null,
      tokenHash: sha256(token),
      invitedBy: staff.user.id,
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    });
    const link = `${ADMIN_URL()}/accept-invite?token=${token}`;
    await this.messaging
      .email({
        to: body.email,
        subject: "You've been invited to the Sidi & Sons store admin",
        text: `Hello ${body.fullName.split(" ")[0]},\n\n${staff.user.fullName} has invited you to the Sidi & Sons store admin as ${ROLE_LABEL[body.role]?.toLowerCase()}.\n\nSet your password here (the link works for 7 days):\n${link}\n`,
      })
      .catch((error: unknown) => this.logger.error(`Invite email to ${body.email} failed: ${String(error)}`));
    await this.db.insert(auditLogs).values({
      actorUserId: staff.user.id,
      action: "staff_invited",
      entityType: "user",
      entityId: staff.user.id,
      details: { email: body.email, role: body.role },
    });
    return { ok: true };
  }

  @Patch("staff/:id")
  @UseGuards(MainAdminGuard)
  async updateStaff(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(staffPatch)) body: z.infer<typeof staffPatch>,
  ) {
    if (id === staff.user.id && body.role && body.role !== "super_admin")
      throw new BadRequestException("You can't remove your own main admin access.");
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    if (!user || !STAFF_ROLES.includes(user.role)) throw new NotFoundException("Staff member not found");
    if (body.role) await this.db.update(users).set({ role: body.role }).where(eq(users.id, id));
    if (body.branchId !== undefined) {
      await this.db.delete(userBranchAssignments).where(eq(userBranchAssignments.userId, id));
      if (body.branchId) await this.db.insert(userBranchAssignments).values({ userId: id, branchId: body.branchId });
    }
    await this.db
      .insert(auditLogs)
      .values({ actorUserId: staff.user.id, action: "staff_updated", entityType: "user", entityId: id, details: body });
    return { ok: true };
  }

  /** Remove staff access (they keep any shopper account). Signs them out of the admin. */
  @Delete("staff/:id")
  @UseGuards(MainAdminGuard)
  async removeStaff(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    if (id === staff.user.id) throw new BadRequestException("You can't remove yourself.");
    const [invite] = await this.db.select().from(staffInvites).where(eq(staffInvites.id, id));
    if (invite) {
      await this.db.delete(staffInvites).where(eq(staffInvites.id, id));
      return { ok: true };
    }
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ role: "customer", passwordHash: null }).where(eq(users.id, id));
      await tx.delete(userBranchAssignments).where(eq(userBranchAssignments.userId, id));
      await tx.delete(sessions).where(and(eq(sessions.userId, id), eq(sessions.kind, "staff")));
      await tx
        .insert(auditLogs)
        .values({ actorUserId: staff.user.id, action: "staff_removed", entityType: "user", entityId: id });
    });
    return { ok: true };
  }

  @Post("staff/:id/resend")
  @UseGuards(MainAdminGuard)
  @HttpCode(200)
  async resend(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    const [invite] = await this.db.select().from(staffInvites).where(eq(staffInvites.id, id));
    if (!invite) throw new NotFoundException("Invite not found");
    await this.db.delete(staffInvites).where(eq(staffInvites.id, id));
    return this.invite(staff, {
      fullName: invite.fullName,
      email: invite.email,
      role: invite.role === "super_admin" ? "super_admin" : "store_admin",
      branchId: invite.branchId,
    });
  }
}
