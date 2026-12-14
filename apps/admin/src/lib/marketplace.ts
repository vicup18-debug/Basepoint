// What the marketplace endpoints (/admin/vendors, /admin/vendor-products, /admin/marketplace) send.

export type VendorStatus = "applied" | "under_review" | "approved" | "suspended" | "rejected";
export type Moderation = "draft" | "pending_review" | "approved" | "rejected";

export interface VendorOwner {
  id: string;
  fullName: string;
  email: string | null;
}
export interface VendorCore {
  id: string;
  name: string;
  slug: string;
  status: VendorStatus;
  statusReason: string | null;
  legalName: string | null;
  cacNumber: string | null;
  phone: string;
  email: string | null;
  state: string | null;
  city: string | null;
  addressLine: string | null;
  description: string | null;
  logoUrl: string | null;
  approvedAt: string | null;
  createdAt: string;
}
export interface VendorRow extends VendorCore {
  owner: VendorOwner | null;
  documents: { accepted: number; pending: number; rejected: number };
}
export interface VendorListDto {
  items: VendorRow[];
}
export interface VendorDocument {
  id: string;
  kind: string;
  label: string;
  status: "pending" | "accepted" | "rejected";
  note: string | null;
  createdAt: string;
}
export interface VendorBank {
  id: string;
  bankName: string;
  accountName: string;
  accountLast4: string;
  verifiedAt: string | null;
  isDefault: boolean;
  /** A hint only: the bank's name shares a word with the business or its owner. */
  nameLooksRelated: boolean;
}
export interface VendorDetailDto {
  vendor: VendorCore;
  owner: VendorOwner | null;
  documents: VendorDocument[];
  bankAccount: VendorBank | null;
  pendingBankAccount: VendorBank | null;
  missing: string[];
  approvalBlockers: string[];
}

export interface ReviewItem {
  id: string;
  name: string;
  status: Moderation;
  rejectionReason: string | null;
  isVisible: boolean;
  isLive: boolean;
  fromPrice: number | null;
  stock: number;
  variantCount: number;
  photoUrl: string | null;
  vendor: { id: string; name: string } | null;
  updatedAt: string;
}
export interface ReviewListDto {
  items: ReviewItem[];
  page: number;
  pageSize: number;
  counts: Record<Moderation, number>;
}
export interface ReviewVariant {
  id: string;
  variantName: string;
  optionValue: string | null;
  sku: string;
  price: number;
  compareAtPrice: number | null;
  isActive: boolean;
  isDefault: boolean;
  stock: number;
}
export interface ReviewDetailDto {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  categoryName: string | null;
  keyFeatures: string[];
  returnWindowHours: number | null;
  status: Moderation;
  rejectionReason: string | null;
  isVisible: boolean;
  isLive: boolean;
  photos: { id: string; url: string | null }[];
  variants: ReviewVariant[];
  vendor: { id: string; name: string } | null;
  updatedAt: string;
}

type Tone = "success" | "warning" | "error" | "neutral";
export const SHOP_STATUS: Record<VendorStatus, { label: string; tone: Tone }> = {
  applied: { label: "Setting up", tone: "neutral" },
  under_review: { label: "In review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  suspended: { label: "Suspended", tone: "error" },
  rejected: { label: "Needs changes", tone: "error" },
};
export const PRODUCT_STATUS: Record<Moderation, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  pending_review: { label: "Waiting for review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Rejected", tone: "error" },
};

export type SubOrderStatus =
  | "awaiting_vendor"
  | "accepted"
  | "packed"
  | "with_courier"
  | "delivered"
  | "completed"
  | "cancelled"
  | "disputed";
export const SUB_ORDER_STATUS: Record<SubOrderStatus, { label: string; tone: Tone }> = {
  awaiting_vendor: { label: "Waiting for the shop", tone: "warning" },
  accepted: { label: "Shop is packing", tone: "neutral" },
  packed: { label: "Ready for pickup", tone: "warning" },
  with_courier: { label: "On the way", tone: "neutral" },
  delivered: { label: "Delivered", tone: "success" },
  completed: { label: "Paid out", tone: "success" },
  cancelled: { label: "Cancelled", tone: "error" },
  disputed: { label: "In dispute", tone: "error" },
};

export interface ParcelRow {
  id: string;
  number: string;
  orderNumber: string;
  status: SubOrderStatus;
  placedAt: string;
  buyerFirstName: string;
  shop: string;
  itemCount: number;
  firstItem: string | null;
  subtotal: number;
  acceptBy: string | null;
}
export interface ParcelListDto {
  items: ParcelRow[];
  counts: Record<"awaiting_vendor" | "accepted" | "packed" | "with_courier" | "delivered" | "cancelled", number>;
}
export interface ParcelDetailDto {
  id: string;
  number: string;
  orderNumber: string;
  status: SubOrderStatus;
  placedAt: string;
  items: { id: string; name: string; option: string; quantity: number; unitPrice: number; lineTotal: number }[];
  money: { subtotal: number; commission: number; net: number; deliveryFee: number };
  acceptBy: string | null;
  acceptedAt: string | null;
  packedAt: string | null;
  handedOverAt: string | null;
  deliveredAt: string | null;
  releaseAt: string | null;
  cancelReason: string | null;
  shop: { id: string; name: string; phone: string; city: string | null; addressLine: string | null };
  delivery: {
    name: string;
    phone: string;
    line1: string;
    line2: string | null;
    area: string | null;
    city: string;
    state: string;
    landmark: string | null;
  } | null;
}

export type PayoutStatus = "processing" | "paid" | "failed" | "reversed";
export const PAYOUT_STATUS: Record<PayoutStatus, { label: string; tone: Tone }> = {
  processing: { label: "On its way", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  failed: { label: "Failed", tone: "error" },
  reversed: { label: "Returned by the bank", tone: "error" },
};
export interface PayoutRow {
  id: string;
  shop: string;
  vendorId: string;
  amount: number;
  status: PayoutStatus;
  bank: string;
  requestedAt: string;
  paidAt: string | null;
  /** Paystack's own words: staff only. */
  failureReason: string | null;
}
export interface PayoutListDto {
  total: number;
  items: PayoutRow[];
  page: number;
  pageSize: number;
  liabilities: { owedPending: number; owedAvailable: number; onItsWay: number; onItsWayCount: number };
}
export interface VendorMoneyDto {
  overview: {
    balances: { pending: number; available: number; paidOut: number };
    minPayout: number;
    returnWindowDays: number;
    canWithdraw: boolean;
    blockedReason: string | null;
    bankAccount: { bankName: string; accountName: string; accountLast4: string } | null;
  };
  entries: { items: { id: string; label: string; amount: number; bucket: string; order: string | null; at: string }[] };
  payouts: PayoutRow[];
}

/** The marketplace's switch and rules (kobo for money, basis points for commission: 1000 = 10%). */
export interface MarketplaceConfig {
  live: boolean;
  defaultCommissionBps: number;
  deliveryFeeKobo: number;
  unpaidExpiryMinutes: number;
  vendorAcceptHours: number;
  returnWindowDays: number;
  minPayoutKobo: number;
}
