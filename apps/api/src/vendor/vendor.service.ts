import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { ForbiddenException, Injectable, NotFoundException, StreamableFile } from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";
import type { Response } from "express";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { vendorBankAccounts, vendorDocuments, vendorMembers, vendors, users } from "../db/schema";
import { documentFile } from "../common/storage";
import { HOUSE_VENDOR_SLUG } from "../common/sellable";

/** Documents every vendor must upload (and staff must accept) before approval. */
export const REQUIRED_DOCUMENTS = ["cac_certificate", "director_id"] as const;
export const DOCUMENT_LABELS: Record<string, string> = {
  cac_certificate: "CAC registration certificate",
  director_id: "Director's ID",
  proof_of_address: "Proof of address",
  other: "Other document",
};

export type VendorRow = typeof vendors.$inferSelect;
export type DocumentRow = typeof vendorDocuments.$inferSelect;
export type BankRow = typeof vendorBankAccounts.$inferSelect;

/** Postgres unique-violation (23505), whether or not the driver wrapped it. */
export function isUniqueViolation(error: unknown, constraintHint?: string): boolean {
  const e = error as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } } | null;
  const code = e?.code ?? e?.cause?.code;
  const constraint = e?.constraint ?? e?.cause?.constraint ?? "";
  return code === "23505" && (!constraintHint || constraint.includes(constraintHint));
}

export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "shop";
}

const NOISE = new Set([
  "LTD",
  "LIMITED",
  "NIG",
  "NIGERIA",
  "ENTERPRISES",
  "ENTERPRISE",
  "VENTURES",
  "STORES",
  "STORE",
  "AND",
  "SONS",
  "CO",
  "COMPANY",
  "PLC",
  "RC",
  "BN",
]);
function nameTokens(value: string): string[] {
  return value
    .toUpperCase()
    .replace(/[^A-Z ]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1 && !NOISE.has(token));
}
/**
 * A hint for the reviewer, never a decision: do the bank's account name and any of the
 * vendor's names (registered name, shop name, owner) share a meaningful word?
 */
export function namesLookRelated(accountName: string, ...others: (string | null | undefined)[]): boolean {
  const account = new Set(nameTokens(accountName));
  return others.some((other) => other && nameTokens(other).some((token) => account.has(token)));
}

@Injectable()
export class VendorService {
  constructor(@InjectDb() private readonly db: Database) {}

  async load(vendorId: string): Promise<VendorRow> {
    const [vendor] = await this.db.select().from(vendors).where(eq(vendors.id, vendorId));
    // The store's own products belong to a built-in "house" vendor. It is not a shop anyone applies to
    // or staff manage: suspending it would take the whole existing store off sale.
    if (!vendor || vendor.slug === HOUSE_VENDOR_SLUG) throw new NotFoundException("Not found");
    return vendor;
  }

  documents(vendorId: string): Promise<DocumentRow[]> {
    return this.db
      .select()
      .from(vendorDocuments)
      .where(eq(vendorDocuments.vendorId, vendorId))
      .orderBy(asc(vendorDocuments.createdAt));
  }

  bankAccounts(vendorId: string): Promise<BankRow[]> {
    return this.db
      .select()
      .from(vendorBankAccounts)
      .where(eq(vendorBankAccounts.vendorId, vendorId))
      .orderBy(asc(vendorBankAccounts.createdAt));
  }

  /** The vendor's sign-in account (the owner): name and email for notices. */
  async ownerOf(vendorId: string): Promise<{ id: string; fullName: string; email: string | null } | null> {
    const [owner] = await this.db
      .select({ id: users.id, fullName: users.fullName, email: users.email })
      .from(vendorMembers)
      .innerJoin(users, eq(users.id, vendorMembers.userId))
      .where(and(eq(vendorMembers.vendorId, vendorId), eq(vendorMembers.role, "owner")))
      .limit(1);
    return owner ?? null;
  }

  /** What is still missing before the application can be submitted. */
  async onboarding(vendorId: string) {
    const vendor = await this.load(vendorId);
    const [docs, banks] = await Promise.all([this.documents(vendorId), this.bankAccounts(vendorId)]);
    const activeBank = banks.find((bank) => bank.isDefault) ?? null;
    const pendingBank = banks.find((bank) => !bank.isDefault) ?? null;
    const missing: string[] = [];
    if (!vendor.legalName) missing.push("Registered business name");
    if (!vendor.cacNumber) missing.push("CAC registration number");
    if (!vendor.state || !vendor.city) missing.push("Business location");
    if (!vendor.addressLine) missing.push("Pickup address");
    for (const kind of REQUIRED_DOCUMENTS) {
      if (!docs.some((doc) => doc.kind === kind && doc.status !== "rejected")) missing.push(DOCUMENT_LABELS[kind]!);
    }
    if (!activeBank) missing.push("Bank account for payouts");
    return {
      vendor,
      docs,
      banks,
      activeBank,
      pendingBank,
      missing,
      canSubmit: missing.length === 0 && (vendor.status === "applied" || vendor.status === "rejected"),
    };
  }

  /** Staff must have accepted every required document and verified a payout account to approve. */
  approvalBlockers(state: Awaited<ReturnType<VendorService["onboarding"]>>): string[] {
    const blockers: string[] = [];
    if (state.vendor.status !== "under_review") blockers.push("The application isn't under review.");
    for (const kind of REQUIRED_DOCUMENTS) {
      if (!state.docs.some((doc) => doc.kind === kind && doc.status === "accepted")) {
        blockers.push(`${DOCUMENT_LABELS[kind]} hasn't been accepted.`);
      }
    }
    if (!state.activeBank?.verifiedAt) blockers.push("There's no verified payout account.");
    if (!state.vendor.legalName || !state.vendor.cacNumber) blockers.push("Business details are incomplete.");
    return blockers;
  }

  // ---- what the apps see (never file locations or Paystack recipient codes) ----

  vendorDto(vendor: VendorRow) {
    return {
      id: vendor.id,
      name: vendor.name,
      slug: vendor.slug,
      status: vendor.status,
      statusReason: vendor.statusReason,
      legalName: vendor.legalName,
      cacNumber: vendor.cacNumber,
      phone: vendor.phone,
      email: vendor.email,
      state: vendor.state,
      city: vendor.city,
      addressLine: vendor.addressLine,
      description: vendor.description,
      logoUrl: vendor.logoUrl,
      approvedAt: vendor.approvedAt,
      createdAt: vendor.createdAt,
    };
  }

  documentDto(doc: DocumentRow) {
    return {
      id: doc.id,
      kind: doc.kind,
      label: DOCUMENT_LABELS[doc.kind] ?? doc.kind,
      status: doc.status,
      note: doc.note,
      createdAt: doc.createdAt,
    };
  }

  bankDto(bank: BankRow) {
    return {
      id: bank.id,
      bankName: bank.bankName,
      accountName: bank.accountName,
      accountLast4: bank.accountLast4,
      verifiedAt: bank.verifiedAt,
      isDefault: bank.isDefault,
    };
  }
}

/** Throws unless the vendor may still change things (suspended vendors are read-only). */
export function assertEditable(status: VendorRow["status"]): void {
  if (status === "suspended") throw new ForbiddenException("This shop is suspended. Contact support.");
}

/**
 * Streams a private document. Callers MUST already have checked that the person may see it
 * (the owner's vendor, or the main admin): this does no access check of its own.
 */
export async function openDocument(doc: DocumentRow, response: Response): Promise<StreamableFile> {
  const key = doc.url.startsWith("private:") ? doc.url.slice("private:".length) : "";
  const file = documentFile(key);
  if (!file) throw new NotFoundException("Not found");
  await stat(file.path).catch(() => {
    throw new NotFoundException("Not found");
  });
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Cache-Control", "private, no-store");
  return new StreamableFile(createReadStream(file.path), {
    type: file.mimeType,
    disposition: `attachment; filename="${doc.kind}.${file.ext}"`,
  });
}
