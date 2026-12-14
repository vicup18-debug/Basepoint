"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, CircleCheck, Clock, LoaderCircle } from "lucide-react";
import { formatNaira, type PaymentStatusDto } from "@sidi/shared";
import { Button, buttonClassName, cx } from "@sidi/ui";
import { ApiError, storeApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { useCheckout } from "@/lib/checkout";
import styles from "./Checkout.module.css";

/** Bank transfers can take a minute to land: keep checking for this long. */
const POLL_EVERY_MS = 5_000;
const POLL_FOR_MS = 3 * 60_000;

/**
 * Not in the Figma file. Confirms the payment with the API (which asks Paystack),
 * then shows paid, still waiting, or not completed with "Try again".
 */
export function PaymentResult() {
  const router = useRouter();
  const params = useSearchParams();
  const cart = useCart();
  const checkout = useCheckout();
  const reference =
    params.get("reference") ?? params.get("trxref") ?? (checkout.ready ? checkout.pendingPayment?.reference : null);
  const [status, setStatus] = useState<PaymentStatusDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const started = useRef(Date.now());

  const check = useCallback(async () => {
    if (!reference) return;
    try {
      setStatus(await storeApi.payment(reference));
      setError(null);
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 404
          ? "We couldn't find this payment."
          : "We couldn't check your payment. Please try again.",
      );
    }
  }, [reference]);

  useEffect(() => {
    void check();
  }, [check]);

  // Still waiting on the bank: check again every few seconds for a while.
  useEffect(() => {
    if (status?.outcome !== "pending" || Date.now() - started.current > POLL_FOR_MS) return;
    const timer = window.setTimeout(() => void check(), POLL_EVERY_MS);
    return () => window.clearTimeout(timer);
  }, [status, check]);

  // Paid: the basket has been bought.
  const { clear } = cart;
  const { reset } = checkout;
  const paid = status?.outcome === "paid";
  const cleared = useRef(false);
  useEffect(() => {
    if (paid && cart.ready && checkout.ready && !cleared.current) {
      cleared.current = true;
      clear();
      reset();
      // "Order confirmed" lives in the shop layout; the reference lets guests see it too.
      if (reference) router.replace(`/order-confirmed?reference=${encodeURIComponent(reference)}`);
    }
  }, [paid, cart.ready, checkout.ready, clear, reset, reference, router]);

  const retry = async () => {
    if (!status) return;
    setBusy(true);
    setError(null);
    try {
      const next = await storeApi.retryPayment(status.reference);
      checkout.rememberPayment({ reference: next.paymentReference, orderNumber: status.orderNumber });
      window.location.assign(next.paymentUrl);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "We couldn't open the payment page. Please try again.");
      setBusy(false);
      void check();
    }
  };

  const changeOrder = () => {
    checkout.update({ pendingPayment: null });
    router.push("/checkout/review");
  };

  if (!reference && checkout.ready) {
    return (
      <Panel tone="error" icon={<AlertCircle aria-hidden strokeWidth={2} />} title="No payment to check">
        <p>Your basket is still saved.</p>
        <div className={styles.doneActions}>
          <Link href="/" className={buttonClassName({ variant: "primary", size: "medium" })}>
            Back to shop
          </Link>
        </div>
      </Panel>
    );
  }

  if (!status) {
    return (
      <Panel
        tone={error ? "error" : "brand"}
        icon={
          error ? (
            <AlertCircle aria-hidden strokeWidth={2} />
          ) : (
            <LoaderCircle aria-hidden strokeWidth={2} className={styles.spin} />
          )
        }
        title={error ? "Something went wrong" : "Confirming your payment…"}
      >
        {error ? (
          <>
            <p>{error}</p>
            <div className={styles.doneActions}>
              <Button size="medium" onClick={() => void check()}>
                Check again
              </Button>
            </div>
          </>
        ) : (
          <p>This takes a few seconds. Please don't close this page.</p>
        )}
      </Panel>
    );
  }

  const order = <span className={styles.nowrap}>{status.orderNumber}</span>;
  const trackLink = (variant: "primary" | "secondary") => (
    <Link href={`/orders/${status.orderNumber}`} className={buttonClassName({ variant, size: "medium" })}>
      Track order
    </Link>
  );

  if (status.outcome === "paid") {
    return (
      <Panel tone="success" icon={<CircleCheck aria-hidden strokeWidth={2} />} title="Payment received">
        <p>Order {order} is confirmed. We'll text you as it's packed and on its way.</p>
        <div className={styles.doneActions}>
          {trackLink("primary")}
          <Link href="/" className={buttonClassName({ variant: "secondary", size: "medium" })}>
            Keep shopping
          </Link>
        </div>
      </Panel>
    );
  }

  if (status.outcome === "pending") {
    return (
      <Panel tone="warning" icon={<Clock aria-hidden strokeWidth={2} />} title="Waiting for your bank">
        <p>
          We'll confirm order {order} as soon as your payment of {formatNaira(status.total)} comes through. This usually
          takes a minute or two.
        </p>
        {error && <ErrorNote message={error} />}
        <div className={styles.doneActions}>
          <Button size="medium" onClick={() => void check()}>
            Check again
          </Button>
          {trackLink("secondary")}
        </div>
      </Panel>
    );
  }

  return (
    <Panel tone="error" icon={<AlertCircle aria-hidden strokeWidth={2} />} title="Payment not completed">
      <p>
        {status.canRetry ? (
          <>We haven't received payment for order {order}. Your order and basket are saved, so you can try again.</>
        ) : (
          <>Order {order} can no longer be paid. Please place a new order.</>
        )}
      </p>
      {error && <ErrorNote message={error} />}
      <div className={styles.doneActions}>
        {status.canRetry ? (
          <>
            <Button size="medium" onClick={() => void retry()} disabled={busy}>
              {busy ? "Opening secure payment…" : `Try again, ${formatNaira(status.total)}`}
            </Button>
            <Button size="medium" variant="secondary" onClick={changeOrder} disabled={busy}>
              Change my order
            </Button>
          </>
        ) : (
          <Button size="medium" onClick={changeOrder}>
            Back to checkout
          </Button>
        )}
      </div>
    </Panel>
  );
}

function Panel({
  tone,
  icon,
  title,
  children,
}: {
  tone: "brand" | "success" | "warning" | "error";
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.done} style={{ gridColumn: "1 / -1" }} aria-live="polite">
      <span className={cx(styles.doneIcon, styles[`doneIcon_${tone}`])}>{icon}</span>
      <h1 className="t-h3">{title}</h1>
      <div className={cx(styles.doneBody, "t-body-md")}>{children}</div>
    </div>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p className={cx(styles.note, styles.noteError)} role="alert">
      <AlertCircle aria-hidden strokeWidth={2} />
      {message}
    </p>
  );
}
