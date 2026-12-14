import type { Kobo } from "./money";
import type { FulfillmentType, OrderStatus, PaymentMethod, StatusTone } from "./types";
import type { StoreSettings } from "./settings";

/** Shapes for the admin app (apps/admin) at /api/v1/admin. Money is kobo. */

export type StaffRole = "super_admin" | "store_admin";

export interface StaffDto {
  id: string;
  fullName: string;
  firstName: string;
  initials: string;
  email: string;
  role: StaffRole;
  /** "Main admin" / "Branch manager" */
  roleLabel: string;
  /** "Head office" or the branch name */
  placeLabel: string;
  /** Branches they manage; empty for the main admin (all branches). */
  branchIds: string[];
  isMainAdmin: boolean;
}

export interface AdminBranchOption {
  id: string;
  name: string;
  city: string;
}

/** Sidebar, top bar and branch switcher. */
export interface AdminSessionDto {
  staff: StaffDto;
  branches: AdminBranchOption[];
  /** Orders badge: new orders not yet picked. */
  newOrders: number;
  unreadAlerts: number;
}

// ---------- Dashboard ----------

export type DashboardRange = "today" | "7d" | "30d";

export interface KpiDto {
  label: string;
  value: string;
  note: string | null;
  noteTone: "success" | "brand" | "secondary" | "warning" | "error";
}

export interface DashboardDto {
  greeting: string;
  subtitle: string;
  kpis: KpiDto[];
  sales: { label: string; value: Kobo; valueLabel: string; current: boolean }[];
  salesTotalLabel: string;
  salesTitle: string;
  ordersNow: { label: string; count: number; tone: "neutral" | "action" | "brand" | "warning" | "success" }[];
  branches: { name: string; orders: number; sales: Kobo; avgFulfilmentMinutes: number | null; slow: boolean }[];
  topSellers: { name: string; soldLabel: string }[];
  attention: { kind: "stock" | "waiting" | "rider"; title: string; detail: string; href: string | null }[];
}

// ---------- Orders ----------

export type AdminOrderTab = "all" | "new" | "preparing" | "ready" | "out" | "completed" | "cancelled";

export interface AdminOrderRow {
  id: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  branchName: string;
  itemCount: number;
  total: Kobo;
  paymentLabel: string;
  /** "Paid", "Refunded", "Due on delivery" */
  paymentState: string;
  fulfillmentType: FulfillmentType;
  status: OrderStatus;
  statusLabel: string;
  statusTone: StatusTone | "neutral";
  placedAt: string;
}

export interface AdminOrderListDto {
  dateLabel: string;
  scopeLabel: string;
  counts: Record<AdminOrderTab, number>;
  stats: { newOrders: number; preparing: number; ready: number; out: number; completedToday: number };
  rows: AdminOrderRow[];
  page: number;
  pageCount: number;
  total: number;
}

export interface AdminOrderItemDto {
  id: string;
  name: string;
  imageUrl: string | null;
  /** "Pack of 4 · Aisle 2" */
  detail: string;
  quantity: number;
  lineTotal: Kobo;
  finalLineTotal: Kobo | null;
  picked: boolean;
  unavailable: boolean;
  soldByWeight: boolean;
  /** Weighed items: pack weight ordered (kg) and price per kg. */
  orderedKg: number | null;
  pricePerKg: Kobo | null;
  actualKg: number | null;
  refund: Kobo;
}

export interface AdminRiderOption {
  id: string;
  name: string;
  phone: string;
  /** The dispatch company the rider comes from. */
  provider: string | null;
  /** "Available · 3 today", "On a delivery, back in about 20 min", "Not taking orders" */
  statusLabel: string;
  selectable: boolean;
  feePerDelivery: Kobo | null;
}

export interface AdminOrderStep {
  label: string;
  state: "done" | "current" | "upcoming";
  /** "12:15pm" or "Grace, 12:18pm" */
  detail: string | null;
}

export interface AdminOrderDetailDto {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  statusTone: StatusTone | "neutral";
  /** "Placed today at 12:15pm · Delivery · Malali branch" */
  subtitle: string;
  fulfillmentType: FulfillmentType;
  branchName: string;
  steps: AdminOrderStep[];
  next: {
    title: string;
    detail: string;
    action:
      | "start_picking"
      | "mark_packed"
      | "ready_for_pickup"
      | "collected"
      | "handed_to_rider"
      | "on_the_way"
      | "delivered"
      | null;
    actionLabel: string | null;
    disabled: boolean;
  } | null;
  items: AdminOrderItemDto[];
  pickedCount: number;
  itemTotal: number;
  activity: { time: string; text: string }[];
  customer: { id: string; name: string; phone: string | null; email: string | null; ordersLabel: string };
  delivery: { address: string; distance: string | null; note: string | null } | null;
  pickup: { branch: string } | null;
  rider: {
    assigned: {
      name: string;
      phone: string;
      provider: string | null;
      fee: Kobo | null;
      statusLabel: string;
      /** On duty in the rider app: the rider updates the delivery there. */
      inApp: boolean;
    } | null;
    options: AdminRiderOption[];
    canAssign: boolean;
    noFreeRiderNote: string | null;
  } | null;
  payment: {
    stateLabel: string;
    stateTone: "success" | "warning" | "neutral" | "error";
    rows: { label: string; value: Kobo; tone: "default" | "success" }[];
    refundDue: Kobo;
    refundNote: string | null;
    refundStatus: string | null;
    canApproveRefund: boolean;
  };
  canCancel: boolean;
  cancel: { refundTo: string | null; refundAmount: Kobo; totalPaid: Kobo; note: string } | null;
}

// ---------- Alerts ----------

export interface StaffAlertDto {
  id: string;
  kind: "order" | "stock" | "rider";
  type: string;
  title: string;
  detail: string | null;
  createdAt: string;
  unread: boolean;
  href: string | null;
}

export interface StaffAlertListDto {
  counts: { all: number; orders: number; stock: number; riders: number };
  alerts: StaffAlertDto[];
  /** The newest unopened "New order" pop-up for this staff member's branches. */
  popup: StaffAlertDto | null;
}

// ---------- Riders ----------

export interface AdminRiderRow {
  id: string;
  name: string;
  initials: string;
  phone: string;
  provider: string | null;
  /** paused: "Can be offered orders now" is off. */
  status: "available" | "on_delivery" | "paused";
  statusLabel: string;
  currentOrder: { title: string; detail: string } | null;
  today: number;
  avgMinutes: number | null;
  /** On duty in the rider app right now. */
  inApp: boolean;
  feePerDelivery: Kobo | null;
  vehicle: string;
  branchId: string | null;
  idNumber: string | null;
  canBeOffered: boolean;
}

/** Riders all come from dispatch companies (there are no in-house riders). */
export interface AdminRidersDto {
  stats: { available: number; onDelivery: number; deliveriesToday: number; feesToday: Kobo };
  riders: AdminRiderRow[];
  /** Dispatch companies already used, for the "Dispatch company" suggestions. */
  providers: string[];
}

export interface RiderInput {
  fullName: string;
  phone: string;
  provider: string;
  feePerDelivery?: Kobo | null;
  vehicle: string;
  branchId: string | null;
  idNumber?: string | null;
  canBeOffered: boolean;
}

// ---------- Products and categories ----------

export type ProductTab = "all" | "on_website" | "hidden" | "low_stock" | "out_of_stock";

export interface AdminProductRow {
  id: string;
  name: string;
  sku: string;
  imageUrl: string | null;
  tags: string[];
  category: string;
  price: Kobo;
  compareAtPrice: Kobo | null;
  stockLabel: string;
  stockDetail: string;
  stockTone: "default" | "warning" | "error";
  onWebsite: boolean;
}

export interface AdminProductListDto {
  total: number;
  categoryCount: number;
  counts: Record<ProductTab, number>;
  lastSync: string | null;
  rows: AdminProductRow[];
  page: number;
  pageCount: number;
}

export interface AdminProductDetailDto {
  id: string;
  name: string;
  syncedName: string | null;
  sku: string;
  lastEdited: string | null;
  categoryId: string;
  topCategoryId: string;
  description: string | null;
  photos: { id: string; url: string }[];
  options: { label: string; values: string[] } | null;
  specs: { name: string; value: string }[];
  boxContents: string[];
  price: Kobo;
  salePrice: Kobo | null;
  stock: { branch: string; quantity: number }[];
  synced: boolean;
  onWebsite: boolean;
  allowPayOnDelivery: boolean;
  soldByWeight: boolean;
  returnWindowHours: number | null;
  featureDeals: boolean;
  featurePopular: boolean;
  slug: string;
}

export interface ProductUpdateInput {
  name?: string;
  categoryId?: string;
  description?: string | null;
  specs?: { name: string; value: string }[];
  options?: { label: string; values: string[] } | null;
  onWebsite?: boolean;
  allowPayOnDelivery?: boolean;
  soldByWeight?: boolean;
  returnWindowHours?: number | null;
  featureDeals?: boolean;
  featurePopular?: boolean;
  photoOrder?: string[];
}

export interface AdminCategoryRow {
  id: string;
  name: string;
  imageUrl: string | null;
  subCount: number;
  productCount: number;
  shown: boolean;
  groups: { id: string; name: string; subs: { id: string; name: string }[] }[];
}

// ---------- Inventory ----------

export type InventoryTab = "attention" | "all" | "low" | "out";

export interface InventoryRow {
  variantId: string;
  name: string;
  sku: string;
  imageUrl: string | null;
  branches: { branchId: string; quantity: number; tone: "default" | "warning" | "error" }[];
  alertAt: number;
  statusLabel: string | null;
  statusTone: "warning" | "error" | null;
}

export interface InventoryDto {
  branches: { id: string; name: string; short: string }[];
  stats: { low: number; out: number; lastSync: string | null; unmatched: number };
  counts: Record<InventoryTab, number>;
  rows: InventoryRow[];
  alerts: { email: boolean; sms: boolean; dailySummary: boolean; defaultLevel: number };
  sync: { unmatched: { sku: string; name: string }[]; runs: { time: string; text: string }[] };
}

// ---------- Promotions ----------

export interface PromotionRow {
  id: string;
  code: string;
  discountLabel: string;
  discountDetail: string;
  conditions: string;
  conditionsDetail: string;
  branchesLabel: string;
  usedLabel: string;
  usedDetail: string;
  datesLabel: string;
  datesYear: string;
  status: "active" | "scheduled" | "expired" | "paused";
  statusLabel: string;
}

export interface PromotionsDto {
  stats: { active: number; scheduled: number; usedThisMonth: number; discountThisMonth: Kobo };
  counts: { all: number; active: number; scheduled: number; expired: number };
  rows: PromotionRow[];
}

export interface PromotionInput {
  code: string;
  discountType: "percentage" | "fixed_amount" | "free_delivery";
  /** Percent for percentage, kobo for fixed amount, ignored for free delivery. */
  discountValue: number;
  minOrderValue: Kobo;
  appliesTo: "subtotal" | "delivery_fee" | "categories";
  categoryIds: string[] | null;
  firstOrderOnly: boolean;
  maxUses: number | null;
  usesPerCustomer: number | null;
  startsAt: string | null;
  expiresAt: string | null;
  branchIds: string[] | null;
  showOnHome: boolean;
}

// ---------- Customers ----------

export type CustomerTab = "all" | "new" | "repeat" | "lapsed";

export interface CustomerRow {
  id: string;
  name: string;
  initials: string;
  since: string;
  phone: string | null;
  email: string | null;
  orders: number;
  totalSpent: Kobo;
  lastOrder: { label: string; orderNumber: string } | null;
  nearestBranch: string | null;
}

export interface CustomersDto {
  stats: { customers: number; newThisMonth: number; repeatRate: string; averageOrder: Kobo };
  rows: CustomerRow[];
  page: number;
  pageCount: number;
}

export interface CustomerDetailDto {
  id: string;
  name: string;
  initials: string;
  phone: string | null;
  email: string | null;
  since: string;
  stats: { orders: number; totalSpent: Kobo; averageOrder: Kobo; nearestBranch: string | null };
  orders: {
    orderNumber: string;
    id: string;
    when: string;
    items: number;
    statusLabel: string;
    statusTone: StatusTone | "neutral";
    total: Kobo;
  }[];
  addresses: { label: string; line: string }[];
  buysMostOften: { name: string; times: number }[];
  contact: { orderUpdates: string; receipts: string; deals: string };
}

// ---------- Reports ----------

export interface ReportsDto {
  rangeLabel: string;
  kpis: KpiDto[];
  byCategory: { name: string; sales: Kobo }[];
}

// ---------- Settings ----------

export interface SettingsDto {
  settings: StoreSettings;
  branches: {
    id: string;
    name: string;
    city: string;
    servicesLabel: string;
    delivers: boolean;
    hoursLabel: string;
    manager: string | null;
    managerId: string | null;
    online: boolean;
    /** Current values for "Edit branch". */
    edit: BranchInput & { opensAt: string; closesAt: string };
  }[];
  staff: {
    id: string;
    name: string;
    initials: string;
    email: string;
    role: StaffRole;
    roleLabel: string;
    access: string;
    lastActive: string;
    pending: boolean;
  }[];
  paymentProvider: { name: string; connected: boolean; detail: string };
}

export interface InviteInput {
  fullName: string;
  email: string;
  role: StaffRole;
  branchId: string | null;
}

export interface BranchInput {
  name: string;
  address: string;
  area: string | null;
  city: string;
  phone: string | null;
  offersDelivery: boolean;
  offersPickup: boolean;
  latitude: number | null;
  longitude: number | null;
  /** Own hours, used when "Same hours for every branch" is off. "08:00" */
  opensAt?: string;
  closesAt?: string;
}

// ---------- Search ----------

export interface AdminSearchDto {
  orders: { id: string; orderNumber: string; detail: string }[];
  products: { id: string; name: string; detail: string }[];
  customers: { id: string; name: string; detail: string }[];
}

export type { PaymentMethod };

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function lagosDate(iso: string): { day: number; month: number } {
  const shifted = new Date(new Date(iso).getTime() + 60 * 60_000);
  return { day: shifted.getUTCDate(), month: shifted.getUTCMonth() };
}

/**
 * "SHOPPERS WILL SEE": "10% off orders above ₦20,000 with WEEKEND10. Valid 10 to 12 Oct, once per customer."
 * Used by the API (saved description) and the admin form (live preview).
 */
export function describePromotion(p: {
  code: string;
  discountType: "percentage" | "fixed_amount" | "free_delivery";
  discountValue: number;
  minOrderValue: Kobo;
  appliesTo: "subtotal" | "delivery_fee" | "categories";
  firstOrderOnly: boolean;
  usesPerCustomer: number | null;
  startsAt: string | null;
  expiresAt: string | null;
}): string {
  const naira = (kobo: Kobo) => `₦${(kobo / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
  const what =
    p.discountType === "free_delivery"
      ? "Free delivery"
      : p.discountType === "percentage"
        ? `${p.discountValue}% off`
        : `${naira(p.discountValue)} off`;
  const on =
    p.discountType === "free_delivery"
      ? " on orders"
      : p.appliesTo === "delivery_fee"
        ? " delivery on orders"
        : p.appliesTo === "categories"
          ? " selected categories on orders"
          : " orders";
  const target = p.firstOrderOnly ? on.replace(/orders$/, "your first order") : on;
  const min = p.minOrderValue ? ` above ${naira(p.minOrderValue)}` : "";
  let valid = "";
  if (p.startsAt && p.expiresAt) {
    const a = lagosDate(p.startsAt);
    const b = lagosDate(new Date(new Date(p.expiresAt).getTime() - 1).toISOString());
    valid =
      a.month === b.month
        ? `Valid ${a.day} to ${b.day} ${MONTHS_SHORT[b.month]}`
        : `Valid ${a.day} ${MONTHS_SHORT[a.month]} to ${b.day} ${MONTHS_SHORT[b.month]}`;
  } else if (p.expiresAt) {
    const b = lagosDate(new Date(new Date(p.expiresAt).getTime() - 1).toISOString());
    valid = `Valid until ${b.day} ${MONTHS_SHORT[b.month]}`;
  }
  const once =
    p.usesPerCustomer === 1 ? "once per customer" : p.usesPerCustomer ? `${p.usesPerCustomer} times per customer` : "";
  const tail = valid
    ? ` ${valid}${once ? `, ${once}` : ""}.`
    : once
      ? ` ${once.charAt(0).toUpperCase()}${once.slice(1)}.`
      : "";
  return `${what}${target}${min} with ${p.code}.${tail}`;
}
