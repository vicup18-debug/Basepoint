import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
  type StreamableFile,
} from "@nestjs/common";
import { and, count, desc, eq, ilike, inArray, ne, or } from "drizzle-orm";
import type { Response } from "express";
import { z } from "zod";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { sessions as sessionRows, vendorBankAccounts, vendorDocuments, vendorMembers, vendors } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { HOUSE_VENDOR_SLUG } from "../common/sellable";
import { MessagingService } from "../messaging/messaging.service";
import { VendorService, namesLookRelated, openDocument } from "../vendor/vendor.service";
import { MainAdminGuard, Staff, StaffGuard, type StaffContext } from "./staff";

const STATUSES = ["applied", "under_review", "approved", "suspended", "rejected"] as const;
const listQuery = z.object({
  status: z.enum(STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
});
const reviewBody = z.object({
  status: z.enum(["accepted", "rejected"]),
  note: z.string().trim().max(255).optional(),
});
const reasonBody = z.object({
  reason: z.string().trim().min(5, "Give the vendor a reason (at least 5 characters).").max(255),
});

/**
 * Vendor applications and shops, for the main admin only. Approving a vendor lets them sell and
 * be paid, so it is deliberately not something branch managers can do.
 */
@Controller("admin/vendors")
@UseGuards(StaffGuard, MainAdminGuard)
export class AdminVendorsController {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly vendorService: VendorService,
    private readonly messaging: MessagingService,
  ) {}

  /** Applications waiting for review come first, oldest first. */
  @Get()
  async list(@Query(new ZodPipe(listQuery)) query: z.infer<typeof listQuery>) {
    const search = query.q ? `%${query.q.replace(/[%_]/g, "")}%` : null;
    const rows = await this.db
      .select()
      .from(vendors)
      .where(
        and(
          ne(vendors.slug, HOUSE_VENDOR_SLUG),
          query.status ? eq(vendors.status, query.status) : undefined,
          search
            ? or(ilike(vendors.name, search), ilike(vendors.legalName, search), ilike(vendors.email, search))
            : undefined,
        ),
      )
      .orderBy(desc(vendors.createdAt))
      .limit(200);
    const ids = rows.map((row) => row.id);
    const docCounts = ids.length
      ? await this.db
          .select({ vendorId: vendorDocuments.vendorId, status: vendorDocuments.status, n: count() })
          .from(vendorDocuments)
          .where(inArray(vendorDocuments.vendorId, ids))
          .groupBy(vendorDocuments.vendorId, vendorDocuments.status)
      : [];
    const items = await Promise.all(
      rows.map(async (row) => {
        const owner = await this.vendorService.ownerOf(row.id);
        const mine = docCounts.filter((entry) => entry.vendorId === row.id);
        const num = (status: string) => mine.find((entry) => entry.status === status)?.n ?? 0;
        return {
          ...this.vendorService.vendorDto(row),
          owner,
          documents: { accepted: num("accepted"), pending: num("pending"), rejected: num("rejected") },
        };
      }),
    );
    items.sort((a, b) => {
      const waiting = Number(b.status === "under_review") - Number(a.status === "under_review");
      if (waiting) return waiting;
      return a.status === "under_review"
        ? a.createdAt.getTime() - b.createdAt.getTime()
        : b.createdAt.getTime() - a.createdAt.getTime();
    });
    return { items };
  }

  @Get(":id")
  async detail(@Param("id", ParseUUIDPipe) id: string) {
    const state = await this.vendorService.onboarding(id);
    const owner = await this.vendorService.ownerOf(id);
    const bank = (row: (typeof state.banks)[number]) => ({
      ...this.vendorService.bankDto(row),
      // A hint for the reviewer: does the bank's name share a word with the business or owner?
      nameLooksRelated: namesLookRelated(row.accountName, state.vendor.legalName, state.vendor.name, owner?.fullName),
    });
    return {
      vendor: this.vendorService.vendorDto(state.vendor),
      owner,
      documents: state.docs.map((doc) => this.vendorService.documentDto(doc)),
      bankAccount: state.activeBank ? bank(state.activeBank) : null,
      pendingBankAccount: state.pendingBank ? bank(state.pendingBank) : null,
      missing: state.missing,
      approvalBlockers: this.vendorService.approvalBlockers(state),
    };
  }

  @Get(":id/documents/:docId/file")
  async file(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("docId", ParseUUIDPipe) docId: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    await this.vendorService.load(id);
    const [doc] = await this.db
      .select()
      .from(vendorDocuments)
      .where(and(eq(vendorDocuments.id, docId), eq(vendorDocuments.vendorId, id)));
    if (!doc) throw new NotFoundException("Not found");
    return openDocument(doc, response);
  }

  @Post(":id/documents/:docId/review")
  @HttpCode(200)
  async review(
    @Staff() staff: StaffContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("docId", ParseUUIDPipe) docId: string,
    @Body(new ZodPipe(reviewBody)) body: z.infer<typeof reviewBody>,
  ) {
    const vendor = await this.vendorService.load(id);
    if (vendor.status !== "under_review" && vendor.status !== "approved") {
      throw new ConflictException("Documents are reviewed once the vendor has submitted the application.");
    }
    if (body.status === "rejected" && (body.note?.length ?? 0) < 3) {
      throw new BadRequestException("Say what's wrong with the document so the vendor can fix it.");
    }
    const [updated] = await this.db
      .update(vendorDocuments)
      .set({ status: body.status, note: body.note ?? null, reviewedBy: staff.user.id, reviewedAt: new Date() })
      .where(and(eq(vendorDocuments.id, docId), eq(vendorDocuments.vendorId, id)))
      .returning();
    if (!updated) throw new NotFoundException("Not found");
    return { document: this.vendorService.documentDto(updated) };
  }

  @Post(":id/approve")
  @HttpCode(200)
  async approve(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    const state = await this.vendorService.onboarding(id);
    const blockers = this.vendorService.approvalBlockers(state);
    if (blockers.length) throw new ConflictException({ message: `Can't approve yet: ${blockers.join(" ")}`, blockers });
    const [updated] = await this.db
      .update(vendors)
      .set({ status: "approved", statusReason: null, approvedAt: new Date(), approvedBy: staff.user.id })
      .where(and(eq(vendors.id, id), eq(vendors.status, "under_review")))
      .returning();
    if (!updated) throw new ConflictException("The application isn't under review.");
    await this.tell(
      id,
      "Your shop is approved",
      "Good news: your shop has been approved. Sign in to the vendor portal to get started.",
    );
    return { vendor: this.vendorService.vendorDto(updated) };
  }

  @Post(":id/reject")
  @HttpCode(200)
  async reject(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reasonBody)) body: z.infer<typeof reasonBody>,
  ) {
    await this.vendorService.load(id);
    const [updated] = await this.db
      .update(vendors)
      .set({ status: "rejected", statusReason: body.reason })
      .where(and(eq(vendors.id, id), eq(vendors.status, "under_review")))
      .returning();
    if (!updated) throw new ConflictException("Only an application under review can be rejected.");
    await this.tell(
      id,
      "About your shop application",
      `We couldn't approve your application yet: ${body.reason}. You can fix this in the vendor portal and submit again.`,
    );
    return { vendor: this.vendorService.vendorDto(updated) };
  }

  /** Stops a shop at once: signed-in vendor sessions end, and the portal becomes read-only. */
  @Post(":id/suspend")
  @HttpCode(200)
  async suspend(
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reasonBody)) body: z.infer<typeof reasonBody>,
  ) {
    await this.vendorService.load(id);
    const [updated] = await this.db
      .update(vendors)
      .set({ status: "suspended", statusReason: body.reason })
      .where(and(eq(vendors.id, id), eq(vendors.status, "approved")))
      .returning();
    if (!updated) throw new ConflictException("Only an approved shop can be suspended.");
    const members = await this.db
      .select({ userId: vendorMembers.userId })
      .from(vendorMembers)
      .where(eq(vendorMembers.vendorId, id));
    if (members.length) {
      await this.db.delete(sessionRows).where(
        and(
          eq(sessionRows.kind, "vendor"),
          inArray(
            sessionRows.userId,
            members.map((member) => member.userId),
          ),
        ),
      );
    }
    await this.tell(
      id,
      "Your shop has been suspended",
      `Your shop is suspended: ${body.reason}. Contact support to find out what to do next.`,
    );
    return { vendor: this.vendorService.vendorDto(updated) };
  }

  @Post(":id/reinstate")
  @HttpCode(200)
  async reinstate(@Param("id", ParseUUIDPipe) id: string) {
    await this.vendorService.load(id);
    const [updated] = await this.db
      .update(vendors)
      .set({ status: "approved", statusReason: null })
      .where(and(eq(vendors.id, id), eq(vendors.status, "suspended")))
      .returning();
    if (!updated) throw new ConflictException("Only a suspended shop can be reinstated.");
    await this.tell(
      id,
      "Your shop is active again",
      "Your shop has been reinstated. You can sign in to the vendor portal again.",
    );
    return { vendor: this.vendorService.vendorDto(updated) };
  }

  /** Switches payouts to the account an approved vendor asked for. */
  @Post(":id/bank-accounts/:bankId/activate")
  @HttpCode(200)
  async activateBank(@Param("id", ParseUUIDPipe) id: string, @Param("bankId", ParseUUIDPipe) bankId: string) {
    await this.vendorService.load(id);
    const [bank] = await this.db
      .select()
      .from(vendorBankAccounts)
      .where(and(eq(vendorBankAccounts.id, bankId), eq(vendorBankAccounts.vendorId, id)));
    if (!bank) throw new NotFoundException("Not found");
    if (!bank.verifiedAt) throw new ConflictException("That account hasn't been verified.");
    if (bank.isDefault) throw new ConflictException("That account is already the payout account.");
    await this.db.transaction(async (tx) => {
      await tx.update(vendorBankAccounts).set({ isDefault: false }).where(eq(vendorBankAccounts.vendorId, id));
      await tx.update(vendorBankAccounts).set({ isDefault: true }).where(eq(vendorBankAccounts.id, bankId));
    });
    await this.tell(
      id,
      "Payout account changed",
      `Payouts now go to your ${bank.bankName} account ending ${bank.accountLast4}. If you didn't ask for this, contact support right away.`,
    );
    return { bankAccount: this.vendorService.bankDto({ ...bank, isDefault: true }) };
  }

  /** Emails the owner. A failed email never fails the decision. */
  private async tell(vendorId: string, subject: string, text: string): Promise<void> {
    const owner = await this.vendorService.ownerOf(vendorId);
    if (!owner?.email) return;
    await this.messaging.email({ to: owner.email, subject, text }).catch(() => undefined);
  }
}
