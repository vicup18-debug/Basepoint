import type { Metadata } from "next";
import type { OrderTab } from "@sidi/shared";
import { OrdersView } from "@/components/orders/OrdersView";
import { SignInPrompt } from "@/components/auth/SignInPrompt";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import styles from "@/components/shelf/Page.module.css";

export const metadata: Metadata = { title: "Orders" };

const TABS: OrderTab[] = ["active", "delivered", "cancelled"];

/** "Orders: Active tab", "Orders: Delivered tab" and "Empty: orders". */
export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab: raw } = await searchParams;
  const tab: OrderTab = TABS.includes(raw as OrderTab) ? (raw as OrderTab) : "active";
  const me = await safely(serverApi.me());
  if (!me?.shopper) {
    return (
      <div className={styles.page}>
        <div className={styles.heading}>
          <div className={styles.title}>
            <h1>Orders</h1>
          </div>
        </div>
        <SignInPrompt
          title="Sign in to see your orders"
          text="Follow every order from packing to your door, and reorder past shops in one tap."
          next="/orders"
        />
      </div>
    );
  }
  const list = await safely(serverApi.orders(tab));
  return <OrdersView tab={tab} list={list} />;
}
