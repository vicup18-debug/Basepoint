"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { Button } from "@sidi/ui";
import { api } from "@/lib/api";
import { formatNaira, formatPhone, longDate } from "@/lib/format";
import { SUB_ORDER_STATUS, type ParcelDetailDto } from "@/lib/marketplace";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, PageHeader, StatusBadge } from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "../parcels.module.css";

/** One shop's parcel: where to collect it, where to take it, and the two dispatch steps. */
export default function ParcelPage() {
  const { id } = useParams<{ id: string }>();
  const { isMain } = useAdmin();
  const { data, error, setData } = useLoad(() => api.parcel(id), id);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!isMain) return <ErrorNote>Only the main admin can manage marketplace orders.</ErrorNote>;
  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading />;

  const run = async (action: () => Promise<ParcelDetailDto>) => {
    setBusy(true);
    setProblem(null);
    try {
      setData(await action());
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const status = SUB_ORDER_STATUS[data.status];
  const when = (iso: string | null) => (iso ? longDate(new Date(iso)) : null);

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Marketplace orders", href: "/marketplace-orders" }, { label: data.number }]}
        title={data.number}
        badge={<StatusBadge label={status.label} tone={status.tone} />}
        subtitle={`Part of order ${data.orderNumber}`}
        actions={
          <>
            {data.status === "packed" && (
              <Button variant="brand" size="medium" disabled={busy} onClick={() => run(() => api.parcelPickedUp(id))}>
                Mark as collected
              </Button>
            )}
            {data.status === "with_courier" && (
              <Button variant="brand" size="medium" disabled={busy} onClick={() => run(() => api.parcelDelivered(id))}>
                Mark as delivered
              </Button>
            )}
          </>
        }
      />
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {data.status === "delivered" && data.releaseAt && (
        <p>The shop is paid on {when(data.releaseAt)}, after the return window.</p>
      )}

      <div className={styles.cols}>
        <Card title="Collect from">
          <div className={styles.place}>
            <strong>{data.shop.name}</strong>
            <span>{data.shop.addressLine ?? "No pickup address given"}</span>
            <span>{data.shop.city}</span>
            <span>{formatPhone(data.shop.phone)}</span>
          </div>
        </Card>
        <Card title="Deliver to">
          {data.delivery ? (
            <div className={styles.place}>
              <strong>{data.delivery.name}</strong>
              <span>
                {[data.delivery.line1, data.delivery.line2, data.delivery.area, data.delivery.city, data.delivery.state]
                  .filter(Boolean)
                  .join(", ")}
              </span>
              {data.delivery.landmark && <span>Near {data.delivery.landmark}</span>}
              <span>{formatPhone(data.delivery.phone)}</span>
            </div>
          ) : (
            <p>No delivery address.</p>
          )}
        </Card>
      </div>

      <Card title="In the parcel" flush>
        <table className={table.table}>
          <thead>
            <tr>
              <th>Item</th>
              <th style={{ width: 80 }}>Qty</th>
              <th style={{ width: 130 }}>Price</th>
              <th style={{ width: 130 }}>Total</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr key={item.id}>
                <td>
                  {item.name} <span>({item.option})</span>
                </td>
                <td>{item.quantity}</td>
                <td>{formatNaira(item.unitPrice)}</td>
                <td>{formatNaira(item.lineTotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card title="Money">
        <dl className={styles.sums}>
          <dt>Items</dt>
          <dd>{formatNaira(data.money.subtotal)}</dd>
          <dt>Commission kept by Base Point</dt>
          <dd>{formatNaira(data.money.commission)}</dd>
          <dt>Owed to the shop</dt>
          <dd>{formatNaira(data.money.net)}</dd>
          <dt>Delivery fee (pays the dispatch company)</dt>
          <dd>{formatNaira(data.money.deliveryFee)}</dd>
        </dl>
      </Card>

      <Card title="Progress">
        <ul className={styles.timeline}>
          <li>
            <span>Placed</span>
            <span>{when(data.placedAt)}</span>
          </li>
          {data.acceptedAt && (
            <li>
              <span>Accepted by the shop</span>
              <span>{when(data.acceptedAt)}</span>
            </li>
          )}
          {data.packedAt && (
            <li>
              <span>Ready for pickup</span>
              <span>{when(data.packedAt)}</span>
            </li>
          )}
          {data.handedOverAt && (
            <li>
              <span>Collected</span>
              <span>{when(data.handedOverAt)}</span>
            </li>
          )}
          {data.deliveredAt && (
            <li>
              <span>Delivered</span>
              <span>{when(data.deliveredAt)}</span>
            </li>
          )}
          {data.cancelReason && (
            <li>
              <span>Cancelled</span>
              <span>{data.cancelReason.replaceAll("_", " ")}</span>
            </li>
          )}
        </ul>
      </Card>
    </>
  );
}
