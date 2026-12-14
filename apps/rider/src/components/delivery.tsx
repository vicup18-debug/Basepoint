import { CircleAlert } from "lucide-react";
import { formatNaira, type RiderDeliveryDto } from "@sidi/shared";
import { Note } from "./ui";

/** "Paid online. Nothing to collect." / "Pay on delivery. Collect ₦12,300." */
export function PaymentNote({ delivery, from }: { delivery: RiderDeliveryDto; from?: boolean }) {
  const who = from ? ` from ${delivery.customer.firstName}` : "";
  return delivery.payOnDelivery ? (
    <Note tone="warningStrong" icon={<CircleAlert aria-hidden strokeWidth={2} />}>
      Pay on delivery. Collect {formatNaira(delivery.collect)}
      {who}.
    </Note>
  ) : (
    <Note tone="success">Paid online. Nothing to collect{who}.</Note>
  );
}

/** The design's "  ·  " separator (two spaces each side), still free to wrap. */
export const SEP = "\u00a0 ·\u00a0 ";

/** 4.2 → "4.2km", 3 → "3km" */
export function kmLabel(km: number | null): string | null {
  return km === null ? null : `${km.toFixed(1).replace(/\.0$/, "")}km`;
}

/** "2 bags, 5 items" */
export function bagsLabel(delivery: Pick<RiderDeliveryDto, "bags" | "items">): string {
  return `${delivery.bags} ${delivery.bags === 1 ? "bag" : "bags"}, ${delivery.items} ${delivery.items === 1 ? "item" : "items"}`;
}
