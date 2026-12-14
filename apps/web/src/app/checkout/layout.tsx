import type { Metadata } from "next";
import { CheckoutHeader } from "@/components/checkout/CheckoutHeader";
import { CheckoutProvider } from "@/lib/checkout";
import styles from "@/components/checkout/Checkout.module.css";

export const metadata: Metadata = { title: "Checkout" };
export const dynamic = "force-dynamic";

/** Checkout drops the shop chrome (sidebar, search) for a focused two-step flow, as in the design. */
export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return (
    <CheckoutProvider>
      <div className={styles.page}>
        <CheckoutHeader />
        <main id="main" className={styles.body}>
          {children}
        </main>
      </div>
    </CheckoutProvider>
  );
}
