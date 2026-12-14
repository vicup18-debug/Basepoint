"use client";

import type { ReactNode } from "react";
import { AlertCircle, CircleCheck } from "lucide-react";
import { formatNaira } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { useCart } from "@/lib/cart";
import type { Quote } from "@/lib/useQuote";
import { couponLabel } from "../cart/CouponField";
import styles from "./Checkout.module.css";

/**
 * Right-hand "Order summary". Shows the server's quote when it's ready, so the
 * figures match what will be charged; falls back to the cart while it loads.
 */
export function OrderSummary({
  quote,
  loading,
  fulfillment,
  onEditCart,
  action,
  footnote,
}: {
  quote: Quote | null;
  loading: boolean;
  fulfillment: "delivery" | "pickup";
  onEditCart: () => void;
  action: ReactNode;
  footnote?: ReactNode;
}) {
  const cart = useCart();
  const unavailable = new Set(quote?.lines.filter((line) => !line.available).map((line) => line.variantId));
  const subtotal = quote?.subtotal ?? cart.totals.subtotal;
  const discount = quote ? quote.discount : cart.totals.discount;
  const coupon = quote ? quote.coupon : cart.coupon;
  const hasWeighed = cart.lines.some((line) => line.soldByWeight);

  return (
    <aside
      className={cx(styles.summary, loading && styles.updating)}
      aria-labelledby="summary-title"
      aria-busy={loading}
    >
      <div className={styles.summaryHead}>
        <h2 id="summary-title" className={styles.summaryTitle}>
          Order summary
        </h2>
        <button type="button" className={styles.textLink} onClick={onEditCart}>
          Edit cart
        </button>
      </div>

      <ul className={styles.lines}>
        {cart.lines.map((line) => {
          const priced = quote?.lines.find((item) => item.variantId === line.variantId);
          const lineTotal = priced?.lineTotal ?? line.unitPrice * line.quantity;
          const outOfStock = unavailable.has(line.variantId);
          return (
            <li key={line.variantId} className={styles.line}>
              {line.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- catalog images come from the API host
                <img className={styles.linePhoto} src={line.imageUrl} alt="" />
              ) : (
                <span className={styles.linePhoto} aria-hidden />
              )}
              <span className={styles.lineText}>
                <span className={styles.lineName}>{line.name}</span>
                <span className={cx(styles.lineQty, outOfStock && styles.lineUnavailable)}>
                  {outOfStock ? "Not enough in stock: remove or reduce" : `Qty ${line.quantity}`}
                </span>
              </span>
              <span className={styles.linePrice}>{formatNaira(lineTotal)}</span>
            </li>
          );
        })}
      </ul>

      <div className={styles.divider} />

      {coupon && discount > 0 && (
        <p className={styles.couponApplied}>
          <CircleCheck aria-hidden strokeWidth={2} />
          {couponLabel(coupon)}
        </p>
      )}
      {quote?.couponMessage && cart.coupon && (
        <p className={cx(styles.note, styles.noteError)} role="alert">
          <AlertCircle aria-hidden strokeWidth={2} />
          <span style={{ flex: 1 }}>
            {cart.coupon.code}: {quote.couponMessage}
          </span>
          <button type="button" className={styles.textLink} onClick={() => cart.setCoupon(null)}>
            Remove code
          </button>
        </p>
      )}

      <div className={styles.row}>
        <span>Subtotal</span>
        <strong>{formatNaira(subtotal)}</strong>
      </div>
      {coupon && discount > 0 && (
        <div className={styles.row}>
          <span>Coupon {coupon.code}</span>
          <strong className={styles.saving}>{formatNaira(-discount)}</strong>
        </div>
      )}
      <div className={styles.row}>
        {fulfillment === "pickup" ? (
          <>
            <span>Pickup</span>
            <strong>Free</strong>
          </>
        ) : quote?.distanceKm != null ? (
          <>
            <span>Delivery ({quote.distanceKm}km)</span>
            <strong>{formatNaira(quote.deliveryFee)}</strong>
          </>
        ) : (
          <>
            <span>Delivery</span>
            <strong className={styles.muted}>Choose an address</strong>
          </>
        )}
      </div>
      <div className={styles.divider} />
      <div className={styles.total}>
        <span>Total</span>
        <strong>{formatNaira(quote?.total ?? cart.totals.total)}</strong>
      </div>
      {hasWeighed && (
        <p className={styles.fine}>
          Items sold by weight are priced at packing. If they weigh less, we refund the difference.
        </p>
      )}
      {action}
      {footnote}
    </aside>
  );
}
