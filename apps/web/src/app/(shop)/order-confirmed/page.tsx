import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { OrderDetailDto } from "@sidi/shared";
import { OrderConfirmed } from "@/components/orders/OrderConfirmed";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";

export const metadata: Metadata = { title: "Order confirmed" };

/**
 * "Order confirmed". Reached with ?reference= after Paystack confirms a payment (works for guests:
 * the reference is the shopper's proof), or ?order= for a signed-in shopper.
 */
export default async function OrderConfirmedPage({
  searchParams,
}: {
  searchParams: Promise<{ reference?: string; order?: string }>;
}) {
  const { reference, order: orderNumber } = await searchParams;
  let order: OrderDetailDto | null = null;
  if (reference) order = await safely(serverApi.paymentOrder(reference));
  else if (orderNumber) order = await safely(serverApi.order(orderNumber));
  if (!order) notFound();
  return <OrderConfirmed order={order} />;
}
