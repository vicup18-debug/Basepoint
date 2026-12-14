import type { AdminOrderDetailDto } from "@sidi/shared";
import { formatPhone } from "@/lib/format";
import styles from "./order.module.css";

/** "Print packing slip": only shows when printing. */
export function PackingSlip({ order }: { order: AdminOrderDetailDto }) {
  return (
    <section className={styles.slip} aria-hidden>
      <header className={styles.slipHead}>
        <div>
          <p className={styles.slipBrand}>Sidi &amp; Sons Supermarket · {order.branchName} branch</p>
          <h1>{order.orderNumber}</h1>
          <p>{order.subtitle}</p>
        </div>
        <div className={styles.slipFor}>
          <strong>{order.customer.name}</strong>
          <span>{formatPhone(order.customer.phone)}</span>
          {order.delivery && <span>{order.delivery.address}</span>}
          {order.pickup && <span>Pickup at {order.pickup.branch}</span>}
          {order.delivery?.note && <span>{order.delivery.note}</span>}
        </div>
      </header>
      <table>
        <thead>
          <tr>
            <th>✓</th>
            <th>Item</th>
            <th>Where</th>
            <th>Qty</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item) => (
            <tr key={item.id}>
              <td>{item.unavailable ? "–" : "☐"}</td>
              <td>
                {item.name}
                {item.unavailable && " (unavailable)"}
              </td>
              <td>{item.detail}</td>
              <td>{item.soldByWeight ? `${item.actualKg ?? item.orderedKg ?? ""} kg` : item.quantity}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className={styles.slipFoot}>
        Packed by: ____________________ Bags: ______{" "}
        {order.payment.stateLabel === "Due on delivery" && " · Collect payment on delivery"}
      </p>
    </section>
  );
}
