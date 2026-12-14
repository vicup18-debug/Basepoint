import type { BadgeTone } from "@sidi/ui";
import type { OrderStatus } from "./api";

/** How each stage of a shop's order is labelled. */
export const ORDER_BADGE: Record<OrderStatus, { label: string; tone: BadgeTone }> = {
  awaiting_vendor: { label: "New", tone: "warning" },
  accepted: { label: "To pack", tone: "brand" },
  packed: { label: "Ready for pickup", tone: "brand" },
  with_courier: { label: "On the way", tone: "brand" },
  delivered: { label: "Delivered", tone: "success" },
  completed: { label: "Paid out", tone: "success" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  disputed: { label: "In dispute", tone: "error" },
};
