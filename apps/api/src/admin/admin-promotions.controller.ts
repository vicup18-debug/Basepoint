import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { randomBytes } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNotNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import {
  describePromotion,
  formatNaira,
  koboToNaira,
  nairaToKobo,
  type PromotionRow,
  type PromotionsDto,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { auditLogs, branches, categories, orders, promotions } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { lagosParts, lagosStartOfDay } from "../common/time";
import { MainAdminGuard, Staff, StaffGuard, type StaffContext } from "./staff";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const promotionBody = z
  .object({
    code: z
      .string()
      .trim()
      .min(3, "Use at least 3 letters or numbers.")
      .max(20)
      .regex(/^[A-Za-z0-9]+$/, "Letters and numbers only.")
      .transform((code) => code.toUpperCase()),
    discountType: z.enum(["percentage", "fixed_amount", "free_delivery"]),
    discountValue: z.number().min(0),
    minOrderValue: z.number().int().min(0).default(0),
    appliesTo: z.enum(["subtotal", "delivery_fee", "categories"]).default("subtotal"),
    categoryIds: z.array(z.string().uuid()).max(50).nullable().default(null),
    firstOrderOnly: z.boolean().default(false),
    maxUses: z.number().int().positive().nullable().default(null),
    usesPerCustomer: z.number().int().positive().nullable().default(null),
    startsAt: z.string().datetime().nullable().default(null),
    expiresAt: z.string().datetime().nullable().default(null),
    branchIds: z.array(z.string().uuid()).max(50).nullable().default(null),
    showOnHome: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.discountType === "percentage" && (value.discountValue <= 0 || value.discountValue > 90)) {
      ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Enter a percentage between 1 and 90." });
    }
    if (value.discountType === "fixed_amount" && (!Number.isInteger(value.discountValue) || value.discountValue <= 0)) {
      ctx.addIssue({ code: "custom", path: ["discountValue"], message: "Enter the amount off." });
    }
    if (value.appliesTo === "categories" && !value.categoryIds?.length) {
      ctx.addIssue({ code: "custom", path: ["categoryIds"], message: "Choose at least one category." });
    }
    if (value.startsAt && value.expiresAt && new Date(value.expiresAt) <= new Date(value.startsAt)) {
      ctx.addIssue({ code: "custom", path: ["expiresAt"], message: "The end must be after the start." });
    }
  });
const patchBody = z.object({
  isActive: z.boolean().optional(),
  showOnHome: z.boolean().optional(),
  expiresAt: z.string().datetime().nullable().optional(),
});

type Promotion = typeof promotions.$inferSelect;

export function promotionStatus(p: Promotion, now = new Date()): PromotionRow["status"] {
  if (p.expiresAt && p.expiresAt < now) return "expired";
  if (p.maxUses !== null && p.timesUsed >= p.maxUses) return "expired";
  if (!p.isActive) return "paused";
  if (p.startsAt && p.startsAt > now) return "scheduled";
  return "active";
}

/** "1 Sep to 31 Dec" / "15 Dec to 26 Dec" */
function dates(p: Promotion): { label: string; year: string } {
  const d = (date: Date) => {
    const x = lagosParts(date);
    return { text: `${x.day} ${MONTHS[x.month]}`, year: x.year };
  };
  if (!p.startsAt && !p.expiresAt) return { label: "No end date", year: "" };
  const start = p.startsAt ? d(p.startsAt) : null;
  const end = p.expiresAt ? d(new Date(p.expiresAt.getTime() - 1)) : null;
  if (start && end) return { label: `${start.text} to ${end.text}`, year: String(end.year) };
  if (start) return { label: `From ${start.text}`, year: String(start.year) };
  return { label: `Until ${end!.text}`, year: String(end!.year) };
}

@Controller("admin/promotions")
@UseGuards(StaffGuard)
export class AdminPromotionsController {
  constructor(@InjectDb() private readonly db: Database) {}

  @Get()
  async list(): Promise<PromotionsDto> {
    const now = new Date();
    const rows = await this.db.select().from(promotions).orderBy(asc(promotions.startsAt), asc(promotions.code));
    const cats = await this.db.select({ id: categories.id, name: categories.name }).from(categories);
    const branchRows = await this.db
      .select({ id: branches.id, name: branches.name, city: branches.city })
      .from(branches)
      .where(and(eq(branches.isActive, true), eq(branches.isMarketplace, false)));
    const monthStart = (() => {
      const p = lagosParts(now);
      return new Date(Date.UTC(p.year, p.month, 1) - 60 * 60_000);
    })();
    const monthUse = await this.db
      .select({ n: sql<number>`count(*)::int`, discount: sql<string>`coalesce(sum(${orders.discountAmount}), 0)` })
      .from(orders)
      .where(
        and(
          isNotNull(orders.promotionId),
          gte(orders.createdAt, monthStart),
          notInArray(orders.status, ["pending_payment", "cancelled", "failed"]),
        ),
      );
    const mapped = rows.map((p): PromotionRow => {
      const value = nairaToKobo(p.discountValue);
      const status = promotionStatus(p, now);
      const discountLabel =
        p.discountType === "free_delivery"
          ? "Free delivery"
          : p.discountType === "percentage"
            ? `${Number(p.discountValue)}% off`
            : `${formatNaira(value)} off`;
      const discountDetail =
        p.discountType === "free_delivery" || p.appliesTo === "delivery_fee"
          ? "Delivery fee"
          : p.appliesTo === "categories"
            ? "Selected categories"
            : "On subtotal";
      const catNames = (p.categoryIds ?? []).map((id) => cats.find((c) => c.id === id)?.name).filter(Boolean);
      const min = nairaToKobo(p.minOrderValue);
      const scopeBranches = p.branchIds?.map((id) => branchRows.find((b) => b.id === id)).filter(Boolean) ?? [];
      const cities = [...new Set(scopeBranches.map((b) => b!.city))];
      const branchesLabel = !p.branchIds?.length
        ? "All"
        : cities.length === 1 && scopeBranches.length === branchRows.filter((b) => b.city === cities[0]).length
          ? cities[0]!
          : scopeBranches.map((b) => b!.name).join(", ");
      const d = dates(p);
      return {
        id: p.id,
        code: p.code,
        discountLabel,
        discountDetail,
        conditions: p.firstOrderOnly ? "First order only" : catNames.length ? catNames.join(", ") : "Everyone",
        conditionsDetail: min ? `Minimum ${formatNaira(min)}` : "No minimum",
        branchesLabel,
        usedLabel: p.maxUses !== null ? `${p.timesUsed} of ${p.maxUses.toLocaleString("en-NG")}` : String(p.timesUsed),
        usedDetail:
          p.maxUses !== null && p.timesUsed >= p.maxUses
            ? "Limit reached"
            : p.usesPerCustomer
              ? `Limit ${p.usesPerCustomer} per customer`
              : "No limit",
        datesLabel: d.label,
        datesYear: d.year,
        status,
        statusLabel: { active: "Active", scheduled: "Scheduled", expired: "Expired", paused: "Paused" }[status],
      };
    });
    return {
      stats: {
        active: mapped.filter((r) => r.status === "active").length,
        scheduled: mapped.filter((r) => r.status === "scheduled").length,
        usedThisMonth: monthUse[0]?.n ?? 0,
        discountThisMonth: nairaToKobo(monthUse[0]?.discount ?? "0"),
      },
      counts: {
        all: mapped.length,
        active: mapped.filter((r) => r.status === "active").length,
        scheduled: mapped.filter((r) => r.status === "scheduled").length,
        expired: mapped.filter((r) => r.status === "expired").length,
      },
      rows: mapped.sort(
        (a, b) =>
          ["active", "scheduled", "paused", "expired"].indexOf(a.status) -
          ["active", "scheduled", "paused", "expired"].indexOf(b.status),
      ),
    };
  }

  /** "Generate": a code that isn't taken yet. */
  @Get("generate-code")
  async generate() {
    for (;;) {
      const code = `SIDI${randomBytes(3)
        .toString("hex")
        .toUpperCase()
        .replace(/[0O1I]/g, "7")}`;
      const [taken] = await this.db.select({ id: promotions.id }).from(promotions).where(eq(promotions.code, code));
      if (!taken) return { code };
    }
  }

  @Post()
  @UseGuards(MainAdminGuard)
  async create(@Staff() staff: StaffContext, @Body(new ZodPipe(promotionBody)) body: z.infer<typeof promotionBody>) {
    const [taken] = await this.db.select({ id: promotions.id }).from(promotions).where(eq(promotions.code, body.code));
    if (taken) throw new ConflictException("That code is already used. Choose another.");
    if (body.branchIds?.length) {
      const found = await this.db
        .select({ id: branches.id })
        .from(branches)
        .where(inArray(branches.id, body.branchIds));
      if (found.length !== body.branchIds.length) throw new BadRequestException("Choose branches from the list.");
    }
    const [created] = await this.db
      .insert(promotions)
      .values({
        code: body.code,
        description: describePromotion(body),
        discountType: body.discountType,
        discountValue:
          body.discountType === "percentage"
            ? body.discountValue.toFixed(2)
            : body.discountType === "free_delivery"
              ? "0"
              : koboToNaira(body.discountValue).toFixed(2),
        minOrderValue: koboToNaira(body.minOrderValue).toFixed(2),
        appliesTo: body.discountType === "free_delivery" ? "delivery_fee" : body.appliesTo,
        categoryIds: body.appliesTo === "categories" ? body.categoryIds : null,
        firstOrderOnly: body.firstOrderOnly,
        maxUses: body.maxUses,
        usesPerCustomer: body.usesPerCustomer,
        startsAt: body.startsAt ? new Date(body.startsAt) : null,
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
        branchIds: body.branchIds?.length ? body.branchIds : null,
        showOnHome: body.showOnHome,
        createdBy: staff.user.id,
      })
      .returning();
    await this.db.insert(auditLogs).values({
      actorUserId: staff.user.id,
      action: "promotion_created",
      entityType: "promotion",
      entityId: created!.id,
      details: { code: body.code },
    });
    return { id: created!.id };
  }

  @Patch(":id")
  @UseGuards(MainAdminGuard)
  async update(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(patchBody)) body: z.infer<typeof patchBody>,
  ) {
    const [p] = await this.db.select().from(promotions).where(eq(promotions.id, id));
    if (!p) throw new NotFoundException("Promotion not found");
    await this.db
      .update(promotions)
      .set({
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.showOnHome !== undefined ? { showOnHome: body.showOnHome } : {}),
        ...(body.expiresAt !== undefined ? { expiresAt: body.expiresAt ? new Date(body.expiresAt) : null } : {}),
      })
      .where(eq(promotions.id, id));
    await this.db.insert(auditLogs).values({
      actorUserId: staff.user.id,
      action: "promotion_updated",
      entityType: "promotion",
      entityId: id,
      details: body,
    });
    return { ok: true };
  }

  static readonly desc = desc;
  static readonly startOfDay = lagosStartOfDay;
}
