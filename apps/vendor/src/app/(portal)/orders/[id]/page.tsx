"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { Badge, Button } from "@sidi/ui";
import { api, type OrderDetailDto } from "@/lib/api";
import { formatNaira, shortDate, timeLeft } from "@/lib/format";
import { useVendor } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Notice, PageHeader, TextArea } from "@/components/ui";
import { ORDER_BADGE } from "@/lib/orderStatus";
import styles from "../orders.module.css";

/** One order, as the shop sees it: what to pack, what it earns, and the next step. */
export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { readOnly, session } = useVendor();
  const loaded = useLoad(() => api.order(id), id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const order = loaded.data;
  const locked = readOnly || session.vendor.status !== "approved";

  const act = async (run: () => Promise<OrderDetailDto>) => {
    setBusy(true);
    setError(null);
    try {
      loaded.setData(await run());
      setDeclining(false);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (loaded.error && !order) return <ErrorNote>{loaded.error}</ErrorNote>;
  if (!order) return <Loading />;
  const badge = ORDER_BADGE[order.status];
  const left = order.status === "awaiting_vendor" ? timeLeft(order.acceptBy) : null;
  const canDecline = order.status === "awaiting_vendor" || order.status === "accepted";

  return (
    <>
      <PageHeader
        title={order.number}
        back={{ label: "Orders", href: "/orders" }}
        subtitle={`${order.buyerFirstName} · ${shortDate(order.placedAt)}`}
        badge={<Badge tone={badge.tone}>{badge.label}</Badge>}
        actions={
          <>
            {order.status === "awaiting_vendor" && (
              <Button
                variant="brand"
                size="medium"
                disabled={busy || locked}
                onClick={() => act(() => api.acceptOrder(id))}
              >
                Accept order
              </Button>
            )}
            {order.status === "accepted" && (
              <Button
                variant="brand"
                size="medium"
                disabled={busy || locked}
                onClick={() => act(() => api.packOrder(id))}
              >
                Ready for pickup
              </Button>
            )}
            {canDecline && (
              <Button
                variant="secondary"
                size="medium"
                disabled={busy || locked}
                onClick={() => setDeclining((open) => !open)}
              >
                {declining ? "Keep this order" : "Can't fill it"}
              </Button>
            )}
          </>
        }
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {order.status === "awaiting_vendor" && (
        <Notice
          tone={left === "overdue" ? "error" : "warning"}
          title={left === "overdue" ? "This order is overdue" : `Accept this order: ${left}`}
        >
          If you don't accept in time, the order is cancelled and the customer is refunded.
        </Notice>
      )}
      {order.status === "accepted" && (
        <Notice tone="info" title="Pack it, then tell us it's ready">
          The dispatch company collects it from your pickup address. Keep it ready with the order number {order.number}{" "}
          on it.
        </Notice>
      )}
      {order.status === "packed" && (
        <Notice tone="info" title="Waiting for the dispatch company to collect it">
          Hand the parcel over with the order number {order.number}.
        </Notice>
      )}
      {order.status === "cancelled" && (
        <Notice tone="error" title="This order was cancelled">
          {order.cancelReason === "vendor_declined"
            ? "You declined it."
            : order.cancelReason === "vendor_no_response"
              ? "It wasn't accepted in time."
              : "The order was cancelled."}{" "}
          The customer was refunded and your stock was put back.
        </Notice>
      )}
      {declining && (
        <Card title="Can't fill this order?">
          <div className={styles.decline}>
            <p className={styles.muted}>
              The customer is refunded this part of their order and your stock goes back on the shelf.
            </p>
            <TextArea label="Tell us why" rows={2} value={reason} onChange={(event) => setReason(event.target.value)} />
            <div>
              <Button
                variant="brand"
                size="medium"
                disabled={busy || reason.trim().length < 5}
                onClick={() => act(() => api.declineOrder(id, reason.trim()))}
              >
                Decline order
              </Button>
            </div>
          </div>
        </Card>
      )}

      <Card title="What to pack">
        <ul className={styles.items}>
          {order.items.map((item) => (
            <li key={item.id} className={styles.item}>
              {item.imageUrl ? (
                <img className={styles.thumb} src={item.imageUrl} alt="" />
              ) : (
                <span className={styles.thumb} aria-hidden />
              )}
              <span className={styles.who}>
                <strong>{item.name}</strong>
                <span>
                  {item.option} · {formatNaira(item.unitPrice)} each
                </span>
              </span>
              <span className={styles.money}>
                {item.quantity} × = {formatNaira(item.lineTotal)}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="What you earn" description="You're paid after the customer's return window closes.">
        <dl className={styles.sums}>
          <dt>Items</dt>
          <dd>{formatNaira(order.money.subtotal)}</dd>
          <dt>Base Point commission ({order.money.commissionRateBps / 100}%)</dt>
          <dd>− {formatNaira(order.money.commission)}</dd>
          <dt className={styles.total}>You earn</dt>
          <dd className={styles.total}>{formatNaira(order.money.net)}</dd>
        </dl>
        <p className={styles.muted}>
          The delivery fee ({formatNaira(order.money.deliveryFee)}) pays the dispatch company, so it isn't part of your
          earnings.
        </p>
        {order.releaseAt && <p className={styles.muted}>Payment is released on {shortDate(order.releaseAt)}.</p>}
      </Card>

      <Card title="Progress">
        <ul className={styles.timeline}>
          <li>
            <span>Order placed</span>
            <span>{shortDate(order.placedAt)}</span>
          </li>
          {order.acceptedAt && (
            <li>
              <span>You accepted it</span>
              <span>{shortDate(order.acceptedAt)}</span>
            </li>
          )}
          {order.packedAt && (
            <li>
              <span>Ready for pickup</span>
              <span>{shortDate(order.packedAt)}</span>
            </li>
          )}
          {order.handedOverAt && (
            <li>
              <span>Collected by the dispatch company</span>
              <span>{shortDate(order.handedOverAt)}</span>
            </li>
          )}
          {order.deliveredAt && (
            <li>
              <span>Delivered</span>
              <span>{shortDate(order.deliveredAt)}</span>
            </li>
          )}
          {order.cancelledAt && (
            <li>
              <span>Cancelled</span>
              <span>{shortDate(order.cancelledAt)}</span>
            </li>
          )}
        </ul>
      </Card>
    </>
  );
}
