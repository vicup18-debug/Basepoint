"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Truck } from "lucide-react";
import { formatNaira, type OrderListDto, type OrderSummaryDto, type OrderTab } from "@sidi/shared";
import { Badge, Button, buttonClassName, Chip } from "@sidi/ui";
import { ProductShelf } from "@/components/shelf/PopularShelf";
import { EmptyState, StoreUnavailable } from "@/components/StoreUnavailable";
import { ApiError, storeApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { formatDay, formatPlaced } from "@/lib/format";
import pageStyles from "@/components/shelf/Page.module.css";
import styles from "./Orders.module.css";

const TAB_LABELS: Record<OrderTab, string> = { active: "Active", delivered: "Delivered", cancelled: "Cancelled" };

/** The Orders page: tabs, order rows, and the empty state. */
export function OrdersView({ tab, list }: { tab: OrderTab; list: OrderListDto | null }) {
  const router = useRouter();

  return (
    <div className={pageStyles.page}>
      <div className={pageStyles.heading}>
        <div className={pageStyles.title}>
          <h1>Orders</h1>
        </div>
      </div>
      <div className={pageStyles.tabs} role="tablist" aria-label="Orders">
        {(Object.keys(TAB_LABELS) as OrderTab[]).map((key) => {
          const count = list?.counts[key] ?? 0;
          // Counts show when there's something there, and always on the open tab ("Active (0)").
          const label = count > 0 || key === tab ? `${TAB_LABELS[key]} (${count})` : TAB_LABELS[key];
          return (
            <Chip
              key={key}
              role="tab"
              aria-pressed={undefined}
              aria-selected={key === tab}
              selected={key === tab}
              onClick={() => router.push(key === "active" ? "/orders" : `/orders?tab=${key}`, { scroll: false })}
            >
              {label}
            </Chip>
          );
        })}
      </div>

      {!list ? (
        <StoreUnavailable />
      ) : list.orders.length === 0 ? (
        <>
          <EmptyState
            icon={<Truck aria-hidden strokeWidth={2} />}
            title={
              tab === "active" ? "No active orders" : tab === "delivered" ? "No past orders yet" : "No cancelled orders"
            }
            action={
              <>
                {tab === "active" ? (
                  <Link href="/orders?tab=delivered" prefetch={false} className={buttonClassName({ variant: "tonal" })}>
                    View past orders
                  </Link>
                ) : (
                  <Link href="/orders" prefetch={false} className={buttonClassName({ variant: "tonal" })}>
                    View active orders
                  </Link>
                )}
                <Link href="/" prefetch={false} className={buttonClassName({ variant: "primary" })}>
                  Start shopping
                </Link>
              </>
            }
          >
            {tab === "active"
              ? "When you place an order, you can follow every step from here."
              : tab === "delivered"
                ? "Orders you have received or collected will show here, ready to reorder."
                : "Orders you or we cancel will show here, with any refund."}
          </EmptyState>
          <ProductShelf />
        </>
      ) : (
        <ul className={styles.list}>
          {list.orders.map((order) => (
            <OrderRow key={order.orderNumber} order={order} tab={tab} />
          ))}
        </ul>
      )}
    </div>
  );
}

function OrderRow({ order, tab }: { order: OrderSummaryDto; tab: OrderTab }) {
  const router = useRouter();
  const cart = useCart();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const more = order.productCount - order.thumbnails.length;
  const items = `${order.itemCount} ${order.itemCount === 1 ? "item" : "items"}`;
  const meta =
    tab === "active" || !order.completedAt
      ? `Placed ${formatPlaced(order.placedAt)} · ${items}`
      : `${order.statusLabel} ${formatDay(order.completedAt)} · ${items}`;
  const href = `/orders/${order.orderNumber}`;

  const reorder = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await storeApi.reorder(order.orderNumber);
      for (const line of result.lines) cart.add(line.product, { quantity: line.quantity, quiet: true });
      router.push("/cart");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "We couldn't add those items. Try again.");
      setBusy(false);
    }
  };

  return (
    <li className={styles.row}>
      <div className={styles.thumbs} aria-hidden>
        {order.thumbnails.map((url) => (
          <span key={url} className={styles.thumb}>
            {/* eslint-disable-next-line @next/next/no-img-element -- catalogue images come from the API host */}
            <img src={url} alt="" />
          </span>
        ))}
        {more > 0 && <span className={styles.more}>+{more}</span>}
      </div>
      <div className={styles.text}>
        <p className={styles.titleRow}>
          <Link href={href} prefetch={false} className={styles.orderNumber}>
            Order {order.orderNumber}
          </Link>
          <Badge tone={order.statusTone}>{order.statusLabel}</Badge>
        </p>
        <p className={styles.meta}>{meta}</p>
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </div>
      <div className={styles.total}>
        <span>Total</span>
        <strong>{formatNaira(order.total)}</strong>
      </div>
      <div className={styles.actions}>
        {tab === "active" ? (
          <Link href={href} prefetch={false} className={buttonClassName({ variant: "tonal", size: "medium" })}>
            Track order
          </Link>
        ) : (
          <>
            <Link href={href} prefetch={false} className={styles.details}>
              View details
            </Link>
            {tab === "delivered" && (
              <Button variant="tonal" size="medium" onClick={() => void reorder()} disabled={busy}>
                {busy ? "Adding…" : "Reorder"}
              </Button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
