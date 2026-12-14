"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { formatNaira, type OrderDetailDto } from "@sidi/shared";
import { Button, buttonClassName, Dialog } from "@sidi/ui";
import { ApiError, storeApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import styles from "./OrderDetail.module.css";

/** The actions card on "Order tracking": pay, reorder, help, cancel. */
export function OrderActions({ order }: { order: OrderDetailDto }) {
  const router = useRouter();
  const cart = useCart();
  const [busy, setBusy] = useState<"reorder" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const awaitingPayment = order.status === "pending_payment" && Boolean(order.paymentReference);

  const reorder = async () => {
    setBusy("reorder");
    setError(null);
    try {
      const result = await storeApi.reorder(order.orderNumber);
      for (const line of result.lines) cart.add(line.product, { quantity: line.quantity, quiet: true });
      if (result.lines.length === 0) {
        setError("None of these items are in stock right now.");
        setBusy(null);
        return;
      }
      router.push("/cart");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "We couldn't add those items. Try again.");
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy("cancel");
    setError(null);
    try {
      await storeApi.cancelOrder(order.orderNumber);
      setConfirming(false);
      router.refresh();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "We couldn't cancel this order. Try again.");
      setConfirming(false);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={styles.card} aria-label="Order actions">
      <div className={styles.actions}>
        {awaitingPayment && (
          <Link
            href={`/checkout/callback?reference=${encodeURIComponent(order.paymentReference!)}`}
            prefetch={false}
            className={buttonClassName({ variant: "primary", fullWidth: true })}
          >
            Pay {formatNaira(order.total)}
          </Link>
        )}
        <Button variant="tonal" fullWidth onClick={() => void reorder()} disabled={busy !== null}>
          {busy === "reorder" ? "Adding to your cart…" : "Reorder these items"}
        </Button>
        {error && (
          <p className={styles.error} role="alert">
            <AlertCircle aria-hidden strokeWidth={2} />
            {error}
          </p>
        )}
        <Link href={`/help?order=${order.orderNumber}`} prefetch={false} className={styles.help}>
          Need help with this order?
        </Link>
        {order.canCancel ? (
          <button type="button" className={styles.cancel} onClick={() => setConfirming(true)}>
            Cancel this order
          </button>
        ) : (
          order.cancelNote && <p className={styles.cancelNote}>{order.cancelNote}</p>
        )}
      </div>

      {confirming && (
        <Dialog labelledBy="cancel-title" onClose={() => setConfirming(false)} width={440}>
          <div className={styles.confirm}>
            <h2 id="cancel-title" className="t-h3">
              Cancel order {order.orderNumber}?
            </h2>
            <p className={styles.confirmText}>
              {order.paid
                ? `We will refund ${formatNaira(order.total)} to how you paid. Refunds usually reach you in 3 to 5 working days.`
                : "Nothing has been paid yet, so there is nothing to refund."}
            </p>
            <div className={styles.confirmActions}>
              <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy === "cancel"}>
                Keep order
              </Button>
              <Button onClick={() => void cancel()} disabled={busy === "cancel"}>
                {busy === "cancel" ? "Cancelling…" : "Cancel order"}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  );
}
