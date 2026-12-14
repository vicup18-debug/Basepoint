import { and, eq, inArray } from "drizzle-orm";
import type { ShopperDto } from "@sidi/shared";
import type { DbOrTx } from "../db/client";
import { addresses, orders, users } from "../db/schema";

const PAID_STATUSES = ["paid", "packed", "ready_for_pickup", "dispatched", "delivered"] as const;

export function initials(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((name) => name[0]?.toUpperCase() ?? "")
    .join("");
}

/** The signed-in shopper as the storefront sees them (top bar, greeting, account header). */
export async function loadShopper(db: DbOrTx, userId: string): Promise<ShopperDto | null> {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) return null;
  const [address] = await db
    .select()
    .from(addresses)
    .where(and(eq(addresses.userId, userId), eq(addresses.isDefault, true)))
    .limit(1);
  const [paid] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.userId, userId), inArray(orders.status, [...PAID_STATUSES])))
    .limit(1);
  const names = user.fullName.trim().split(/\s+/);
  return {
    id: user.id,
    fullName: user.fullName,
    firstName: names[0] ?? user.fullName,
    phone: user.phone,
    email: user.email,
    initials: initials(user.fullName),
    defaultAddressLabel: address ? (address.label ?? address.name ?? "Home") : null,
    defaultAddressArea: address?.area ?? null,
    phoneVerified: Boolean(user.phoneVerifiedAt),
    hasPassword: Boolean(user.passwordHash),
    isNewCustomer: !paid,
  };
}
