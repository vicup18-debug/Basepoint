export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}

// ---------- what the API sends ----------

export type VendorStatus = "applied" | "under_review" | "approved" | "suspended" | "rejected";
export type Moderation = "draft" | "pending_review" | "approved" | "rejected";
export type DocumentKind = "cac_certificate" | "director_id" | "proof_of_address" | "other";

export interface VendorDto {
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
}
export interface DocumentDto {
  id: string;
  kind: DocumentKind;
  label: string;
  status: "pending" | "accepted" | "rejected";
  note: string | null;
}
export interface BankDto {
  id: string;
  bankName: string;
  accountName: string;
  accountLast4: string;
  isDefault: boolean;
}
export interface SessionDto {
  user: { id: string; fullName: string; email: string; role: "owner" | "manager" | "staff" };
  vendor: VendorDto;
  onboarding: {
    missing: string[];
    canSubmit: boolean;
    documents: DocumentDto[];
    bankAccount: BankDto | null;
    pendingBankAccount: BankDto | null;
  };
}
export interface CategoryDto {
  id: string;
  name: string;
  parentId: string | null;
}
export interface ProductItem {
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
}
export interface ProductListDto {
  items: ProductItem[];
  page: number;
  pageSize: number;
  counts: Record<Moderation, number>;
}
export interface VariantDto {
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
export interface ProductDetailDto {
  id: string;
  name: string;
  description: string | null;
  brand: string | null;
  categoryId: string;
  categoryName: string | null;
  keyFeatures: string[];
  returnWindowHours: number | null;
  status: Moderation;
  rejectionReason: string | null;
  isVisible: boolean;
  isLive: boolean;
  photos: { id: string; url: string | null }[];
  variants: VariantDto[];
  missing: string[];
  canSubmit: boolean;
}
export type OrderStatus =
  | "awaiting_vendor"
  | "accepted"
  | "packed"
  | "with_courier"
  | "delivered"
  | "completed"
  | "cancelled"
  | "disputed";
export interface OrderItemRow {
  id: string;
  number: string;
  orderNumber: string;
  status: OrderStatus;
  placedAt: string;
  buyerFirstName: string;
  itemCount: number;
  firstItem: string | null;
  subtotal: number;
  commission: number;
  net: number;
  acceptBy: string | null;
}
export interface OrderListDto {
  items: OrderItemRow[];
  counts: Record<"awaiting_vendor" | "accepted" | "packed" | "with_courier" | "delivered" | "cancelled", number>;
}
export interface OrderDetailDto {
  id: string;
  number: string;
  orderNumber: string;
  status: OrderStatus;
  placedAt: string;
  buyerFirstName: string;
  items: {
    id: string;
    name: string;
    option: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    imageUrl: string | null;
  }[];
  money: { subtotal: number; commission: number; commissionRateBps: number; net: number; deliveryFee: number };
  acceptBy: string | null;
  acceptedAt: string | null;
  packedAt: string | null;
  handedOverAt: string | null;
  deliveredAt: string | null;
  releaseAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
}
export interface EarningsDto {
  balances: { pending: number; available: number; paidOut: number };
  minPayout: number;
  returnWindowDays: number;
  canWithdraw: boolean;
  blockedReason: string | null;
  bankAccount: { bankName: string; accountName: string; accountLast4: string } | null;
}
export interface LedgerEntryDto {
  id: string;
  label: string;
  type: string;
  bucket: "pending" | "available";
  amount: number;
  memo: string | null;
  order: string | null;
  at: string;
}
export interface EntriesDto {
  items: LedgerEntryDto[];
  page: number;
  pageSize: number;
  total: number;
}
export interface PayoutDto {
  id: string;
  amount: number;
  status: "processing" | "paid" | "failed" | "reversed";
  bank: string;
  requestedAt: string;
  paidAt: string | null;
}
export interface NewVariant {
  variantName: string;
  sku?: string;
  price: number;
  compareAtPrice?: number | null;
  stock: number;
}

// ---------- calls ----------

/** Calls the API with the vendor sign-in cookie (sidi_vendor), which the browser sends itself. */
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (typeof init.body === "string" && !headers.has("content-type")) headers.set("content-type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { cache: "no-store", credentials: "include", ...init, headers });
  } catch {
    throw new ApiError("We can't reach the server. Check your connection and try again.", 0, null);
  }
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!response.ok) {
    const raw = body && typeof body === "object" && "message" in body ? (body as { message: unknown }).message : null;
    const message = typeof raw === "string" && raw ? raw : "Something went wrong. Please try again.";
    if (response.status === 401 && typeof window !== "undefined" && !path.startsWith("/vendor/auth")) {
      window.dispatchEvent(new Event("sidi:signed-out"));
    }
    throw new ApiError(message, response.status, body);
  }
  return body as T;
}

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});
const file = (name: string, value: File, extra: Record<string, string> = {}): RequestInit => {
  const form = new FormData();
  for (const [key, text] of Object.entries(extra)) form.append(key, text);
  form.append(name, value);
  return { method: "POST", body: form };
};

export const api = {
  // sign in
  signIn: (email: string, password: string) =>
    request<SessionDto>("/vendor/auth/sign-in", send("POST", { email, password })),
  apply: (body: {
    ownerName: string;
    email: string;
    phone: string;
    password: string;
    businessName: string;
    state?: string;
    city?: string;
  }) => request<SessionDto>("/vendor/auth/apply", send("POST", body)),
  signOut: () => request<{ ok: true }>("/vendor/auth/sign-out", send("POST")),
  me: () => request<SessionDto>("/vendor/me"),

  // setting up the shop
  updateProfile: (patch: Partial<Omit<VendorDto, "id" | "slug" | "status" | "statusReason" | "logoUrl">>) =>
    request<{ vendor: VendorDto }>("/vendor/profile", send("PATCH", patch)),
  uploadLogo: (logo: File) => request<{ logoUrl: string }>("/vendor/logo", file("logo", logo)),
  uploadDocument: (kind: DocumentKind, document: File) =>
    request<{ documents: DocumentDto[] }>("/vendor/documents", file("file", document, { kind })),
  deleteDocument: (id: string) => request<{ ok: true }>(`/vendor/documents/${id}`, send("DELETE")),
  documentUrl: (id: string) => `${API_URL}/vendor/documents/${id}/file`,
  banks: () => request<{ banks: { name: string; code: string }[] }>("/vendor/banks"),
  setBank: (bankCode: string, accountNumber: string) =>
    request<{ bankAccount: BankDto; pendingReview: boolean }>(
      "/vendor/bank-account",
      send("PUT", { bankCode, accountNumber }),
    ),
  submit: () => request<{ status: VendorStatus }>("/vendor/submit", send("POST")),

  // money
  earnings: () => request<EarningsDto>("/vendor/earnings"),
  earningsEntries: (page: number) => request<EntriesDto>(`/vendor/earnings/entries?page=${page}`),
  payouts: () => request<{ items: PayoutDto[] }>("/vendor/payouts"),
  withdraw: () => request<{ status: PayoutDto["status"]; overview: EarningsDto }>("/vendor/payouts", send("POST")),

  // orders
  orders: (params: { status?: string; q?: string }) => {
    const search = new URLSearchParams();
    if (params.status) search.set("status", params.status);
    if (params.q) search.set("q", params.q);
    const query = search.toString();
    return request<OrderListDto>(`/vendor/orders${query ? `?${query}` : ""}`);
  },
  order: (id: string) => request<OrderDetailDto>(`/vendor/orders/${id}`),
  acceptOrder: (id: string) => request<OrderDetailDto>(`/vendor/orders/${id}/accept`, send("POST")),
  declineOrder: (id: string, reason: string) =>
    request<OrderDetailDto>(`/vendor/orders/${id}/decline`, send("POST", { reason })),
  packOrder: (id: string) => request<OrderDetailDto>(`/vendor/orders/${id}/packed`, send("POST")),

  // products
  categories: () => request<{ categories: CategoryDto[] }>("/vendor/categories"),
  products: (params: { status?: Moderation; q?: string }) => {
    const search = new URLSearchParams();
    if (params.status) search.set("status", params.status);
    if (params.q) search.set("q", params.q);
    const query = search.toString();
    return request<ProductListDto>(`/vendor/products${query ? `?${query}` : ""}`);
  },
  product: (id: string) => request<ProductDetailDto>(`/vendor/products/${id}`),
  createProduct: (body: {
    name: string;
    categoryId: string;
    description?: string;
    brand?: string;
    variants: NewVariant[];
  }) => request<ProductDetailDto>("/vendor/products", send("POST", body)),
  updateProduct: (
    id: string,
    patch: {
      name?: string;
      categoryId?: string;
      description?: string | null;
      brand?: string | null;
      keyFeatures?: string[];
      returnWindowHours?: number | null;
    },
  ) => request<ProductDetailDto>(`/vendor/products/${id}`, send("PATCH", patch)),
  deleteProduct: (id: string) => request<{ ok: true }>(`/vendor/products/${id}`, send("DELETE")),
  setVisible: (id: string, visible: boolean) =>
    request<ProductDetailDto>(`/vendor/products/${id}/visibility`, send("PATCH", { visible })),
  submitProduct: (id: string) => request<ProductDetailDto>(`/vendor/products/${id}/submit`, send("POST")),
  addVariant: (id: string, variant: NewVariant) =>
    request<ProductDetailDto>(`/vendor/products/${id}/variants`, send("POST", variant)),
  updateVariant: (
    id: string,
    variantId: string,
    patch: {
      variantName?: string;
      price?: number;
      compareAtPrice?: number | null;
      isActive?: boolean;
      isDefault?: boolean;
    },
  ) => request<ProductDetailDto>(`/vendor/products/${id}/variants/${variantId}`, send("PATCH", patch)),
  setStock: (id: string, variantId: string, quantity: number) =>
    request<ProductDetailDto>(`/vendor/products/${id}/variants/${variantId}/stock`, send("PUT", { quantity })),
  addPhoto: (id: string, photo: File) =>
    request<ProductDetailDto>(`/vendor/products/${id}/photos`, file("photo", photo)),
  removePhoto: (id: string, photoId: string) =>
    request<ProductDetailDto>(`/vendor/products/${id}/photos/${photoId}`, send("DELETE")),
};
