import type { DeliveryFeeRule } from "./settings";
import type { Kobo } from "./money";

/** Shapes returned by the API at /api/v1. Prices are always kobo. */

export interface CategoryDto {
  id: string;
  slug: string;
  name: string;
  imageUrl: string | null;
  /** Label on the "Shop by category" tile, e.g. "Snacks". */
  shortName: string;
  showOnHome: boolean;
  /** For a subcategory page: its top-level category. */
  parent: { slug: string; name: string } | null;
  /** Chips on a category page: the top-level category's subcategories (a subcategory page shows the same row). */
  subcategories: { slug: string; name: string }[];
}

/** The fly-out from a sidebar category ("Home: category menu open"). */
export interface CategoryMenuDto {
  slug: string;
  name: string;
  groups: { name: string; items: { slug: string; name: string }[] }[];
  promo: { title: string; subtitle: string; imageUrl: string | null; href: string } | null;
}

export interface ProductDto {
  id: string;
  slug: string;
  name: string;
  /** Short line under the name, e.g. "Pack of 4" or "Approx. 1kg, priced by weight". */
  unitLabel: string;
  imageUrl: string | null;
  categorySlug: string;
  /** The variant a quick "add" puts in the cart. */
  variantId: string;
  price: Kobo;
  /** Set when the item is on offer; the card shows it struck through. */
  compareAtPrice: Kobo | null;
  soldByWeight: boolean;
  inStock: boolean;
  brand: string | null;
  /** The marketplace shop that sells it; null for the store's own products. */
  seller: SellerDto | null;
}

/** A marketplace shop, as shoppers see it on a product and in the cart. */
export interface SellerDto {
  id: string;
  name: string;
}

export interface FacetCount {
  value: string;
  label: string;
  count: number;
}

export interface ProductPage {
  items: ProductDto[];
  total: number;
  nextCursor: string | null;
  /** Counts across the whole result: category chips on search ("Fresh food (5)") and the Brand filter. */
  facets: { categories: FacetCount[]; brands: FacetCount[] };
}

export interface VariantDto {
  id: string;
  /** Chip label on the product page: "Cool white", "1kg". */
  optionValue: string | null;
  unitLabel: string;
  price: Kobo;
  compareAtPrice: Kobo | null;
  inStock: boolean;
  isDefault: boolean;
}

export interface ProductDetailDto {
  product: ProductDto;
  description: string | null;
  category: { slug: string; name: string };
  subcategory: { slug: string; name: string } | null;
  images: string[];
  /** "Light colour", "Pack size (approx.)". Null when there is a single variant. */
  optionLabel: string | null;
  variants: VariantDto[];
  keyFeatures: string[];
  boxLabel: string;
  boxContents: string[];
  isPerishable: boolean;
  /** "Returns: 7 days" (168) / "Returns: 24 hours" (24); null when it can't be returned. */
  returnWindowHours: number | null;
  /** "Pay on delivery available" */
  payOnDelivery: boolean;
  related: ProductDto[];
}

/** The dropdown under the search box while typing. */
export interface SearchSuggestDto {
  suggestions: { term: string; offerCount: number }[];
  categories: { slug: string; name: string; parentName: string | null }[];
  products: ProductDto[];
}

export type ProductSort = "relevance" | "featured" | "biggest_discount" | "price_asc" | "price_desc";

export interface HomeSectionDto {
  key: "buy_again" | "deals" | "popular";
  title: string;
  linkLabel: string;
  linkHref: string;
  products: ProductDto[];
}

/** A "Coupon card" in "Coupons for you" on Home. */
export interface HomeCouponDto {
  code: string;
  /** Big value on the coloured side: "10%", "₦500", "Free" */
  value: string;
  /** Under the value: "OFF" or "DELIVERY" */
  unit: string;
  /** "Your first order", "Delivery fee", "Your order" */
  title: string;
  /** "On orders above ₦10,000" */
  condition: string;
  /** Red for money off the order (offers), blue for delivery-fee coupons. */
  tone: "offer" | "brand";
}

export interface HomeFeedDto {
  sections: HomeSectionDto[];
  /** "Coupons for you": promotions shown on Home (admin "Show in Coupons for you"). */
  coupons: HomeCouponDto[];
  /** "Shop by category" tiles on the signed-out Home. */
  categories: CategoryDto[];
}

export interface BranchDto {
  id: string;
  name: string;
  city: string;
  latitude: number | null;
  longitude: number | null;
}

/** A row in "Choose a branch" (Checkout 1: Pickup). */
export interface PickupBranchDto {
  id: string;
  /** "[Branch name], Wuse 2, Abuja" */
  label: string;
  address: string;
  distanceKm: number | null;
  /** "Open until 8pm" or "Closed now. Opens 8am" */
  hoursLabel: string;
  isOpen: boolean;
  closest: boolean;
}

export interface CouponDto {
  code: string;
  description: string | null;
  discountType: "percentage" | "fixed_amount" | "free_delivery";
  discountValue: number;
  minOrderValue: Kobo;
  appliesTo: "subtotal" | "delivery_fee" | "categories";
  /** appliesTo "categories": slugs it covers, sub-categories included. */
  categorySlugs: string[] | null;
}

export type FulfillmentType = "delivery" | "pickup";

export type PaymentMethod = "card" | "bank_transfer" | "mobile_money" | "pay_on_delivery";

export type OrderStatus =
  | "pending_payment"
  /** Pay on delivery: accepted, paid to the rider at the door. Moves along like a paid order. */
  | "confirmed"
  | "paid"
  | "packed"
  | "ready_for_pickup"
  | "dispatched"
  | "delivered"
  | "cancelled"
  | "failed";

export interface AddressInput {
  label: string;
  name?: string;
  fullName: string;
  phone: string;
  line1: string;
  area: string;
  city: string;
  state: string;
  landmark?: string;
  latitude?: number;
  longitude?: number;
  isDefault?: boolean;
}

export interface QuoteRequest {
  branchId?: string;
  fulfillmentType: FulfillmentType;
  lines: { variantId: string; quantity: number }[];
  couponCode?: string;
  address?: Pick<AddressInput, "latitude" | "longitude" | "area" | "city">;
}

export interface QuoteLineDto {
  variantId: string;
  name: string;
  unitLabel: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: Kobo;
  lineTotal: Kobo;
  available: boolean;
}

/** Marketplace carts: one shop's part of the order, delivered to the shopper as its own parcel. */
export interface QuoteShopDto {
  vendorId: string;
  name: string;
  /** The cart lines (variant ids) that come from this shop. */
  variantIds: string[];
  subtotal: Kobo;
  deliveryFee: Kobo;
}

export interface QuoteDto {
  branchId: string;
  /** Only for marketplace carts: the shops the items come from, each with its own delivery fee. */
  shops?: QuoteShopDto[];
  lines: QuoteLineDto[];
  subtotal: Kobo;
  discount: Kobo;
  deliveryFee: Kobo;
  total: Kobo;
  distanceKm: number | null;
  coupon: CouponDto | null;
  couponError: string | null;
  /** The branch that packs the order (nearest one that delivers, or the chosen pickup branch). */
  branchName: string;
  /**
   * Set when the branch is closed now ("We are closed for today"): when it opens again.
   * opensAt "8am", day "tomorrow" / "today" / "on Monday", readyAt (pickup) "8:30am".
   */
  afterHours: { opensAt: string; when: "today" | "tomorrow" | "later"; day: string; readyAt: string } | null;
  /** Every item allows it and it's switched on in Settings: "Pay on delivery" at Review and pay. */
  payOnDeliveryAvailable: boolean;
  /** Payment methods switched on in Settings. */
  paymentMethods: { card: boolean; bankTransfer: boolean; mobileMoney: boolean; payOnDelivery: boolean };
}

export interface CreateOrderRequest extends QuoteRequest {
  addressId?: string;
  address?: AddressInput;
  note?: string;
  paymentMethod: PaymentMethod;
  customer: { fullName: string; phone: string; email?: string };
}

export interface ShopperDto {
  id: string;
  fullName: string;
  firstName: string;
  phone: string | null;
  email: string | null;
  initials: string;
  defaultAddressLabel: string | null;
  defaultAddressArea: string | null;
  phoneVerified: boolean;
  hasPassword: boolean;
  /** No paid orders yet: the BASE10 first-order offer applies. */
  isNewCustomer: boolean;
}

// ---------- Sign in ----------

/** What the sign-in dialog shows next after "Phone number or email". */
export type AuthStep = "code" | "create_account" | "password" | "no_account";

export interface AuthStepDto {
  next: AuthStep;
  /** +234 form, for the next request. */
  phone?: string;
  /** "0803 123 4567", as the design shows it. */
  displayPhone?: string;
  email?: string;
  firstName?: string;
  resendInSeconds?: number;
  message?: string;
  /** Development only (AUTH_EXPOSE_CODES): the code, so testers don't need SMS. */
  devCode?: string;
}

export interface SignedInDto {
  shopper: ShopperDto;
}

// ---------- Account ----------

export interface NotificationPrefsDto {
  sms: boolean;
  whatsapp: boolean;
  email: boolean;
  deals: boolean;
}

export interface SavedCardDto {
  id: string;
  brand: string;
  last4: string;
  expMonth: string;
  expYear: string;
  holderName: string;
  isDefault: boolean;
}

export interface AccountDto {
  shopper: ShopperDto;
  counts: { orders: number; savedItems: number; addresses: number };
  notifications: NotificationPrefsDto;
  cards: SavedCardDto[];
}

export interface SavedAddressDto {
  id: string;
  label: string;
  name: string | null;
  fullName: string;
  phone: string;
  line1: string;
  area: string | null;
  city: string;
  state: string;
  landmark: string | null;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
}

/** The six steps of the delivery tracker (the "Tracker example / Delivery" component). */
export const DELIVERY_STEPS = [
  "Order placed",
  "Being prepared",
  "Packed",
  "Handed to rider",
  "On the way",
  "Delivered",
] as const;

export interface ActiveOrderDto {
  orderNumber: string;
  fulfillmentType: FulfillmentType;
  status: OrderStatus;
  headline: string;
  detail: string;
  /** Index into the tracker steps of the step currently in progress. */
  currentStep: number;
  totalSteps: number;
}

/** Tracker steps for pickup orders (the "Tracker example / Pickup" component). */
export const PICKUP_STEPS = ["Order placed", "Being prepared", "Packed", "Ready for pickup", "Collected"] as const;

export type StatusTone = "brand" | "warning" | "success" | "error" | "neutral";

export interface TrackerStepDto {
  label: string;
  state: "done" | "current" | "upcoming";
  /** When the step happened (ISO), shown as "Today, 10:02am" or "10:41am". */
  at: string | null;
  /** Shown under the current step: "Our team is picking your items". */
  detail: string | null;
}

export type OrderTab = "active" | "delivered" | "cancelled";

export interface OrderSummaryDto {
  orderNumber: string;
  status: OrderStatus;
  /** Badge text: "Being prepared", "On the way", "Delivered", "Collected". */
  statusLabel: string;
  statusTone: StatusTone;
  fulfillmentType: FulfillmentType;
  placedAt: string;
  /** When it was delivered or collected, for the Delivered tab. */
  completedAt: string | null;
  itemCount: number;
  productCount: number;
  total: Kobo;
  thumbnails: string[];
}

export interface OrderListDto {
  tab: OrderTab;
  counts: Record<OrderTab, number>;
  orders: OrderSummaryDto[];
}

export interface OrderItemDto {
  name: string;
  productSlug: string | null;
  variantId: string;
  imageUrl: string | null;
  quantity: number;
  /** "Qty 2", or the pack size for items sold by weight ("Approx. 1kg"). */
  quantityLabel: string;
  soldByWeight: boolean;
  lineTotal: Kobo;
}

/** One shop's part of a marketplace order: its own status, items and delivery fee. */
export interface ParcelDto {
  number: string;
  shopName: string;
  statusLabel: string;
  statusTone: StatusTone;
  items: OrderItemDto[];
  subtotal: Kobo;
  deliveryFee: Kobo;
}

export interface OrderDetailDto {
  orderNumber: string;
  /** "Thank you, Ada." */
  customerFirstName: string;
  status: OrderStatus;
  statusLabel: string;
  statusTone: StatusTone;
  fulfillmentType: FulfillmentType;
  placedAt: string;
  itemCount: number;
  productCount: number;
  steps: TrackerStepDto[];
  /** "Arriving in about 25 minutes", in the card header. */
  etaLabel: string | null;
  rider: { name: string; phone: string } | null;
  /** "Home, 14 Aminu Kano Crescent, Wuse 2" */
  deliveringTo: string | null;
  pickupBranch: { label: string; address: string; hoursLabel: string } | null;
  items: OrderItemDto[];
  /** One entry per shop for a marketplace order; empty for the store's own orders. */
  parcels: ParcelDto[];
  subtotal: Kobo;
  discount: Kobo;
  couponCode: string | null;
  deliveryFee: Kobo;
  distanceKm: number | null;
  total: Kobo;
  /** "Paid by bank transfer", "Paid by Visa ending 4417", or "Awaiting payment". */
  paymentLabel: string;
  /** "Visa ending 4417", "bank transfer" (for "₦19,452 by Visa ending 4417"). */
  paidWith: string | null;
  paid: boolean;
  /** For "Pay now" while the order awaits payment. */
  paymentReference: string | null;
  weightNote: string | null;
  canCancel: boolean;
  /** "This order can no longer be cancelled because the rider has it." */
  cancelNote: string | null;
}

export interface ReorderDto {
  /** Items that are still sold and in stock, ready for the cart. */
  lines: { product: ProductDto; quantity: number }[];
  unavailable: string[];
}

export interface OrderDto {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  fulfillmentType: FulfillmentType;
  total: Kobo;
  createdAt: string;
  /** Paystack's checkout page. Null when payments aren't switched on, or the page couldn't be opened. */
  paymentUrl: string | null;
  /** The payment attempt's reference; set whenever payments are switched on, even if opening the page failed. */
  paymentReference: string | null;
}

/**
 * Outcome of a payment attempt as the shopper sees it:
 * paid (order confirmed), pending (still waiting on the bank), unpaid (not completed, can try again).
 */
export type PaymentOutcome = "paid" | "pending" | "unpaid";

export interface PaymentStatusDto {
  reference: string;
  orderNumber: string;
  outcome: PaymentOutcome;
  total: Kobo;
  /** False once the order is paid by another attempt, cancelled, or otherwise can't be paid. */
  canRetry: boolean;
}

// ---------- Store (public settings) ----------

export interface StoreBranchDto {
  id: string;
  name: string;
  /** "Malali, Kaduna" */
  label: string;
  address: string;
  city: string;
  phone: string | null;
  /** Delivers from this branch (Abuja branches are pickup only). */
  delivers: boolean;
}

/** GET /store: what the storefront needs from admin Settings. */
export interface StoreInfoDto {
  deliveryFee: DeliveryFeeRule;
  deliveryCity: string;
  pickupOnlyCities: string[];
  opensAt: string;
  closesAt: string;
  /** "8am to 8pm" */
  hoursLabel: string;
  acceptAfterClosing: boolean;
  paymentMethods: { card: boolean; bankTransfer: boolean; mobileMoney: boolean; payOnDelivery: boolean };
  branches: StoreBranchDto[];
}
