import { Suspense } from "react";
import type { Metadata } from "next";
import { PaymentResult } from "@/components/checkout/PaymentResult";

export const metadata: Metadata = { title: "Payment" };

/** Paystack sends the shopper back here (?reference=…) after paying or cancelling. */
export default function PaymentCallbackPage() {
  return (
    <Suspense>
      <PaymentResult />
    </Suspense>
  );
}
