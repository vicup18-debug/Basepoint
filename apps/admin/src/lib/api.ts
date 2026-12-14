import type {
  AdminCategoryRow,
  AdminOrderDetailDto,
  AdminOrderListDto,
  AdminProductDetailDto,
  AdminProductListDto,
  AdminRidersDto,
  AdminSearchDto,
  AdminSessionDto,
  BranchInput,
  CustomerDetailDto,
  CustomersDto,
  DashboardDto,
  InventoryDto,
  InviteInput,
  ProductUpdateInput,
  PromotionInput,
  PromotionsDto,
  ReportsDto,
  RiderInput,
  SettingsDto,
  StaffAlertListDto,
  StaffDto,
  StoreSettings,
} from "@sidi/shared";
import type {
  Moderation,
  ReviewDetailDto,
  ReviewListDto,
  VendorDetailDto,
  VendorListDto,
  VendorRow,
  VendorStatus,
  ParcelDetailDto,
  MarketplaceConfig,
  ParcelListDto,
  PayoutListDto,
  VendorMoneyDto,
} from "./marketplace";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1").replace(/\/$/, "");
export const STORE_URL = (process.env.NEXT_PUBLIC_STORE_URL ?? "http://localhost:3000").replace(/\/$/, "");

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: unknown,
  ) {
    super(message);
  }
}

/** Calls the API with the staff sign-in cookie (sidi_staff), which the browser sends itself. */
export async function adminApi<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && typeof init.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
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
    const raw = body && typeof body === "object" && "message" in body ? body.message : null;
    const message = typeof raw === "string" && raw ? raw : "Something went wrong. Please try again.";
    if (response.status === 401 && typeof window !== "undefined" && !path.startsWith("/admin/auth")) {
      window.dispatchEvent(new Event("sidi:signed-out"));
    }
    throw new ApiError(message, response.status, body);
  }
  return body as T;
}

const post = (body?: unknown): RequestInit => ({
  method: "POST",
  body: body === undefined ? undefined : JSON.stringify(body),
});
const patch = (body: unknown): RequestInit => ({ method: "PATCH", body: JSON.stringify(body) });

/** "?a=1&b=2", skipping empty values. */
export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

/** A download link (CSV): the browser sends the cookie with a plain link. */
export const downloadUrl = (path: string) => `${API_URL}${path}`;

export const api = {
  // Sign in
  signIn: (email: string, password: string) =>
    adminApi<{ staff: StaffDto }>("/admin/auth/sign-in", post({ email, password })),
  signOut: () => adminApi<{ ok: true }>("/admin/auth/sign-out", post()),
  invite: (token: string) =>
    adminApi<{ fullName: string; email: string }>(`/admin/invites/${encodeURIComponent(token)}`),
  acceptInvite: (token: string, password: string) =>
    adminApi<{ staff: StaffDto }>("/admin/invites/accept", post({ token, password })),
  me: () => adminApi<AdminSessionDto>("/admin/me"),

  // Dashboard and search
  dashboard: (range: string, branch: string | null) =>
    adminApi<DashboardDto>(`/admin/dashboard${qs({ range, branch })}`),
  search: (q: string) => adminApi<AdminSearchDto>(`/admin/search${qs({ q })}`),

  // Orders
  orders: (params: Record<string, string | number | null | undefined>) =>
    adminApi<AdminOrderListDto>(`/admin/orders${qs(params)}`),
  order: (id: string) => adminApi<AdminOrderDetailDto>(`/admin/orders/${id}`),
  orderAction: (id: string, action: string, body?: unknown) =>
    adminApi<AdminOrderDetailDto>(`/admin/orders/${id}/${action}`, post(body ?? {})),
  itemAction: (id: string, itemId: string, action: "pick" | "weigh" | "unavailable", body: unknown) =>
    adminApi<AdminOrderDetailDto>(`/admin/orders/${id}/items/${itemId}/${action}`, post(body)),
  cancelReasons: () => adminApi<{ value: string; label: string }[]>("/admin/cancel-reasons"),

  // Alerts
  alerts: (kind = "all") => adminApi<StaffAlertListDto>(`/admin/alerts${qs({ kind })}`),
  readAlerts: () => adminApi<{ ok: true }>("/admin/alerts/read", post()),
  openAlert: (id: string) => adminApi<{ ok: true }>(`/admin/alerts/${id}/open`, post()),

  // Riders
  riders: (range: string, branch: string | null) => adminApi<AdminRidersDto>(`/admin/riders${qs({ range, branch })}`),
  addRider: (input: RiderInput) => adminApi<{ id: string }>("/admin/riders", post(input)),
  updateRider: (id: string, input: Partial<RiderInput> & { isActive?: boolean }) =>
    adminApi<{ id: string }>(`/admin/riders/${id}`, patch(input)),

  // Products and categories
  products: (params: Record<string, string | number | null | undefined>) =>
    adminApi<AdminProductListDto>(`/admin/products${qs(params)}`),
  product: (id: string) => adminApi<AdminProductDetailDto>(`/admin/products/${id}`),
  updateProduct: (id: string, input: ProductUpdateInput) =>
    adminApi<AdminProductDetailDto>(`/admin/products/${id}`, patch(input)),
  createProduct: (input: {
    sku: string;
    name: string;
    categoryId: string;
    price: number;
    salePrice: number | null;
    variantName?: string;
    soldByWeight: boolean;
  }) => adminApi<{ id: string }>("/admin/products", post(input)),
  archiveProduct: (id: string) => adminApi<{ ok: true }>(`/admin/products/${id}`, { method: "DELETE" }),
  uploadPhoto: (id: string, file: File) => {
    const form = new FormData();
    form.append("photo", file);
    return adminApi<AdminProductDetailDto>(`/admin/products/${id}/photos`, { method: "POST", body: form });
  },
  deletePhoto: (id: string, photoId: string) =>
    adminApi<AdminProductDetailDto>(`/admin/products/${id}/photos/${photoId}`, { method: "DELETE" }),
  categories: () => adminApi<AdminCategoryRow[]>("/admin/categories"),
  addCategory: (input: { name: string; parentId?: string | null; shown?: boolean }) =>
    adminApi<{ id: string }>("/admin/categories", post(input)),
  updateCategory: (id: string, input: { name?: string; shown?: boolean }) =>
    adminApi<{ ok: true }>(`/admin/categories/${id}`, patch(input)),
  reorderCategories: (ids: string[]) => adminApi<{ ok: true }>("/admin/categories/reorder", post({ ids })),
  categoryImage: (id: string, file: File) => {
    const form = new FormData();
    form.append("photo", file);
    return adminApi<{ imageUrl: string }>(`/admin/categories/${id}/image`, { method: "POST", body: form });
  },
  deleteCategory: (id: string) => adminApi<{ ok: true }>(`/admin/categories/${id}`, { method: "DELETE" }),

  // Inventory
  inventory: (params: Record<string, string | number | null | undefined>) =>
    adminApi<InventoryDto>(`/admin/inventory${qs(params)}`),
  setAlertLevel: (variantId: string, alertAt: number) =>
    adminApi<{ ok: true }>(`/admin/inventory/${variantId}`, patch({ alertAt })),
  stockAlertSettings: (input: InventoryDto["alerts"]) =>
    adminApi<{ ok: true }>("/admin/inventory/alerts/settings", patch(input)),
  syncNow: () => adminApi<{ synced: number; unmatched: number }>("/admin/inventory/sync", post()),

  // Promotions
  promotions: (params: Record<string, string | number | null | undefined>) =>
    adminApi<PromotionsDto>(`/admin/promotions${qs(params)}`),
  generateCode: () => adminApi<{ code: string }>("/admin/promotions/generate-code"),
  createPromotion: (input: PromotionInput) => adminApi<{ id: string }>("/admin/promotions", post(input)),
  updatePromotion: (id: string, input: { isActive?: boolean; showOnHome?: boolean; expiresAt?: string | null }) =>
    adminApi<{ ok: true }>(`/admin/promotions/${id}`, patch(input)),

  // Customers
  customers: (params: Record<string, string | number | null | undefined>) =>
    adminApi<CustomersDto>(`/admin/customers${qs(params)}`),
  customer: (id: string) => adminApi<CustomerDetailDto>(`/admin/customers/${id}`),

  // Reports
  reports: (params: Record<string, string | number | null | undefined>) =>
    adminApi<ReportsDto>(`/admin/reports${qs(params)}`),

  // Settings
  settings: () => adminApi<SettingsDto>("/admin/settings"),
  saveSettings: (settings: StoreSettings) =>
    adminApi<SettingsDto>("/admin/settings", { method: "PUT", body: JSON.stringify(settings) }),
  addBranch: (input: BranchInput) => adminApi<{ id: string }>("/admin/settings/branches", post(input)),
  updateBranch: (id: string, input: Partial<BranchInput> & { online?: boolean; managerId?: string | null }) =>
    adminApi<{ ok: true }>(`/admin/settings/branches/${id}`, patch(input)),
  inviteStaff: (input: InviteInput) => adminApi<{ ok: true }>("/admin/settings/staff/invite", post(input)),
  updateStaff: (id: string, input: { role?: "super_admin" | "store_admin"; branchId?: string | null }) =>
    adminApi<{ ok: true }>(`/admin/settings/staff/${id}`, patch(input)),
  removeStaff: (id: string) => adminApi<{ ok: true }>(`/admin/settings/staff/${id}`, { method: "DELETE" }),
  resendInvite: (id: string) => adminApi<{ ok: true }>(`/admin/settings/staff/${id}/resend`, post()),

  // Marketplace (main admin only)
  marketplace: () => adminApi<MarketplaceConfig>("/admin/marketplace"),
  updateMarketplace: (changes: Partial<MarketplaceConfig>) =>
    adminApi<MarketplaceConfig>("/admin/marketplace", { method: "PUT", body: JSON.stringify(changes) }),
  setMarketplace: (live: boolean) =>
    adminApi<MarketplaceConfig>("/admin/marketplace", { method: "PUT", body: JSON.stringify({ live }) }),
  vendors: (params: { status?: VendorStatus | null; q?: string | null }) =>
    adminApi<VendorListDto>(`/admin/vendors${qs(params)}`),
  vendor: (id: string) => adminApi<VendorDetailDto>(`/admin/vendors/${id}`),
  /** A vendor's private document: opens in the browser, which sends the sign-in cookie itself. */
  vendorDocumentUrl: (vendorId: string, docId: string) =>
    `${API_URL}/admin/vendors/${vendorId}/documents/${docId}/file`,
  reviewVendorDocument: (vendorId: string, docId: string, status: "accepted" | "rejected", note?: string) =>
    adminApi<{ ok?: true }>(`/admin/vendors/${vendorId}/documents/${docId}/review`, post({ status, note })),
  approveVendor: (id: string) => adminApi<{ vendor: VendorRow }>(`/admin/vendors/${id}/approve`, post()),
  rejectVendor: (id: string, reason: string) =>
    adminApi<{ vendor: VendorRow }>(`/admin/vendors/${id}/reject`, post({ reason })),
  suspendVendor: (id: string, reason: string) =>
    adminApi<{ vendor: VendorRow }>(`/admin/vendors/${id}/suspend`, post({ reason })),
  reinstateVendor: (id: string) => adminApi<{ vendor: VendorRow }>(`/admin/vendors/${id}/reinstate`, post()),
  activateVendorBank: (vendorId: string, bankId: string) =>
    adminApi<{ ok?: true }>(`/admin/vendors/${vendorId}/bank-accounts/${bankId}/activate`, post()),
  parcels: (params: { status?: string | null; q?: string | null }) =>
    adminApi<ParcelListDto>(`/admin/marketplace-orders${qs(params)}`),
  parcel: (id: string) => adminApi<ParcelDetailDto>(`/admin/marketplace-orders/${id}`),
  parcelPickedUp: (id: string) => adminApi<ParcelDetailDto>(`/admin/marketplace-orders/${id}/picked-up`, post()),
  parcelDelivered: (id: string) => adminApi<ParcelDetailDto>(`/admin/marketplace-orders/${id}/delivered`, post()),
  payouts: (params: { status?: string | null; page?: number }) =>
    adminApi<PayoutListDto>(`/admin/payouts${qs(params)}`),
  vendorMoney: (id: string) => adminApi<VendorMoneyDto>(`/admin/payouts/vendors/${id}`),
  payVendor: (id: string) => adminApi<{ status: string }>(`/admin/payouts/vendors/${id}`, post()),
  reviewQueue: (params: { status?: Moderation | null; q?: string | null; page?: number }) =>
    adminApi<ReviewListDto>(`/admin/vendor-products${qs(params)}`),
  reviewProduct: (id: string) => adminApi<ReviewDetailDto>(`/admin/vendor-products/${id}`),
  approveVendorProduct: (id: string) => adminApi<ReviewDetailDto>(`/admin/vendor-products/${id}/approve`, post()),
  rejectVendorProduct: (id: string, reason: string) =>
    adminApi<ReviewDetailDto>(`/admin/vendor-products/${id}/reject`, post({ reason })),
};
