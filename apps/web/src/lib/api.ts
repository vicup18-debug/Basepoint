import type {
  AccountDto,
  ActiveOrderDto,
  AuthStepDto,
  CategoryDto,
  CategoryMenuDto,
  CreateOrderRequest,
  HomeFeedDto,
  NotificationPrefsDto,
  OrderDetailDto,
  OrderDto,
  OrderListDto,
  OrderTab,
  PaymentStatusDto,
  PickupBranchDto,
  ProductDetailDto,
  ProductDto,
  ProductPage,
  ProductSort,
  QuoteDto,
  QuoteRequest,
  ReorderDto,
  SavedAddressDto,
  SearchSuggestDto,
  ShopperDto,
  SignedInDto,
  StoreInfoDto,
  AddressInput,
} from "@sidi/shared";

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

type HeaderSource = () => HeadersInit | Promise<HeadersInit>;

/**
 * Calls the API. In the browser the sign-in cookie travels with the request
 * (credentials: include); on the server, `extraHeaders` forwards the shopper's cookie.
 */
export async function api<T>(path: string, init: RequestInit = {}, extraHeaders?: HeaderSource): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (extraHeaders) new Headers(await extraHeaders()).forEach((value, key) => headers.set(key, value));
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, { cache: "no-store", credentials: "include", ...init, headers });
  } catch {
    throw new ApiError("We can't reach the store right now. Check your connection and try again.", 0, null);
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
    throw new ApiError(message, response.status, body);
  }
  return body as T;
}

export interface ProductFilters {
  category?: string;
  /** A category chip on Deals or search (the chip counts still cover every category). */
  chip?: string;
  deals?: boolean;
  inStock?: boolean;
  q?: string;
  sort?: ProductSort;
  cursor?: string | null;
  limit?: number;
  minPrice?: number;
  maxPrice?: number;
  ids?: string[];
  exclude?: string[];
  brands?: string[];
}

export function productQueryString(filters: ProductFilters): string {
  const params = new URLSearchParams();
  if (filters.category) params.set("category", filters.category);
  if (filters.chip) params.set("chip", filters.chip);
  if (filters.deals) params.set("deals", "true");
  if (filters.inStock) params.set("inStock", "true");
  if (filters.q) params.set("q", filters.q);
  if (filters.sort) params.set("sort", filters.sort);
  if (filters.cursor) params.set("cursor", filters.cursor);
  if (filters.minPrice !== undefined) params.set("minPrice", String(filters.minPrice));
  if (filters.maxPrice !== undefined) params.set("maxPrice", String(filters.maxPrice));
  if (filters.ids) params.set("ids", filters.ids.join(","));
  if (filters.exclude?.length) params.set("exclude", filters.exclude.join(","));
  if (filters.brands?.length) params.set("brand", filters.brands.join(","));
  params.set("limit", String(filters.limit ?? 15));
  return params.toString();
}

const json = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export function createStoreApi(extraHeaders?: HeaderSource) {
  const call = <T>(path: string, init?: RequestInit) => api<T>(path, init, extraHeaders);
  return {
    // Catalogue
    categories: () => call<CategoryDto[]>("/categories"),
    categoryMenu: () => call<CategoryMenuDto[]>("/categories/menu"),
    category: (slug: string) => call<CategoryDto>(`/categories/${encodeURIComponent(slug)}`),
    products: (filters: ProductFilters) => call<ProductPage>(`/products?${productQueryString(filters)}`),
    product: (slug: string) => call<ProductDetailDto>(`/products/${encodeURIComponent(slug)}`),
    home: () => call<HomeFeedDto>("/home"),
    suggest: (q: string) => call<SearchSuggestDto>(`/search/suggest?q=${encodeURIComponent(q)}`),
    popularSearches: () => call<string[]>("/search/popular"),
    /** Delivery fee rule, delivery city, hours and branches (admin Settings). */
    store: () => call<StoreInfoDto>("/store"),

    // Signed-in shopper
    me: () => call<{ shopper: ShopperDto | null }>("/me"),
    account: () => call<AccountDto>("/me/account"),
    updateProfile: (body: { fullName: string; email: string }) =>
      call<{ shopper: ShopperDto }>("/me/profile", { method: "PATCH", body: JSON.stringify(body) }),
    changePassword: (body: { currentPassword?: string; newPassword: string }) =>
      call<{ ok: true }>("/me/password", json(body)),
    phoneCode: (phone: string) => call<AuthStepDto>("/me/phone/code", json({ phone })),
    phoneVerify: (phone: string, code: string) => call<{ ok: true }>("/me/phone/verify", json({ phone, code })),
    updateNotifications: (body: Partial<NotificationPrefsDto>) =>
      call<NotificationPrefsDto>("/me/notifications", { method: "PATCH", body: JSON.stringify(body) }),
    addresses: () => call<SavedAddressDto[]>("/me/addresses"),
    addAddress: (address: AddressInput) => call<SavedAddressDto>("/me/addresses", json(address)),
    updateAddress: (id: string, address: AddressInput) =>
      call<SavedAddressDto>(`/me/addresses/${id}`, { method: "PUT", body: JSON.stringify(address) }),
    deleteAddress: (id: string) => call<{ ok: true }>(`/me/addresses/${id}`, { method: "DELETE" }),
    defaultAddress: (id: string) => call<{ ok: true }>(`/me/addresses/${id}/default`, { method: "POST" }),
    removeCard: (id: string) => call<{ ok: true }>(`/me/cards/${id}`, { method: "DELETE" }),
    savedProducts: () => call<ProductDto[]>("/me/saved"),
    save: (productId: string) => call<{ ok: true }>(`/me/saved/${productId}`, { method: "PUT" }),
    unsave: (productId: string) => call<{ ok: true }>(`/me/saved/${productId}`, { method: "DELETE" }),
    mergeSaved: (productIds: string[]) => call<string[]>("/me/saved/merge", json({ productIds })),

    // Orders
    activeOrder: () => call<{ order: ActiveOrderDto | null; activeCount: number }>("/me/active-order"),
    orders: (tab: OrderTab) => call<OrderListDto>(`/me/orders?tab=${tab}`),
    order: (orderNumber: string) => call<OrderDetailDto>(`/me/orders/${encodeURIComponent(orderNumber)}`),
    reorder: (orderNumber: string) =>
      call<ReorderDto>(`/me/orders/${encodeURIComponent(orderNumber)}/reorder`, { method: "POST" }),
    cancelOrder: (orderNumber: string) =>
      call<OrderDetailDto>(`/me/orders/${encodeURIComponent(orderNumber)}/cancel`, { method: "POST" }),

    // Checkout
    areas: () => call<{ city: string; areas: string[] }[]>("/areas"),
    pickupBranches: (from: { addressId?: string; latitude?: number; longitude?: number }) => {
      const params = new URLSearchParams();
      if (from.addressId) params.set("addressId", from.addressId);
      if (from.latitude !== undefined && from.longitude !== undefined) {
        params.set("latitude", String(from.latitude));
        params.set("longitude", String(from.longitude));
      }
      return call<PickupBranchDto[]>(`/checkout/pickup-branches?${params.toString()}`);
    },
    quote: (request: QuoteRequest) =>
      call<QuoteDto & { couponMessage: string | null }>("/checkout/quote", json(request)),
    createOrder: (request: CreateOrderRequest) => call<OrderDto>("/orders", json(request)),
    payment: (reference: string) => call<PaymentStatusDto>(`/payments/${encodeURIComponent(reference)}`),
    paymentOrder: (reference: string) => call<OrderDetailDto>(`/payments/${encodeURIComponent(reference)}/order`),
    retryPayment: (reference: string) =>
      call<{ paymentUrl: string; paymentReference: string }>(`/payments/${encodeURIComponent(reference)}/retry`, {
        method: "POST",
      }),

    // Sign in
    authConfig: () => call<{ google: boolean; googleClientId: string | null }>("/auth/config"),
    authStart: (identifier: string) => call<AuthStepDto>("/auth/start", json({ identifier })),
    authSignUp: (body: { phone: string; fullName: string; email?: string; marketingOptIn?: boolean }) =>
      call<AuthStepDto>("/auth/sign-up", json(body)),
    authResend: (phone: string) => call<AuthStepDto>("/auth/resend", json({ phone })),
    authVerify: (phone: string, code: string) => call<SignedInDto>("/auth/verify", json({ phone, code })),
    authPassword: (email: string, password: string) => call<SignedInDto>("/auth/password", json({ email, password })),
    authForgot: (email: string) => call<{ ok: true }>("/auth/forgot", json({ email })),
    authReset: (token: string, password: string) => call<SignedInDto>("/auth/reset", json({ token, password })),
    authGoogle: (code: string) => call<SignedInDto>("/auth/google", json({ code })),
    signOut: () => call<{ ok: true }>("/auth/sign-out", { method: "POST" }),
  };
}

export type StoreApi = ReturnType<typeof createStoreApi>;

/** For client components: the browser sends the sign-in cookie itself. */
export const storeApi = createStoreApi();

/** Server components: returns null instead of throwing, so one failed section doesn't break the page. */
export async function safely<T>(promise: Promise<T>): Promise<T | null> {
  try {
    return await promise;
  } catch (error) {
    console.error("[api]", error instanceof Error ? error.message : error);
    return null;
  }
}
