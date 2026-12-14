import type { Kobo } from "./money";

/**
 * Store settings edited in the admin app (Settings). Values are the design's
 * (Figma "Admin: Settings, …" frames). Money is integer kobo.
 */
export interface DeliveryFeeRule {
  baseFee: Kobo;
  perKm: Kobo;
  roundTo: Kobo;
  minFee: Kobo;
  maxFee: Kobo;
}

export type Weekday = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";
export const WEEKDAYS: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export interface StoreSettings {
  deliveryFee: DeliveryFeeRule;
  /** "Deliver within": the only city delivered to. Branches elsewhere are pickup only. */
  deliveryCity: string;
  /** "Abuja branches: pickup only". */
  pickupOnlyCities: string[];
  hours: {
    /** "Same hours for every branch"; off = each branch's own hours. */
    sameForAll: boolean;
    opensAt: string; // "08:00"
    closesAt: string; // "20:00"
    days: Weekday[];
    /** "Accept orders after closing": packed when the branch opens, shoppers told at checkout. */
    acceptAfterClosing: boolean;
  };
  payments: {
    card: boolean;
    bankTransfer: boolean;
    mobileMoney: boolean;
    /** "Pay on delivery or at pickup": only for products switched on in Products. */
    payOnDelivery: boolean;
    refundAutomatically: boolean;
    /** "Ask the main admin to approve refunds above". */
    refundApprovalAbove: Kobo;
  };
  alerts: {
    newOrderPopup: boolean;
    newOrderSms: boolean;
    /** "Warn when an order waits longer than". */
    waitWarningMinutes: number;
    riderWaiting: boolean;
    lowStock: boolean;
    /** Inventory > Low-stock alerts */
    lowStockEmail: boolean;
    outOfStockSms: boolean;
    dailySummary: boolean;
    defaultAlertLevel: number;
  };
  /** "Messages to customers": which channels each step uses. */
  messages: Record<CustomerMessageStep, { sms: boolean; whatsapp: boolean; email: boolean }>;
}

export type CustomerMessageStep =
  | "order_confirmed"
  | "ready"
  | "handed_to_rider"
  | "delivered"
  | "refund_sent"
  | "cancelled";

export const DEFAULT_SETTINGS: StoreSettings = {
  deliveryFee: { baseFee: 30_000, perKm: 21_500, roundTo: 10_000, minFee: 70_000, maxFee: 300_000 },
  deliveryCity: "Kaduna",
  pickupOnlyCities: ["Abuja"],
  hours: {
    sameForAll: true,
    opensAt: "08:00",
    closesAt: "20:00",
    days: [...WEEKDAYS],
    acceptAfterClosing: true,
  },
  payments: {
    card: true,
    bankTransfer: true,
    mobileMoney: true,
    payOnDelivery: true,
    refundAutomatically: true,
    refundApprovalAbove: 5_000_000,
  },
  alerts: {
    newOrderPopup: true,
    newOrderSms: false,
    waitWarningMinutes: 20,
    riderWaiting: true,
    lowStock: true,
    lowStockEmail: true,
    outOfStockSms: true,
    dailySummary: false,
    defaultAlertLevel: 10,
  },
  messages: {
    order_confirmed: { sms: true, whatsapp: true, email: true },
    ready: { sms: true, whatsapp: true, email: false },
    handed_to_rider: { sms: true, whatsapp: true, email: false },
    delivered: { sms: false, whatsapp: true, email: true },
    refund_sent: { sms: true, whatsapp: false, email: true },
    cancelled: { sms: true, whatsapp: true, email: true },
  },
};

/** Deep-merges saved settings over the defaults, so new settings get their default value. */
export function withDefaults(saved: Partial<StoreSettings> | null | undefined): StoreSettings {
  const s = saved ?? {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    deliveryFee: { ...DEFAULT_SETTINGS.deliveryFee, ...s.deliveryFee },
    hours: { ...DEFAULT_SETTINGS.hours, ...s.hours },
    payments: { ...DEFAULT_SETTINGS.payments, ...s.payments },
    alerts: { ...DEFAULT_SETTINGS.alerts, ...s.alerts },
    messages: { ...DEFAULT_SETTINGS.messages, ...s.messages },
  };
}
