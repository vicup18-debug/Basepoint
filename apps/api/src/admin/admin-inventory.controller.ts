import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Response } from "express";
import { timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { z } from "zod";
import type { InventoryDto, InventoryRow, InventoryTab } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { branches, inventory, productVariants, products, stockSyncRuns } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { assetUrl } from "../common/assets";
import { ago, clock, dayLabel, sameLagosDay } from "../common/time";
import { SettingsService } from "../settings/settings.service";
import { Staff, StaffGuard, branchScope, type StaffContext } from "./staff";
import { StockSyncService, feedSchema } from "./stock-sync.service";
import { csv } from "./csv";

const listQuery = z.object({
  tab: z.enum(["attention", "all", "low", "out"]).default("attention"),
  branch: z.string().optional(),
  q: z.string().trim().max(100).optional(),
});
const alertBody = z.object({ alertAt: z.number().int().min(0).max(100_000) });
const alertSettings = z.object({
  email: z.boolean().optional(),
  sms: z.boolean().optional(),
  dailySummary: z.boolean().optional(),
  defaultLevel: z.number().int().min(0).max(100_000).optional(),
});

const SHORT: Record<string, string> = { "Ungwan Rimi": "U. Rimi" };

@Controller("admin/inventory")
export class AdminInventoryController {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly sync: StockSyncService,
    private readonly settings: SettingsService,
  ) {}

  private async build(
    staff: StaffContext,
    query: z.infer<typeof listQuery>,
  ): Promise<{ dto: InventoryDto; all: InventoryRow[] }> {
    const scope = branchScope(staff, query.branch);
    const branchRows = (
      await this.db
        .select()
        .from(branches)
        .where(and(eq(branches.isActive, true), eq(branches.isMarketplace, false)))
        .orderBy(asc(branches.sortOrder), asc(branches.name))
    ).filter((b) => (scope ? scope.includes(b.id) : true));
    const variants = await this.db
      .select({ variant: productVariants, product: products })
      .from(productVariants)
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(and(eq(productVariants.isActive, true), isNull(products.archivedAt)))
      .orderBy(asc(products.name), asc(productVariants.position));
    const stock = variants.length
      ? await this.db
          .select()
          .from(inventory)
          .where(
            inArray(
              inventory.productVariantId,
              variants.map((v) => v.variant.id),
            ),
          )
      : [];
    const rows: InventoryRow[] = variants
      .filter(({ product }) => !query.q || product.name.toLowerCase().includes(query.q.toLowerCase()))
      .map(({ variant, product }) => {
        const cells = branchRows.map((b) => {
          const row = stock.find((s) => s.productVariantId === variant.id && s.branchId === b.id);
          const quantity = row?.quantityAvailable ?? 0;
          const threshold = row?.lowStockThreshold ?? 10;
          return {
            branchId: b.id,
            quantity,
            tone: (quantity <= 0
              ? "error"
              : quantity <= threshold
                ? "warning"
                : "default") as InventoryRow["branches"][number]["tone"],
            branch: b.name,
          };
        });
        const alertAt = stock.find((s) => s.productVariantId === variant.id)?.lowStockThreshold ?? 10;
        const out = cells.filter((c) => c.tone === "error");
        const low = cells.filter((c) => c.tone === "warning");
        let statusLabel: string | null = null;
        let statusTone: InventoryRow["statusTone"] = null;
        if (out.length && out.length === cells.length) {
          statusLabel = cells.length === 1 ? "Out of stock" : "Out everywhere";
          statusTone = "error";
        } else if (out.length) {
          statusLabel = `Out at ${out.length} ${out.length === 1 ? "branch" : "branches"}`;
          statusTone = "error";
        } else if (low.length > 1) {
          statusLabel = `Low at ${low.length} branches`;
          statusTone = "warning";
        } else if (low.length === 1) {
          statusLabel = `Low at ${low[0]!.branch}`;
          statusTone = "warning";
        }
        return {
          variantId: variant.id,
          name: product.name + (variant.optionValue && product.optionLabel ? `, ${variant.optionValue}` : ""),
          sku: variant.sku.replace(/^SS-/, ""),
          imageUrl: assetUrl(product.imageUrl),
          branches: cells.map(({ branch: _b, ...cell }) => cell),
          alertAt,
          statusLabel,
          statusTone,
        };
      });
    const isOut = (r: InventoryRow) => r.branches.some((b) => b.tone === "error");
    const isLow = (r: InventoryRow) => !isOut(r) && r.branches.some((b) => b.tone === "warning");
    const counts: Record<InventoryTab, number> = {
      attention: rows.filter((r) => r.statusLabel).length,
      all: rows.length,
      low: rows.filter(isLow).length,
      out: rows.filter(isOut).length,
    };
    // Needs attention: out everywhere first, then out somewhere, then low.
    const rank = (r: InventoryRow) =>
      r.statusLabel?.startsWith("Out every") || r.statusLabel === "Out of stock" ? 0 : isOut(r) ? 1 : isLow(r) ? 2 : 3;
    const filtered = rows
      .filter((r) =>
        query.tab === "attention"
          ? Boolean(r.statusLabel)
          : query.tab === "low"
            ? isLow(r)
            : query.tab === "out"
              ? isOut(r)
              : true,
      )
      .sort((a, b) => (query.tab === "attention" ? rank(a) - rank(b) : 0));
    const runs = await this.db.select().from(stockSyncRuns).orderBy(desc(stockSyncRuns.createdAt)).limit(4);
    const lastGood = runs.find((run) => !run.error);
    const s = await this.settings.get();
    const now = new Date();
    return {
      all: rows,
      dto: {
        branches: branchRows.map((b) => ({ id: b.id, name: b.name, short: SHORT[b.name] ?? b.name })),
        stats: {
          low: counts.low,
          out: counts.out,
          lastSync: lastGood ? ago(lastGood.createdAt, now).replace("Now", "Just now") : null,
          unmatched: lastGood?.unmatched?.length ?? 0,
        },
        counts,
        rows: filtered,
        alerts: {
          email: s.alerts.lowStockEmail,
          sms: s.alerts.outOfStockSms,
          dailySummary: s.alerts.dailySummary,
          defaultLevel: s.alerts.defaultAlertLevel,
        },
        sync: {
          unmatched: lastGood?.unmatched ?? [],
          runs: runs.slice(0, 3).map((run) => ({
            time: sameLagosDay(run.createdAt, now)
              ? clock(run.createdAt)
              : `${dayLabel(run.createdAt, now)} ${clock(run.createdAt)}`,
            text: run.error
              ? `Sync failed: ${run.error}`
              : `${run.productsSynced.toLocaleString("en-NG")} products synced${run.newProducts ? `, ${run.newProducts} new` : ""}`,
          })),
        },
      },
    };
  }

  @Get()
  @UseGuards(StaffGuard)
  async list(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>,
  ): Promise<InventoryDto> {
    return (await this.build(staff, query)).dto;
  }

  /** "Download report": stock per branch as CSV. */
  @Get("report")
  @UseGuards(StaffGuard)
  async report(
    @Staff() staff: StaffContext,
    @Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>,
    @Res() response: Response,
  ) {
    const { dto, all } = await this.build(staff, { ...query, tab: "all" });
    const rows = [["Product", "SKU", ...dto.branches.map((b) => b.name), "Alert at", "Status"]];
    for (const row of all)
      rows.push([
        row.name,
        row.sku,
        ...row.branches.map((b) => String(b.quantity)),
        String(row.alertAt),
        row.statusLabel ?? "OK",
      ]);
    csv(response, "stock.csv", rows);
  }

  /** "Alert at": the low-stock level for a product, every branch. */
  @Patch(":variantId")
  @UseGuards(StaffGuard)
  async setAlert(
    @Param("variantId", ParseUUIDPipe) variantId: string,
    @Body(new ZodPipe(alertBody)) body: z.infer<typeof alertBody>,
  ) {
    await this.db
      .update(inventory)
      .set({ lowStockThreshold: body.alertAt })
      .where(eq(inventory.productVariantId, variantId));
    return { ok: true };
  }

  /** Low-stock alerts card. Main admin only, like the rest of Settings. */
  @Patch("alerts/settings")
  @UseGuards(StaffGuard)
  async alertSettings(
    @Staff() staff: StaffContext,
    @Body(new ZodPipe(alertSettings)) body: z.infer<typeof alertSettings>,
  ) {
    if (!staff.isMain) throw new ForbiddenException("Only the main admin can change alert settings.");
    const current = await this.settings.get();
    await this.settings.save(
      {
        ...current,
        alerts: {
          ...current.alerts,
          ...(body.email !== undefined ? { lowStockEmail: body.email } : {}),
          ...(body.sms !== undefined ? { outOfStockSms: body.sms } : {}),
          ...(body.dailySummary !== undefined ? { dailySummary: body.dailySummary } : {}),
          ...(body.defaultLevel !== undefined ? { defaultAlertLevel: body.defaultLevel } : {}),
        },
      },
      staff.user.id,
    );
    return { ok: true };
  }

  /** "Sync now" */
  @Post("sync")
  @UseGuards(StaffGuard)
  @HttpCode(200)
  syncNow(@Staff() staff: StaffContext) {
    return this.sync.pull(staff.user.id);
  }

  /**
   * The stock system can also push its feed here, authenticated with STOCK_FEED_KEY
   * ("Authorization: Bearer …"). Not for browsers.
   */
  @Post("feed")
  @HttpCode(200)
  async push(
    @Headers("authorization") auth: string | undefined,
    @Body(new ZodPipe(feedSchema)) body: z.infer<typeof feedSchema>,
  ) {
    const key = process.env.STOCK_FEED_KEY?.trim();
    const given = Buffer.from((auth ?? "").replace(/^Bearer\s+/i, ""));
    const expected = Buffer.from(key ?? "");
    if (!key || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException("Invalid stock feed key");
    }
    return this.sync.apply(body, "push", null);
  }
}
