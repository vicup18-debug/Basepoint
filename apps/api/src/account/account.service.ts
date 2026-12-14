import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import {
  normalisePhone,
  type AccountDto,
  type NotificationPrefsDto,
  type ProductDto,
  type SavedAddressDto,
} from "@sidi/shared";
import { InjectDb } from "../db/database.module";
import type { Database } from "../db/client";
import { addresses, orders, products, savedCards, savedItems, users } from "../db/schema";
import { sellableProduct } from "../common/sellable";
import { CatalogService } from "../catalog/catalog.service";
import { hashPassword, verifyPassword } from "../auth/crypto";
import { checkPassword } from "../auth/auth.service";
import { SessionService, type SessionUser } from "../auth/session";
import type { AddressInputParsed } from "../checkout/checkout.schemas";
import { loadShopper } from "./shopper";

type AddressRow = typeof addresses.$inferSelect;

export function toAddressDto(address: AddressRow): SavedAddressDto {
  return {
    id: address.id,
    label: address.label ?? "Other",
    name: address.name,
    fullName: address.fullName,
    phone: address.phone,
    line1: address.line1,
    area: address.area,
    city: address.city,
    state: address.state,
    landmark: address.landmark,
    latitude: address.latitude ? Number(address.latitude) : null,
    longitude: address.longitude ? Number(address.longitude) : null,
    isDefault: address.isDefault,
  };
}

/** Account page, saved addresses and saved items for the signed-in shopper. */
@Injectable()
export class AccountService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly catalog: CatalogService,
    private readonly sessions: SessionService,
  ) {}

  async account(user: SessionUser): Promise<AccountDto> {
    const shopper = await loadShopper(this.db, user.id);
    if (!shopper) throw new NotFoundException("Account not found");
    const [orderCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(orders)
      .where(eq(orders.userId, user.id));
    const [savedCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(savedItems)
      .innerJoin(products, eq(products.id, savedItems.productId))
      .where(and(eq(savedItems.userId, user.id), sellableProduct));
    const [addressCount] = await this.db
      .select({ count: sql<number>`count(*)::int` })
      .from(addresses)
      .where(and(eq(addresses.userId, user.id), isNull(addresses.archivedAt)));
    const cards = await this.db
      .select()
      .from(savedCards)
      .where(eq(savedCards.userId, user.id))
      .orderBy(desc(savedCards.isDefault), asc(savedCards.createdAt));
    return {
      shopper,
      counts: {
        orders: orderCount?.count ?? 0,
        savedItems: savedCount?.count ?? 0,
        addresses: addressCount?.count ?? 0,
      },
      notifications: prefs(user),
      cards: cards.map((card) => ({
        id: card.id,
        brand: card.brand,
        last4: card.last4,
        expMonth: card.expMonth,
        expYear: card.expYear,
        holderName: user.fullName,
        isDefault: card.isDefault,
      })),
    };
  }

  async updateProfile(user: SessionUser, input: { fullName: string; email?: string | null }) {
    const email = input.email?.trim().toLowerCase() || null;
    if (email && email !== user.email) {
      const [taken] = await this.db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, email), ne(users.id, user.id)));
      if (taken) throw new ConflictException("That email is already used by another account.");
    }
    if (!email && user.passwordHash) {
      throw new BadRequestException("Your email is how you sign in with your password, so it can't be removed.");
    }
    await this.db.update(users).set({ fullName: input.fullName.trim(), email }).where(eq(users.id, user.id));
    return { shopper: await loadShopper(this.db, user.id) };
  }

  /** "Change password", or set one for an account that signs in with a code or Google. */
  async changePassword(
    user: SessionUser,
    input: { currentPassword?: string; newPassword: string },
    sessionId?: string,
  ) {
    if (user.passwordHash && !(await verifyPassword(input.currentPassword ?? "", user.passwordHash))) {
      throw new BadRequestException("Your current password isn't right.");
    }
    if (!user.email)
      throw new BadRequestException("Add your email address first: it's how you sign in with a password.");
    checkPassword(input.newPassword);
    await this.db
      .update(users)
      .set({ passwordHash: await hashPassword(input.newPassword) })
      .where(eq(users.id, user.id));
    // Other browsers are signed out; this one stays signed in.
    await this.sessions.destroyAllExcept(user.id, sessionId);
    return { ok: true as const };
  }

  async updateNotifications(user: SessionUser, input: Partial<NotificationPrefsDto>): Promise<NotificationPrefsDto> {
    const [updated] = await this.db
      .update(users)
      .set({
        ...(input.sms !== undefined ? { notifySms: input.sms } : {}),
        ...(input.whatsapp !== undefined ? { notifyWhatsapp: input.whatsapp } : {}),
        ...(input.email !== undefined ? { notifyEmail: input.email } : {}),
        ...(input.deals !== undefined ? { marketingOptIn: input.deals } : {}),
      })
      .where(eq(users.id, user.id))
      .returning();
    return prefs(updated!);
  }

  // ---------- Addresses ----------

  async addresses(user: SessionUser): Promise<SavedAddressDto[]> {
    const rows = await this.db
      .select()
      .from(addresses)
      .where(and(eq(addresses.userId, user.id), isNull(addresses.archivedAt)))
      .orderBy(desc(addresses.isDefault), asc(addresses.createdAt));
    return rows.map(toAddressDto);
  }

  async addAddress(user: SessionUser, input: AddressInputParsed): Promise<SavedAddressDto> {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(and(eq(addresses.userId, user.id), isNull(addresses.archivedAt)))
        .limit(1);
      // The first address becomes the default.
      const isDefault = Boolean(input.isDefault) || !existing;
      if (isDefault) await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id));
      const [created] = await tx
        .insert(addresses)
        .values({ ...addressValues(input), userId: user.id, isDefault })
        .returning();
      return toAddressDto(created!);
    });
  }

  async updateAddress(user: SessionUser, id: string, input: AddressInputParsed): Promise<SavedAddressDto> {
    return this.db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(addresses)
        .where(and(eq(addresses.id, id), eq(addresses.userId, user.id), isNull(addresses.archivedAt)));
      if (!current) throw new NotFoundException("Address not found");
      // Past orders point at this row; edit a copy so their "Delivering to" stays as it was.
      const [used] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.addressId, id)).limit(1);
      const isDefault = input.isDefault ?? current.isDefault;
      if (isDefault) await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id));
      if (used) {
        await tx.update(addresses).set({ archivedAt: new Date(), isDefault: false }).where(eq(addresses.id, id));
        const [copy] = await tx
          .insert(addresses)
          .values({ ...addressValues(input), userId: user.id, isDefault, createdAt: current.createdAt })
          .returning();
        return toAddressDto(copy!);
      }
      const [updated] = await tx
        .update(addresses)
        .set({ ...addressValues(input), isDefault })
        .where(eq(addresses.id, id))
        .returning();
      return toAddressDto(updated!);
    });
  }

  /** "Delete this address". Past orders keep it; it just stops being offered. */
  async deleteAddress(user: SessionUser, id: string): Promise<{ ok: true }> {
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .update(addresses)
        .set({ archivedAt: new Date(), isDefault: false })
        .where(and(eq(addresses.id, id), eq(addresses.userId, user.id), isNull(addresses.archivedAt)))
        .returning();
      if (!current) throw new NotFoundException("Address not found");
      if (current.isDefault) {
        const [next] = await tx
          .select({ id: addresses.id })
          .from(addresses)
          .where(and(eq(addresses.userId, user.id), isNull(addresses.archivedAt)))
          .orderBy(asc(addresses.createdAt))
          .limit(1);
        if (next) await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, next.id));
      }
    });
    return { ok: true };
  }

  async setDefaultAddress(user: SessionUser, id: string): Promise<{ ok: true }> {
    await this.db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(and(eq(addresses.id, id), eq(addresses.userId, user.id), isNull(addresses.archivedAt)));
      if (!current) throw new NotFoundException("Address not found");
      await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.userId, user.id));
      await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, id));
    });
    return { ok: true };
  }

  // ---------- Saved cards ----------

  async removeCard(user: SessionUser, id: string): Promise<{ ok: true }> {
    const [removed] = await this.db
      .delete(savedCards)
      .where(and(eq(savedCards.id, id), eq(savedCards.userId, user.id)))
      .returning();
    if (!removed) throw new NotFoundException("Card not found");
    if (removed.isDefault) {
      const [next] = await this.db
        .select({ id: savedCards.id })
        .from(savedCards)
        .where(eq(savedCards.userId, user.id))
        .limit(1);
      if (next) await this.db.update(savedCards).set({ isDefault: true }).where(eq(savedCards.id, next.id));
    }
    return { ok: true };
  }

  async setDefaultCard(user: SessionUser, id: string): Promise<{ ok: true }> {
    const [card] = await this.db
      .select({ id: savedCards.id })
      .from(savedCards)
      .where(and(eq(savedCards.id, id), eq(savedCards.userId, user.id)));
    if (!card) throw new NotFoundException("Card not found");
    await this.db.update(savedCards).set({ isDefault: false }).where(eq(savedCards.userId, user.id));
    await this.db.update(savedCards).set({ isDefault: true }).where(eq(savedCards.id, id));
    return { ok: true };
  }

  // ---------- Saved items ----------

  async savedItems(user: SessionUser): Promise<ProductDto[]> {
    const rows = await this.db
      .select({ productId: savedItems.productId })
      .from(savedItems)
      .where(eq(savedItems.userId, user.id))
      .orderBy(desc(savedItems.createdAt));
    return this.catalog.productsByIds(rows.map((row) => row.productId));
  }

  async save(user: SessionUser, productId: string): Promise<{ ok: true }> {
    const [product] = await this.db.select({ id: products.id }).from(products).where(eq(products.id, productId));
    if (!product) throw new NotFoundException("Product not found");
    await this.db.insert(savedItems).values({ userId: user.id, productId }).onConflictDoNothing();
    return { ok: true };
  }

  async unsave(user: SessionUser, productId: string): Promise<{ ok: true }> {
    await this.db.delete(savedItems).where(and(eq(savedItems.userId, user.id), eq(savedItems.productId, productId)));
    return { ok: true };
  }

  /** Items saved while signed out join the account at sign-in. */
  async mergeSaved(user: SessionUser, productIds: string[]): Promise<string[]> {
    if (productIds.length) {
      const existing = await this.db.select({ id: products.id }).from(products).where(inArray(products.id, productIds));
      if (existing.length) {
        await this.db
          .insert(savedItems)
          .values(existing.map((product) => ({ userId: user.id, productId: product.id })))
          .onConflictDoNothing();
      }
    }
    const rows = await this.db
      .select({ productId: savedItems.productId })
      .from(savedItems)
      .where(eq(savedItems.userId, user.id))
      .orderBy(desc(savedItems.createdAt));
    return rows.map((row) => row.productId);
  }
}

function prefs(user: SessionUser): NotificationPrefsDto {
  return { sms: user.notifySms, whatsapp: user.notifyWhatsapp, email: user.notifyEmail, deals: user.marketingOptIn };
}

function addressValues(input: AddressInputParsed) {
  const { isDefault: _isDefault, phone, latitude, longitude, ...rest } = input;
  return {
    ...rest,
    name: rest.name || null,
    landmark: rest.landmark || null,
    phone: normalisePhone(phone) ?? phone,
    latitude: latitude?.toFixed(6) ?? null,
    longitude: longitude?.toFixed(6) ?? null,
  };
}
