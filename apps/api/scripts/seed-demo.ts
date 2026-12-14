/**
 * Staff, riders, promotions and (development only) the demo customers and orders from the
 * Figma admin, rider and shopper frames. Names, phones and emails are the design's
 * PLACEHOLDERS. Safe to re-run: the demo orders are recreated on every run.
 */
import { and, eq, inArray, sql } from "drizzle-orm";
import { hashPassword } from "../src/auth/crypto";
import type { Database } from "../src/db/client";
import {
  addresses,
  auditLogs,
  cashHandIns,
  deliveries,
  notifications,
  orderItems,
  orderStatusEvents,
  orders,
  payments,
  productVariants,
  products,
  promotions,
  riders,
  savedCards,
  savedItems,
  sessions,
  staffAlerts,
  stockSyncRuns,
  userBranchAssignments,
  users,
} from "../src/db/schema";

export const DEMO_PHONE = "+2348031234567";
/** Development-only password for the demo shopper (sign in with ada.okafor@gmail.com). */
export const DEMO_PASSWORD = "SidiDemo2026!";
/** Development-only password for the demo staff (grace@sidiandsons.ng and the branch managers). */
export const DEMO_STAFF_PASSWORD = "SidiStaff2026!";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000);
const at = (iso: string) => new Date(iso);

// ---------- Promotions (Promotions frame) ----------

export async function seedPromotions(db: Database, categoryIds: Map<string, string>) {
  const list = [
    {
      code: "SIDI10",
      description: "10% off your first order above ₦10,000 with SIDI10.",
      discountType: "percentage" as const,
      discountValue: "10",
      minOrderValue: "10000",
      firstOrderOnly: true,
      appliesTo: "subtotal",
      startsAt: at("2026-09-01T00:00:00+01:00"),
      expiresAt: at("2027-01-01T00:00:00+01:00"),
      used: 248,
    },
    {
      code: "DELIVER500",
      description: "₦500 off delivery on orders above ₦15,000 with DELIVER500. Once per customer.",
      discountType: "fixed_amount" as const,
      discountValue: "500",
      minOrderValue: "15000",
      appliesTo: "delivery_fee",
      maxUses: 500,
      usesPerCustomer: 1,
      startsAt: at("2026-10-01T00:00:00+01:00"),
      expiresAt: at("2026-11-01T00:00:00+01:00"),
      used: 96,
    },
    {
      code: "BULK1000",
      description: "₦1,000 off orders above ₦50,000 with BULK1000. Once per customer.",
      discountType: "fixed_amount" as const,
      discountValue: "1000",
      minOrderValue: "50000",
      appliesTo: "subtotal",
      maxUses: 300,
      usesPerCustomer: 1,
      startsAt: at("2026-10-01T00:00:00+01:00"),
      expiresAt: at("2026-11-01T00:00:00+01:00"),
      used: 68,
    },
    {
      code: "XMAS15",
      description: "15% off selected categories on orders above ₦20,000 with XMAS15. Valid 15 to 26 Dec.",
      discountType: "percentage" as const,
      discountValue: "15",
      minOrderValue: "20000",
      appliesTo: "categories",
      categoryIds: [categoryIds.get("home-and-kitchen")!, categoryIds.get("electronics")!],
      maxUses: 1000,
      startsAt: at("2026-12-15T00:00:00+01:00"),
      expiresAt: at("2026-12-27T00:00:00+01:00"),
      used: 0,
    },
    {
      code: "SALLAH5",
      description: "5% off orders with SALLAH5. Valid 1 to 30 Jun.",
      discountType: "percentage" as const,
      discountValue: "5",
      minOrderValue: "0",
      appliesTo: "subtotal",
      maxUses: 512,
      kadunaOnly: true,
      startsAt: at("2026-06-01T00:00:00+01:00"),
      expiresAt: at("2026-07-01T00:00:00+01:00"),
      used: 512,
    },
  ];
  const kaduna = await db.query.branches.findMany({
    where: (b, { and: all, eq: is }) => all(is(b.city, "Kaduna"), is(b.isActive, true)),
  });
  for (const { used, kadunaOnly, ...promo } of list as ((typeof list)[number] & {
    kadunaOnly?: boolean;
    categoryIds?: string[];
    maxUses?: number;
    usesPerCustomer?: number;
  })[]) {
    const values = {
      ...promo,
      firstOrderOnly: Boolean(promo.firstOrderOnly),
      branchIds: kadunaOnly ? kaduna.map((b) => b.id) : null,
      categoryIds: promo.categoryIds ?? null,
      maxUses: promo.maxUses ?? null,
      usesPerCustomer: promo.usesPerCustomer ?? null,
    };
    // Usage counts are only set when the code is first created; after that they're real.
    await db
      .insert(promotions)
      .values({ ...values, timesUsed: used })
      .onConflictDoUpdate({ target: promotions.code, set: values });
  }
}

// ---------- Staff (Settings > Branches and staff) ----------

export async function seedStaff(db: Database, branchIds: Map<string, string>) {
  const dev = process.env.NODE_ENV !== "production";
  const people: {
    email: string;
    fullName: string;
    role: "super_admin" | "store_admin";
    branch?: string;
    phone?: string;
    password?: string;
  }[] = [];
  if (dev) {
    people.push(
      { email: "grace@sidiandsons.ng", fullName: "Grace Adamu", role: "super_admin", phone: "+2348030000101" },
      {
        email: "aisha@sidiandsons.ng",
        fullName: "Aisha Bello",
        role: "store_admin",
        branch: "malali",
        phone: "+2348030000102",
      },
      {
        email: "yakubu@sidiandsons.ng",
        fullName: "Yakubu Garba",
        role: "store_admin",
        branch: "barnawa",
        phone: "+2348030000103",
      },
      {
        email: "ngozi@sidiandsons.ng",
        fullName: "Ngozi Eze",
        role: "store_admin",
        branch: "ungwan-rimi",
        phone: "+2348030000104",
      },
    );
  }
  // The first General Manager in production (and the CI test account): SEED_STAFF_EMAIL / SEED_STAFF_PASSWORD.
  const envPassword = process.env.SEED_STAFF_PASSWORD?.trim();
  if (envPassword) {
    people.push({
      email: (process.env.SEED_STAFF_EMAIL?.trim() || "manager@sidiandsons.example").toLowerCase(),
      fullName: process.env.SEED_STAFF_NAME?.trim() || "General Manager",
      role: "super_admin",
      password: envPassword,
    });
  }
  const demoHash = dev ? await hashPassword(DEMO_STAFF_PASSWORD) : null;
  for (const person of people) {
    const passwordHash = person.password ? await hashPassword(person.password) : demoHash!;
    const [user] = await db
      .insert(users)
      .values({ email: person.email, fullName: person.fullName, role: person.role, passwordHash, phone: person.phone })
      .onConflictDoUpdate({
        target: users.email,
        set: { fullName: person.fullName, role: person.role, passwordHash, isActive: true },
      })
      .returning();
    await db.delete(userBranchAssignments).where(eq(userBranchAssignments.userId, user!.id));
    if (person.branch)
      await db.insert(userBranchAssignments).values({ userId: user!.id, branchId: branchIds.get(person.branch)! });
    if (person.password) console.log(`Staff user ${person.email} ready (main admin).`);
  }
  // "Last active" on the staff list.
  if (dev) {
    const seen: [string, number][] = [
      ["grace@sidiandsons.ng", 0],
      ["aisha@sidiandsons.ng", 12],
      ["yakubu@sidiandsons.ng", 60],
      ["ngozi@sidiandsons.ng", 26 * 60],
    ];
    for (const [email, minutes] of seen)
      await db
        .update(users)
        .set({ lastActiveAt: minutesAgo(minutes) })
        .where(eq(users.email, email));
  }
}

// ---------- Riders (Riders frame) ----------

// PLACEHOLDER dispatch companies until Sidi and Sons names its delivery partners. There are no
// in-house riders: every rider comes from a dispatch company and is paid per delivery.
const DISPATCH_A = "[Dispatch company A]";
const DISPATCH_B = "[Dispatch company B]";

const RIDERS: {
  key: string;
  fullName: string;
  phone: string;
  provider: string;
  branch: string;
  areas?: string[];
  /** Minutes on duty in the rider app; null: not signed in. */
  onDuty: number | null;
  fee: number;
}[] = [
  {
    key: "musa",
    fullName: "Musa Ibrahim",
    phone: "+2348035521180",
    provider: DISPATCH_A,
    branch: "malali",
    areas: ["malali", "ungwan-rimi"],
    onDuty: 260,
    fee: 1000,
  },
  {
    key: "chinedu",
    fullName: "Chinedu Okeke",
    phone: "+2348120194433",
    provider: DISPATCH_A,
    branch: "malali",
    onDuty: 300,
    fee: 1000,
  },
  {
    key: "yusuf",
    fullName: "Yusuf Danjuma",
    phone: "+2347064489012",
    provider: DISPATCH_B,
    branch: "barnawa",
    onDuty: 320,
    fee: 1200,
  },
  {
    key: "peter",
    fullName: "Peter Audu",
    phone: "+2349052276610",
    provider: DISPATCH_B,
    branch: "barnawa",
    onDuty: 240,
    fee: 1200,
  },
  {
    key: "bala",
    fullName: "Bala Sani",
    phone: "+2348136602047",
    provider: DISPATCH_A,
    branch: "ungwan-rimi",
    onDuty: null,
    fee: 1000,
  },
  {
    key: "sani",
    fullName: "Sani Abdullahi",
    phone: "+2348051132290",
    provider: DISPATCH_B,
    branch: "malali",
    onDuty: null,
    fee: 1000,
  },
  {
    key: "kabiru",
    fullName: "Kabiru Lawal",
    phone: "+2347038841027",
    provider: DISPATCH_B,
    branch: "barnawa",
    onDuty: null,
    fee: 1200,
  },
];

export async function seedRiders(db: Database, branchIds: Map<string, string>): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  if (process.env.NODE_ENV === "production") return ids;
  // The earlier demo Musa had another number.
  await db.update(users).set({ phone: "+2348035521180" }).where(eq(users.phone, "+2348055550100"));
  for (const r of RIDERS) {
    // Every rider can sign in to the rider app with their number.
    const [user] = await db
      .insert(users)
      .values({ phone: r.phone, fullName: r.fullName, role: "rider", phoneVerifiedAt: new Date() })
      .onConflictDoUpdate({ target: users.phone, set: { fullName: r.fullName, role: "rider" } })
      .returning();
    const userId = user!.id;
    const values = {
      fullName: r.fullName,
      phone: r.phone,
      provider: r.provider,
      branchId: branchIds.get(r.branch)!,
      areaBranchIds: r.areas ? r.areas.map((a) => branchIds.get(a)!) : [branchIds.get(r.branch)!],
      vehicle: "motorbike",
      feePerDelivery: r.fee.toFixed(2),
      isAvailable: true,
      isActive: true,
      onDuty: r.onDuty !== null,
      onDutySince: r.onDuty !== null ? minutesAgo(r.onDuty) : null,
    };
    let [existing] = await db.select().from(riders).where(eq(riders.userId, userId));
    existing ??= (await db.select().from(riders).where(eq(riders.phone, r.phone)))[0];
    if (existing)
      [existing] = await db
        .update(riders)
        .set({ ...values, userId })
        .where(eq(riders.id, existing.id))
        .returning();
    else
      [existing] = await db
        .insert(riders)
        .values({ ...values, userId })
        .returning();
    ids.set(r.key, existing!.id);
    // Duty log, so "4h 20m on duty" adds up.
    await db.delete(auditLogs).where(and(eq(auditLogs.entityType, "rider"), eq(auditLogs.entityId, existing!.id)));
    if (values.onDuty) {
      await db.insert(auditLogs).values({
        actorUserId: userId,
        action: "duty_on",
        entityType: "rider",
        entityId: existing!.id,
        createdAt: values.onDutySince!,
      });
    }
  }
  return ids;
}

// ---------- Customers and orders (development only) ----------

interface Customer {
  key: string;
  fullName: string;
  phone: string;
  email: string | null;
  since: Date;
  addresses: {
    label: string;
    name?: string;
    line1: string;
    area: string;
    landmark?: string;
    lat: number;
    lng: number;
    isDefault?: boolean;
  }[];
}

/** Malali branch is at 10.545, 7.43; the Home address is 4.2km by road north of it (₦1,200). */
const CUSTOMERS: Customer[] = [
  {
    key: "ada",
    fullName: "Ada Okafor",
    phone: DEMO_PHONE,
    email: "ada.okafor@gmail.com",
    since: at("2026-03-04T10:00:00+01:00"),
    addresses: [
      {
        label: "Home",
        line1: "14 Isa Kaita Road",
        area: "Malali",
        landmark: "Near the Mobil filling station",
        lat: 10.574052,
        lng: 7.43,
        isDefault: true,
      },
      {
        label: "Work",
        name: "Office",
        line1: "Plot 5, Ahmadu Bello Way",
        area: "Kaduna Central",
        lat: 10.515,
        lng: 7.435,
      },
    ],
  },
  {
    key: "chiamaka",
    fullName: "Chiamaka Eze",
    phone: "+2348124550921",
    email: "chiamaka.eze@yahoo.com",
    since: minutesAgo(7 * 24 * 60),
    addresses: [{ label: "Home", line1: "7 Alkali Road", area: "Malali", lat: 10.552, lng: 7.441, isDefault: true }],
  },
  {
    key: "ibrahim",
    fullName: "Ibrahim Musa",
    phone: "+2347032201188",
    email: "ibrahim.musa@gmail.com",
    since: at("2026-06-12T10:00:00+01:00"),
    addresses: [{ label: "Home", line1: "22 Kachia Road", area: "Barnawa", lat: 10.472, lng: 7.452, isDefault: true }],
  },
  {
    key: "halima",
    fullName: "Halima Yusuf",
    phone: "+2348159024471",
    email: "halima.y@gmail.com",
    since: at("2026-04-08T10:00:00+01:00"),
    addresses: [
      { label: "Home", line1: "3 Yakubu Gowon Way", area: "Malali", lat: 10.556, lng: 7.425, isDefault: true },
      {
        label: "Other",
        name: "Shop",
        line1: "18 Kabala Costain Road",
        area: "Kabala Costain",
        lat: 10.497,
        lng: 7.418,
      },
    ],
  },
  {
    key: "tunde",
    fullName: "Tunde Adeyemi",
    phone: "+2349093145562",
    email: "tunde.adeyemi@gmail.com",
    since: at("2026-07-19T10:00:00+01:00"),
    addresses: [{ label: "Home", line1: "9 Narayi Road", area: "Barnawa", lat: 10.468, lng: 7.459, isDefault: true }],
  },
  {
    key: "emeka",
    fullName: "Emeka Obi",
    phone: "+2348026407739",
    email: "emeka.obi@gmail.com",
    since: at("2026-09-23T10:00:00+01:00"),
    addresses: [
      { label: "Home", line1: "5 Rabah Road", area: "Ungwan Rimi", lat: 10.548, lng: 7.468, isDefault: true },
    ],
  },
  {
    key: "fatima",
    fullName: "Fatima Bello",
    phone: "+2348067783410",
    email: null,
    since: at("2026-08-30T10:00:00+01:00"),
    addresses: [
      { label: "Home", line1: "11 Kanta Road", area: "Ungwan Rimi", lat: 10.536, lng: 7.471, isDefault: true },
    ],
  },
];

type Stage = "new" | "picking" | "packed" | "ready" | "dispatched" | "delivered" | "collected" | "cancelled";

interface DemoOrder {
  number: string;
  customer: string;
  branch: string;
  placed: Date;
  fulfillment: "delivery" | "pickup";
  method: "card" | "bank_transfer" | "mobile_money" | "pay_on_delivery";
  /** [slug, quantity, unit price in naira (defaults to today's price), option] */
  lines: [string, number, number?, string?][];
  deliveryFee?: number;
  km?: string;
  discount?: number;
  address?: string;
  stage: Stage;
  /** Minutes after placing: picking started, packed, handed to rider, delivered. */
  times?: Partial<Record<"picking" | "packed" | "dispatched" | "ready" | "delivered", number>>;
  pickedBy?: string;
  rider?: string;
  picked?: string[];
  weighed?: Record<string, number>;
  /** Pay on delivery, collected by transfer. */
  collected?: boolean;
  card?: boolean;
  note?: string;
  cancelled?: { reason: string; after: number };
}

export async function seedDemo(db: Database, branchIds: Map<string, string>, variantIds: Map<string, string>) {
  const riderIds = await seedRiders(db, branchIds);
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  // ----- Customers -----
  const userIds = new Map<string, string>();
  const addressIds = new Map<string, string>();
  for (const c of CUSTOMERS) {
    const profile = {
      fullName: c.fullName,
      email: c.email,
      phoneVerifiedAt: c.since,
      createdAt: c.since,
      ...(c.key === "ada" ? { passwordHash } : {}),
    };
    const [user] = await db
      .insert(users)
      .values({ phone: c.phone, ...profile })
      .onConflictDoUpdate({ target: users.phone, set: profile })
      .returning();
    userIds.set(c.key, user!.id);
    for (const a of c.addresses) {
      const values = {
        userId: user!.id,
        label: a.label,
        name: a.name ?? null,
        fullName: c.fullName,
        phone: c.phone,
        line1: a.line1,
        area: a.area,
        city: "Kaduna",
        state: "Kaduna",
        landmark: a.landmark ?? null,
        latitude: a.lat.toFixed(6),
        longitude: a.lng.toFixed(6),
        isDefault: Boolean(a.isDefault),
        archivedAt: null,
      };
      // Earlier seeds put Ada in Abuja: move the same rows so past orders keep their address.
      const [existing] = await db
        .select()
        .from(addresses)
        .where(and(eq(addresses.userId, user!.id), eq(addresses.label, a.label)));
      const [saved] = existing
        ? await db.update(addresses).set(values).where(eq(addresses.id, existing.id)).returning()
        : await db.insert(addresses).values(values).returning();
      addressIds.set(`${c.key}:${a.label}`, saved!.id);
    }
  }
  const adaId = userIds.get("ada")!;

  // Saved items from the "Saved items" frame.
  const savedSlugs = [
    "led-floodlight-50w",
    "fresh-orange-juice",
    "ground-spice-mix",
    "badminton-racket",
    "usb-card-reader",
    "trail-mix",
    "vitamin-d3-supplement",
  ];
  const savedProducts = await db
    .select({ id: products.id, slug: products.slug })
    .from(products)
    .where(inArray(products.slug, savedSlugs));
  for (const [index, slug] of savedSlugs.entries()) {
    const product = savedProducts.find((row) => row.slug === slug)!;
    await db
      .insert(savedItems)
      .values({ userId: adaId, productId: product.id, createdAt: minutesAgo(1000 - index) })
      .onConflictDoNothing();
  }
  // The Visa card on Account > Saved cards. Not a real authorisation.
  await db
    .insert(savedCards)
    .values({
      userId: adaId,
      authorizationCode: "AUTH_demo_visa_4417",
      signature: "SIG_demo_visa_4417",
      brand: "visa",
      last4: "4417",
      expMonth: "08",
      expYear: "2028",
      bank: "Demo Bank",
      isDefault: true,
    })
    .onConflictDoNothing();

  // ----- Orders -----
  const prices = new Map(
    (await db.select({ id: productVariants.id, price: productVariants.price }).from(productVariants)).map((row) => [
      row.id,
      Number(row.price),
    ]),
  );
  const names = new Map(
    (await db.select({ slug: products.slug, name: products.name }).from(products)).map((row) => [row.slug, row.name]),
  );
  const T = (minutes: number) => minutesAgo(minutes);

  const ORDERS: DemoOrder[] = [
    // Ada's history (Orders: Delivered tab, Customer detail).
    {
      number: "SS-1007",
      customer: "ada",
      branch: "malali",
      placed: at("2026-09-02T09:20:00+01:00"),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "delivered",
      rider: "musa",
      deliveryFee: 1200,
      km: "4.2",
      lines: [
        ["ceramic-mug", 1, 3500],
        ["mixed-vegetables", 1, 2500],
        ["trail-mix", 1, 4800],
        ["dining-chair", 1, 24000],
        ["household-bleach", 1, 4200],
        ["baby-bath-cup", 1, 2500],
        ["usb-card-reader", 1, 3200],
        ["green-apples", 1, 3600],
        ["fresh-orange-juice", 1, 3200],
        ["ground-spice-mix", 1, 2200],
        ["vegetable-tray", 1, 2000],
      ],
      times: { picking: 5, packed: 35, dispatched: 50, delivered: 92 },
    },
    {
      number: "SS-1019",
      customer: "ada",
      branch: "malali",
      placed: at("2026-09-14T15:02:00+01:00"),
      fulfillment: "pickup",
      method: "card",
      card: true,
      stage: "collected",
      lines: [
        ["badminton-racket", 1, 5000],
        ["household-bleach", 1, 3510],
        ["green-apples", 1, 3240],
      ],
      times: { picking: 4, packed: 28, ready: 29, delivered: 163 },
    },
    {
      number: "SS-1031",
      customer: "ada",
      branch: "malali",
      placed: at("2026-09-28T11:40:00+01:00"),
      fulfillment: "delivery",
      method: "bank_transfer",
      stage: "delivered",
      rider: "chinedu",
      deliveryFee: 0,
      km: "4.2",
      lines: [
        ["fresh-orange-juice", 2, 3200],
        ["fresh-beef-cuts", 2, 9500],
        ["led-floodlight-50w", 1, 11500],
        ["vitamin-d3-supplement", 3, 1800],
      ],
      times: { picking: 6, packed: 40, dispatched: 55, delivered: 95 },
    },
    // Last week's order: Home's "Buy again" row.
    {
      number: "SS-1033",
      customer: "ada",
      branch: "malali",
      placed: T(7 * 24 * 60),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "delivered",
      rider: "musa",
      deliveryFee: 1200,
      km: "4.2",
      lines: [
        ["green-apples", 2, 3240],
        ["vitamin-d3-supplement", 1, 7800],
        ["ground-spice-mix", 1, 4800],
        ["household-bleach", 1, 3570],
        ["mixed-vegetables", 1, 2500],
      ],
      times: { picking: 3, packed: 35, dispatched: 50, delivered: 95 },
    },
    // Today, oldest first.
    {
      number: "SS-1034",
      customer: "emeka",
      branch: "ungwan-rimi",
      placed: T(200),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "delivered",
      rider: "musa",
      deliveryFee: 900,
      km: "2.8",
      lines: [
        ["fresh-orange-juice", 2],
        ["fruit-selection", 1],
      ],
      times: { picking: 6, packed: 24, dispatched: 30, delivered: 52 },
    },
    {
      number: "SS-1038",
      customer: "emeka",
      branch: "ungwan-rimi",
      placed: T(155),
      fulfillment: "delivery",
      method: "bank_transfer",
      stage: "cancelled",
      deliveryFee: 0,
      km: "2.8",
      lines: [["usb-card-reader", 1, 3200]],
      cancelled: { reason: "items_not_available", after: 12 },
    },
    {
      number: "SS-1039",
      customer: "halima",
      branch: "malali",
      placed: T(140),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "delivered",
      rider: "musa",
      deliveryFee: 700,
      km: "1.6",
      lines: [
        ["green-apples", 2],
        ["household-bleach", 1],
        ["leafy-greens-bundle", 1],
      ],
      times: { picking: 5, packed: 20, dispatched: 27, delivered: 41 },
    },
    {
      number: "SS-1040",
      customer: "tunde",
      branch: "barnawa",
      placed: T(125),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "packed",
      deliveryFee: 900,
      km: "2.6",
      lines: [
        ["trail-mix", 3],
        ["fresh-orange-juice", 2],
        ["ceramic-mug", 2],
        ["baby-bath-cup", 2],
      ],
      times: { picking: 8, packed: 38 },
      pickedBy: "yakubu@sidiandsons.ng",
    },
    {
      number: "SS-1041",
      customer: "fatima",
      branch: "ungwan-rimi",
      placed: T(110),
      fulfillment: "pickup",
      method: "mobile_money",
      stage: "ready",
      lines: [
        ["fresh-orange-juice", 1],
        ["leafy-greens-bundle", 1],
      ],
      times: { picking: 6, packed: 22, ready: 23 },
      pickedBy: "ngozi@sidiandsons.ng",
    },
    // "Order SS-1042 is on the way" (Home banner, Order tracking): Chinedu has it (Riders frame).
    {
      number: "SS-1042",
      customer: "ada",
      branch: "malali",
      placed: T(70),
      fulfillment: "delivery",
      method: "bank_transfer",
      stage: "dispatched",
      rider: "chinedu",
      deliveryFee: 1500,
      km: "5.6",
      lines: [
        ["trail-mix", 2, 4320],
        ["household-bleach", 1, 4200],
        ["fresh-beef-cuts", 1, 9500],
        ["vegetable-tray", 2, 4050],
      ],
      times: { picking: 8, packed: 39, dispatched: 63 },
      pickedBy: "aisha@sidiandsons.ng",
    },
    {
      number: "SS-1036",
      customer: "tunde",
      branch: "barnawa",
      placed: T(55),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "dispatched",
      rider: "yusuf",
      deliveryFee: 1000,
      km: "3.1",
      lines: [
        ["household-bleach", 2],
        ["ceramic-mug", 1],
      ],
      times: { picking: 5, packed: 25, dispatched: 40 },
      pickedBy: "yakubu@sidiandsons.ng",
    },
    // Musa's pay-on-delivery drop at Kabala Costain: ₦12,300 by transfer to the rider.
    {
      number: "SS-1047",
      customer: "halima",
      branch: "barnawa",
      placed: T(70),
      fulfillment: "delivery",
      method: "pay_on_delivery",
      stage: "delivered",
      rider: "musa",
      deliveryFee: 1000,
      km: "3.3",
      address: "Other",
      collected: true,
      lines: [
        ["ceramic-mug", 2, 3500],
        ["household-bleach", 1, 4300],
      ],
      times: { picking: 6, packed: 20, dispatched: 30, delivered: 45 },
    },
    // "SS-1035 has waited 32 minutes · Barnawa · not picked yet"
    {
      number: "SS-1035",
      customer: "ibrahim",
      branch: "barnawa",
      placed: T(32),
      fulfillment: "delivery",
      method: "bank_transfer",
      stage: "new",
      deliveryFee: 900,
      km: "2.4",
      lines: [
        ["trail-mix", 1],
        ["fresh-orange-juice", 1],
      ],
    },
    // "Order SS-1043, being prepared": 4 of 5 picked, vegetables weighed at 0.92kg (refund ₦180).
    {
      number: "SS-1043",
      customer: "ada",
      branch: "malali",
      placed: T(28),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "picking",
      deliveryFee: 1200,
      km: "4.2",
      discount: 2028,
      lines: [
        ["green-apples", 2, 3240],
        ["ceramic-mug", 1, 3500],
        ["mixed-vegetables", 1, 2500],
        ["vitamin-d3-supplement", 1, 7800],
      ],
      times: { picking: 3 },
      pickedBy: "grace@sidiandsons.ng",
      picked: ["green-apples", "ceramic-mug", "mixed-vegetables"],
      weighed: { "mixed-vegetables": 0.92 },
      note: "Call me when you get to the gate",
    },
    {
      number: "SS-1044",
      customer: "ibrahim",
      branch: "barnawa",
      placed: T(16),
      fulfillment: "pickup",
      method: "bank_transfer",
      stage: "new",
      lines: [
        ["ceramic-mug", 1],
        ["fresh-orange-juice", 1],
        ["baby-bath-cup", 1],
      ],
    },
    {
      number: "SS-1045",
      customer: "chiamaka",
      branch: "malali",
      placed: T(7),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "new",
      deliveryFee: 900,
      km: "2.0",
      lines: [
        ["led-floodlight-50w", 2],
        ["green-apples", 3],
        ["trail-mix", 2],
        ["fresh-orange-juice", 3],
        ["ceramic-mug", 2],
      ],
    },
    // The "New order SS-1046" pop-up.
    {
      number: "SS-1046",
      customer: "halima",
      branch: "malali",
      placed: T(2),
      fulfillment: "delivery",
      method: "card",
      card: true,
      stage: "new",
      deliveryFee: 700,
      km: "1.6",
      lines: [
        ["fresh-orange-juice", 2],
        ["green-apples", 1],
        ["leafy-greens-bundle", 2],
        ["baby-bath-cup", 1],
      ],
    },
  ];

  // Replace the previous run's demo orders (and any order that took one of their numbers).
  const numbers = [...ORDERS.map((o) => o.number), "SS-1041", "SS-1042", "SS-1043"];
  const stale = await db.select({ id: orders.id }).from(orders).where(inArray(orders.orderNumber, numbers));
  if (stale.length) {
    const ids = stale.map((row) => row.id);
    await db.delete(notifications).where(inArray(notifications.orderId, ids));
    await db.delete(staffAlerts).where(inArray(staffAlerts.orderId, ids));
    await db.delete(auditLogs).where(and(eq(auditLogs.entityType, "order"), inArray(auditLogs.entityId, ids)));
    await db.delete(orders).where(inArray(orders.id, ids));
  }
  await db.delete(cashHandIns).where(inArray(cashHandIns.riderId, [...riderIds.values()]));

  const staffIds = new Map(
    (
      await db
        .select({ id: users.id, email: users.email })
        .from(users)
        .where(
          inArray(users.email, [
            "grace@sidiandsons.ng",
            "aisha@sidiandsons.ng",
            "yakubu@sidiandsons.ng",
            "ngozi@sidiandsons.ng",
          ]),
        )
    ).map((u) => [u.email!, u.id]),
  );
  const [sidi10] = await db.select().from(promotions).where(eq(promotions.code, "SIDI10"));

  for (const demo of ORDERS) {
    const variantOf = (slug: string, option?: string) => variantIds.get(option ? `${slug}:${option}` : slug)!;
    const lines = demo.lines.map(([slug, quantity, price, option], position) => {
      const variantId = variantOf(slug, option);
      const unit = price ?? prices.get(variantId)!;
      return {
        productVariantId: variantId,
        productNameSnapshot: names.get(slug)!,
        quantity,
        unitPrice: unit.toFixed(2),
        lineTotal: (unit * quantity).toFixed(2),
        position,
        slug,
      };
    });
    const subtotal = lines.reduce((sum, line) => sum + Number(line.lineTotal), 0);
    const fee = demo.fulfillment === "delivery" ? (demo.deliveryFee ?? 0) : 0;
    const total = subtotal - (demo.discount ?? 0) + fee;
    const t = (key: keyof NonNullable<DemoOrder["times"]>) =>
      demo.times?.[key] !== undefined ? new Date(demo.placed.getTime() + demo.times[key]! * 60_000) : null;
    const accepted = demo.method === "pay_on_delivery" ? "confirmed" : "paid";
    const status =
      demo.stage === "new" || demo.stage === "picking"
        ? accepted
        : demo.stage === "ready"
          ? "ready_for_pickup"
          : demo.stage === "collected"
            ? "delivered"
            : demo.stage;
    const pickedBy = demo.pickedBy
      ? (staffIds.get(demo.pickedBy) ?? null)
      : (staffIds.get("aisha@sidiandsons.ng") ?? null);
    const [order] = await db
      .insert(orders)
      .values({
        orderNumber: demo.number,
        userId: userIds.get(demo.customer)!,
        branchId: branchIds.get(demo.branch)!,
        addressId:
          demo.fulfillment === "delivery" ? addressIds.get(`${demo.customer}:${demo.address ?? "Home"}`)! : null,
        fulfillmentType: demo.fulfillment,
        deliveryDistanceKm: demo.km,
        paymentMethod: demo.method,
        status: status as typeof orders.$inferInsert.status,
        subtotal: subtotal.toFixed(2),
        discountAmount: (demo.discount ?? 0).toFixed(2),
        deliveryFee: fee.toFixed(2),
        totalAmount: total.toFixed(2),
        promotionId: demo.discount ? sidi10!.id : null,
        note: demo.note ?? null,
        pickingStartedAt: t("picking"),
        pickingStartedBy: t("picking") ? pickedBy : null,
        cancelReason: demo.cancelled?.reason ?? null,
        waitAlertedAt: demo.stage === "new" && demo.number === "SS-1035" ? T(5) : null,
        createdAt: demo.placed,
        updatedAt: t("delivered") ?? t("dispatched") ?? t("ready") ?? t("packed") ?? demo.placed,
      })
      .returning();
    const id = order!.id;
    const packedAt = t("packed");
    for (const line of lines) {
      const picked = packedAt !== null || demo.picked?.includes(line.slug);
      const kg = demo.weighed?.[line.slug];
      const final =
        kg !== undefined
          ? Math.min(Number(line.lineTotal), Math.round((Number(line.lineTotal) * kg) / line.quantity))
          : null;
      await db.insert(orderItems).values({
        orderId: id,
        position: line.position,
        productVariantId: line.productVariantId,
        productNameSnapshot: line.productNameSnapshot,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
        pickedAt: picked ? (packedAt ?? t("picking")) : null,
        actualWeightKg: kg !== undefined ? kg.toFixed(3) : null,
        finalLineTotal: final !== null ? final.toFixed(2) : null,
      });
    }
    if (demo.weighed) {
      // ₦200 lighter, less the 10% coupon on that amount = ₦180.
      const lighter = lines.reduce((sum, line) => {
        const kg = demo.weighed?.[line.slug];
        return kg === undefined
          ? sum
          : sum + (Number(line.lineTotal) - Math.min(Number(line.lineTotal), Math.round(Number(line.lineTotal) * kg)));
      }, 0);
      const refund = Math.round(lighter * (1 - (demo.discount ?? 0) / subtotal));
      await db
        .update(orders)
        .set({ refundDue: refund.toFixed(2) })
        .where(eq(orders.id, id));
    }

    // Tracker history.
    const events: {
      status: typeof orderStatusEvents.$inferInsert.status;
      createdAt: Date;
      actorUserId?: string | null;
      note?: string;
    }[] = [
      { status: "pending_payment", createdAt: demo.placed },
      { status: accepted, createdAt: new Date(demo.placed.getTime() + 60_000) },
    ];
    if (packedAt) events.push({ status: "packed", createdAt: packedAt, actorUserId: pickedBy });
    if (t("ready")) events.push({ status: "ready_for_pickup", createdAt: t("ready")!, actorUserId: pickedBy });
    if (t("dispatched")) events.push({ status: "dispatched", createdAt: t("dispatched")! });
    if (t("delivered")) events.push({ status: "delivered", createdAt: t("delivered")! });
    if (demo.cancelled)
      events.push({
        status: "cancelled",
        createdAt: new Date(demo.placed.getTime() + demo.cancelled.after * 60_000),
        actorUserId: staffIds.get("ngozi@sidiandsons.ng"),
        note: "Items not available",
      });
    await db.insert(orderStatusEvents).values(events.map((event) => ({ orderId: id, ...event })));
    if (t("picking") && pickedBy) {
      const name =
        demo.pickedBy === "grace@sidiandsons.ng"
          ? "Grace Adamu"
          : demo.pickedBy === "yakubu@sidiandsons.ng"
            ? "Yakubu Garba"
            : demo.pickedBy === "ngozi@sidiandsons.ng"
              ? "Ngozi Eze"
              : "Aisha Bello";
      await db.insert(auditLogs).values({
        actorUserId: pickedBy,
        action: "order_activity",
        entityType: "order",
        entityId: id,
        details: { text: `${name} started picking` },
        createdAt: t("picking")!,
      });
    }

    // Payment.
    if (demo.method !== "pay_on_delivery") {
      await db.insert(payments).values({
        orderId: id,
        gateway: "paystack",
        gatewayReference: `${demo.number}-demo`,
        amount: total.toFixed(2),
        status: demo.stage === "cancelled" ? "refunded" : "successful",
        paidAt: new Date(demo.placed.getTime() + 60_000),
        refundedAt: demo.stage === "cancelled" ? new Date(demo.placed.getTime() + 13 * 60_000) : null,
        channel: demo.card ? "card" : demo.method === "mobile_money" ? "mobile_money" : "bank_transfer",
        cardBrand: demo.card ? "visa" : null,
        cardLast4: demo.card ? "4417" : null,
      });
    } else if (demo.collected && t("delivered")) {
      await db.insert(payments).values({
        orderId: id,
        gateway: "rider",
        gatewayReference: `${demo.number}-cod-demo`,
        amount: total.toFixed(2),
        status: "successful",
        paidAt: t("delivered"),
        channel: "bank_transfer",
      });
    }

    // Delivery.
    if (demo.fulfillment === "delivery") {
      const riderId = demo.rider ? (riderIds.get(demo.rider) ?? null) : null;
      await db.insert(deliveries).values({
        orderId: id,
        riderId,
        status:
          demo.stage === "delivered"
            ? "delivered"
            : demo.stage === "dispatched"
              ? "en_route"
              : demo.stage === "cancelled"
                ? "failed"
                : riderId
                  ? "accepted"
                  : "unassigned",
        assignedAt: riderId ? (packedAt ?? demo.placed) : null,
        acceptedAt: riderId ? (packedAt ?? demo.placed) : null,
        pickedUpAt: t("dispatched"),
        deliveredAt: t("delivered"),
        bags: Math.max(1, Math.ceil(lines.reduce((n, l) => n + l.quantity, 0) / 8)),
        collectedMethod: demo.collected ? "transfer" : null,
        collectedAmount: demo.collected ? total.toFixed(2) : null,
        thirdPartyFee: riderId ? (RIDERS.find((r) => r.key === demo.rider)?.fee.toFixed(2) ?? null) : null,
        handedTo: t("delivered") ? "customer" : null,
      });
    }
  }

  // ----- Bell (Notifications panel) -----
  const orderId = async (number: string) =>
    (await db.select({ id: orders.id }).from(orders).where(eq(orders.orderNumber, number)))[0]!.id;
  await db.delete(staffAlerts).where(sql`${staffAlerts.orderId} is null`);
  const spice = variantIds.get("ground-spice-mix")!;
  const apples = variantIds.get("green-apples")!;
  await db.insert(staffAlerts).values([
    {
      kind: "order",
      type: "new_order",
      branchId: branchIds.get("malali")!,
      orderId: await orderId("SS-1046"),
      title: "New order SS-1046",
      detail: "Malali branch · 6 items · ₦12,300 · Paid",
      createdAt: T(2),
    },
    {
      kind: "order",
      type: "order_waiting",
      branchId: branchIds.get("barnawa")!,
      orderId: await orderId("SS-1035"),
      title: "SS-1035 has waited 32 minutes",
      detail: "Barnawa · not picked yet",
      createdAt: T(5),
    },
    {
      kind: "stock",
      type: "out_of_stock",
      branchId: null,
      productVariantId: spice,
      title: "Ground spice mix is out of stock",
      detail: "All branches · hidden from shoppers",
      createdAt: T(60),
      openedAt: T(50),
    },
    {
      kind: "stock",
      type: "low_stock",
      branchId: branchIds.get("barnawa")!,
      productVariantId: apples,
      title: "Green apples are running low",
      detail: "Barnawa · 3 left",
      createdAt: T(120),
      openedAt: T(110),
    },
    {
      kind: "rider",
      type: "delivered",
      branchId: branchIds.get("malali")!,
      orderId: await orderId("SS-1039"),
      title: "SS-1039 delivered",
      detail: "Malali · by Musa Ibrahim",
      createdAt: T(99),
      openedAt: T(99),
    },
  ]);
  // The rest of the panel reads as already seen.
  await db
    .update(users)
    .set({ notificationsReadAt: T(9) })
    .where(inArray(users.email, ["grace@sidiandsons.ng"]));

  // ----- Stock sync history (Inventory > Sync activity) -----
  await db.delete(stockSyncRuns);
  const [{ count } = { count: 0 }] = await db.select({ count: sql<number>`count(*)::int` }).from(productVariants);
  const unmatched = [
    { sku: "20877", name: "PALM OIL 5L" },
    { sku: "61540", name: "DISH SPONGE 3PK" },
  ];
  await db.insert(stockSyncRuns).values([
    { source: "feed", productsSynced: count - 2, newProducts: 2, unmatched, createdAt: T(42) },
    { source: "feed", productsSynced: count, newProducts: 0, unmatched, createdAt: T(22) },
    { source: "feed", productsSynced: count, newProducts: 0, unmatched, createdAt: T(2) },
  ]);

  // Order numbers carry on after the demo orders.
  await db.execute(sql`SELECT setval('order_number_seq', GREATEST(1047, (SELECT last_value FROM order_number_seq)))`);
  // Demo staff sign in fresh.
  await db.delete(sessions).where(and(eq(sessions.kind, "staff"), inArray(sessions.userId, [...staffIds.values()])));
}
