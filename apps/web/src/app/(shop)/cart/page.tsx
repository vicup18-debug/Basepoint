import type { Metadata } from "next";
import { CartPage } from "@/components/cart/CartPage";

export const metadata: Metadata = { title: "Your cart" };

/** "Cart" and "Empty: cart". */
export default function Page() {
  return <CartPage />;
}
