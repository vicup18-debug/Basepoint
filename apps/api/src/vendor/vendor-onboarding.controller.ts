import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  Res,
  ServiceUnavailableException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  type StreamableFile,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { and, eq, inArray } from "drizzle-orm";
import type { Response } from "express";
import { z } from "zod";
import { normalisePhone } from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { vendorBankAccounts, vendorDocuments, vendors } from "../db/schema";
import { ZodPipe } from "../common/validation";
import { RateLimiter } from "../common/rate-limit";
import { removeDocument, removeImage, saveDocument, saveImage, type UploadedImage } from "../common/storage";
import { MessagingService } from "../messaging/messaging.service";
import { PaystackClient, PaystackError } from "../payments/paystack.client";
import type { AuthedRequest } from "../auth/session";
import { Vendor, VendorGuard, assertOwner, type VendorContext } from "./vendor.guard";
import { VendorService, assertEditable, isUniqueViolation, openDocument } from "./vendor.service";

const MAX_FILE = { fileSize: 5 * 1024 * 1024 };
const MAX_DOCUMENTS = 10;
const BANKS_CACHE_MS = 12 * 60 * 60_000;

// Only these fields can be changed from the portal. Anything else in the body (status,
// hold days, approval fields...) is dropped by zod, so a vendor can't approve themselves.
const profileSchema = z.object({
  name: z.string().trim().min(2, "Enter your shop name.").max(150).optional(),
  legalName: z.string().trim().min(2, "Enter your registered business name.").max(200).optional(),
  cacNumber: z.string().trim().min(3, "Enter your CAC registration number.").max(30).optional(),
  phone: z.string().trim().min(7, "Enter a valid Nigerian phone number.").max(20).optional(),
  email: z.string().trim().email("Enter a valid email address.").max(150).optional(),
  state: z.string().trim().min(2).max(60).optional(),
  city: z.string().trim().min(2).max(100).optional(),
  addressLine: z.string().trim().min(5, "Enter the street address.").max(255).optional(),
  description: z.string().trim().max(1000, "Keep the description under 1,000 characters.").optional(),
});
const documentKindSchema = z.enum(["cac_certificate", "director_id", "proof_of_address", "other"]);
const bankSchema = z.object({
  bankCode: z
    .string()
    .trim()
    .regex(/^\d{3,6}$/, "Choose your bank."),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{10}$/, "Enter the 10-digit account number."),
});

/** Everything a vendor does to get approved. All queries are scoped to the caller's own vendor. */
@Controller("vendor")
@UseGuards(VendorGuard)
export class VendorOnboardingController {
  // Resolving account names is an oracle for "whose account is this?", so it is limited hard.
  private readonly bankLimiter = new RateLimiter(5, 60 * 60_000);
  private readonly bankIpLimiter = new RateLimiter(Number(process.env.VENDOR_BANK_IP_LIMIT) || 20, 60 * 60_000);
  private banksCache: { at: number; banks: { name: string; code: string }[] } | null = null;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly vendors: VendorService,
    private readonly paystack: PaystackClient,
    private readonly messaging: MessagingService,
  ) {}

  // ---------- shop profile ----------

  @Patch("profile")
  async profile(
    @Vendor() vendor: VendorContext,
    @Body(new ZodPipe(profileSchema)) body: z.infer<typeof profileSchema>,
  ) {
    assertEditable(vendor.vendorStatus);
    const { phone: rawPhone, ...rest } = body;
    const changes: Partial<typeof vendors.$inferInsert> = { ...rest };
    if (rawPhone !== undefined) {
      const phone = normalisePhone(rawPhone);
      if (!phone) throw new BadRequestException("Enter a valid Nigerian phone number.");
      changes.phone = phone;
    }
    if (Object.keys(changes).length === 0) throw new BadRequestException("There's nothing to change.");
    await this.db.update(vendors).set(changes).where(eq(vendors.id, vendor.vendorId));
    return { vendor: this.vendors.vendorDto(await this.vendors.load(vendor.vendorId)) };
  }

  /** The shop logo is a public image (shoppers see it), so it goes with the other photos. */
  @Post("logo")
  @UseInterceptors(FileInterceptor("logo", { limits: MAX_FILE }))
  async logo(@Vendor() vendor: VendorContext, @UploadedFile() file?: UploadedImage) {
    assertEditable(vendor.vendorStatus);
    const url = await saveImage(file, "vendors");
    const current = await this.vendors.load(vendor.vendorId);
    await this.db.update(vendors).set({ logoUrl: url }).where(eq(vendors.id, vendor.vendorId));
    if (current.logoUrl) await removeImage(current.logoUrl);
    return { logoUrl: url };
  }

  // ---------- documents (private) ----------

  @Get("documents")
  async documents(@Vendor() vendor: VendorContext) {
    const docs = await this.vendors.documents(vendor.vendorId);
    return { documents: docs.map((doc) => this.vendors.documentDto(doc)) };
  }

  /** A new upload replaces the unaccepted document of the same kind ("other" can have several). */
  @Post("documents")
  @UseInterceptors(FileInterceptor("file", { limits: MAX_FILE }))
  async upload(@Vendor() vendor: VendorContext, @Body() raw: unknown, @UploadedFile() file?: UploadedImage) {
    assertEditable(vendor.vendorStatus);
    const kind = documentKindSchema.safeParse((raw as { kind?: unknown } | undefined)?.kind);
    if (!kind.success) throw new BadRequestException("Choose what kind of document this is.");
    const existing = await this.vendors.documents(vendor.vendorId);
    if (existing.length >= MAX_DOCUMENTS) throw new BadRequestException("You've reached the limit of 10 documents.");
    const key = await saveDocument(file, `vendor-${vendor.vendorId}`);
    const replaced =
      kind.data === "other" ? [] : existing.filter((doc) => doc.kind === kind.data && doc.status !== "accepted");
    await this.db.transaction(async (tx) => {
      if (replaced.length)
        await tx.delete(vendorDocuments).where(
          and(
            eq(vendorDocuments.vendorId, vendor.vendorId),
            inArray(
              vendorDocuments.id,
              replaced.map((doc) => doc.id),
            ),
          ),
        );
      await tx.insert(vendorDocuments).values({ vendorId: vendor.vendorId, kind: kind.data, url: `private:${key}` });
    });
    for (const doc of replaced) await removeDocument(doc.url.replace(/^private:/, ""));
    const docs = await this.vendors.documents(vendor.vendorId);
    return { documents: docs.map((doc) => this.vendors.documentDto(doc)) };
  }

  @Delete("documents/:id")
  async removeDoc(@Vendor() vendor: VendorContext, @Param("id", ParseUUIDPipe) id: string) {
    assertEditable(vendor.vendorStatus);
    const [doc] = await this.db
      .select()
      .from(vendorDocuments)
      .where(and(eq(vendorDocuments.id, id), eq(vendorDocuments.vendorId, vendor.vendorId)));
    if (!doc) throw new NotFoundException("Not found");
    if (doc.status === "accepted")
      throw new BadRequestException("Accepted documents can't be removed. Upload a new one instead.");
    await this.db.delete(vendorDocuments).where(eq(vendorDocuments.id, doc.id));
    await removeDocument(doc.url.replace(/^private:/, ""));
    return { ok: true };
  }

  /** The owner's own copy. Another shop's document id is simply "not found". */
  @Get("documents/:id/file")
  async file(
    @Vendor() vendor: VendorContext,
    @Param("id", ParseUUIDPipe) id: string,
    @Res({ passthrough: true }) response: Response,
  ): Promise<StreamableFile> {
    const [doc] = await this.db
      .select()
      .from(vendorDocuments)
      .where(and(eq(vendorDocuments.id, id), eq(vendorDocuments.vendorId, vendor.vendorId)));
    if (!doc) throw new NotFoundException("Not found");
    return openDocument(doc, response);
  }

  // ---------- payout account ----------

  /** The bank picker. Cached, because the list barely changes. */
  @Get("banks")
  async banks() {
    if (!this.paystack.enabled) throw new ServiceUnavailableException("Bank verification isn't available right now.");
    if (!this.banksCache || Date.now() - this.banksCache.at > BANKS_CACHE_MS) {
      try {
        this.banksCache = { at: Date.now(), banks: await this.paystack.listBanks() };
      } catch {
        throw new ServiceUnavailableException("We couldn't load the list of banks. Try again shortly.");
      }
    }
    return { banks: this.banksCache.banks };
  }

  /**
   * Sets where payouts go. The name comes from the bank (never from what the vendor types) and the
   * full number is never stored: only Paystack's recipient code and the last 4 digits.
   * Before approval it replaces the account. AFTER approval it is only a request: the new account
   * waits for staff to activate it, so someone who takes over a vendor's login can't redirect payouts.
   */
  @Put("bank-account")
  async setBank(
    @Vendor() vendor: VendorContext,
    @Req() request: AuthedRequest,
    @Body(new ZodPipe(bankSchema)) body: z.infer<typeof bankSchema>,
  ) {
    assertOwner(vendor);
    assertEditable(vendor.vendorStatus);
    if (!this.paystack.enabled)
      throw new ServiceUnavailableException("Bank verification isn't available right now. Try again later.");
    const tooMany = "Too many bank checks. Try again in an hour.";
    this.bankLimiter.hit(vendor.vendorId, tooMany);
    this.bankIpLimiter.hit(request.ip ?? "?", tooMany);

    let accountName: string;
    let recipient: { recipientCode: string; bankName: string | null };
    try {
      accountName = (await this.paystack.resolveAccount(body.accountNumber, body.bankCode)).accountName;
      recipient = await this.paystack.createTransferRecipient({
        name: accountName,
        accountNumber: body.accountNumber,
        bankCode: body.bankCode,
      });
    } catch (error) {
      if (error instanceof PaystackError && [400, 404, 422].includes(error.status)) {
        throw new BadRequestException("We couldn't verify that account. Check the bank and the account number.");
      }
      throw new ServiceUnavailableException("We couldn't reach our payment partner. Try again shortly.");
    }

    const approved = vendor.vendorStatus === "approved";
    let saved: typeof vendorBankAccounts.$inferSelect;
    try {
      saved = await this.db.transaction(async (tx) => {
        const current = await tx
          .select()
          .from(vendorBankAccounts)
          .where(eq(vendorBankAccounts.vendorId, vendor.vendorId));
        if (current.some((bank) => bank.isDefault && bank.paystackRecipientCode === recipient.recipientCode)) {
          throw new BadRequestException("That's already your payout account.");
        }
        // Before approval everything is replaced; after it, only an earlier pending request is.
        await tx
          .delete(vendorBankAccounts)
          .where(
            and(
              eq(vendorBankAccounts.vendorId, vendor.vendorId),
              approved ? eq(vendorBankAccounts.isDefault, false) : undefined,
            ),
          );
        const [row] = await tx
          .insert(vendorBankAccounts)
          .values({
            vendorId: vendor.vendorId,
            bankCode: body.bankCode,
            bankName: recipient.bankName ?? "Bank",
            accountName,
            accountLast4: body.accountNumber.slice(-4),
            paystackRecipientCode: recipient.recipientCode,
            verifiedAt: new Date(),
            isDefault: !approved,
          })
          .returning();
        return row!;
      });
    } catch (error) {
      // Paystack returns the same recipient for the same account, so this means another shop has it.
      if (isUniqueViolation(error, "recipient_code")) {
        throw new ConflictException(
          "This bank account is already linked to another shop. Contact support if it's yours.",
        );
      }
      throw error;
    }

    if (approved && vendor.user.email) {
      await this.messaging
        .email({
          to: vendor.user.email,
          subject: "Payout account change requested",
          text: `A new payout account (${saved.bankName}, ending ${saved.accountLast4}) was requested for your shop. It will be used after our team approves it. If this wasn't you, contact support right away and change your password.`,
        })
        .catch(() => undefined);
    }
    return { bankAccount: this.vendors.bankDto(saved), pendingReview: approved };
  }

  // ---------- submit ----------

  /** "Submit for review": the owner sends a complete application to staff. A rejected one can be fixed and sent again. */
  @Post("submit")
  @HttpCode(200)
  async submit(@Vendor() vendor: VendorContext) {
    assertOwner(vendor);
    const state = await this.vendors.onboarding(vendor.vendorId);
    if (state.vendor.status !== "applied" && state.vendor.status !== "rejected") {
      throw new ConflictException("Your application has already been submitted.");
    }
    if (state.missing.length) {
      throw new BadRequestException({
        message: `Finish these first: ${state.missing.join(", ")}.`,
        missing: state.missing,
      });
    }
    const [updated] = await this.db
      .update(vendors)
      .set({ status: "under_review", statusReason: null })
      .where(and(eq(vendors.id, vendor.vendorId), inArray(vendors.status, ["applied", "rejected"])))
      .returning();
    if (!updated) throw new ConflictException("Your application has already been submitted.");
    return { status: updated.status };
  }
}
