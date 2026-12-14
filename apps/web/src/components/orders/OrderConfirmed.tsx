import Link from "next/link";
import { Check } from "lucide-react";
import { DELIVERY_ETA_MINUTES, PICKUP_READY_MINUTES, formatNaira, type OrderDetailDto } from "@sidi/shared";
import { buttonClassName } from "@sidi/ui";
import { Tracker } from "./Tracker";
import styles from "./OrderConfirmed.module.css";

/** "Order confirmed": thank-you, the key details, the tracker, and where to go next. */
export function OrderConfirmed({ order }: { order: OrderDetailDto }) {
  const delivery = order.fulfillmentType === "delivery";
  const items = `${order.itemCount} ${order.itemCount === 1 ? "item" : "items"}, ${order.productCount} ${
    order.productCount === 1 ? "product" : "products"
  }`;
  return (
    <div className={styles.wrap}>
      <section className={styles.card} aria-labelledby="confirmed-title">
        <div className={styles.top}>
          <span className={styles.success}>
            <Check aria-hidden strokeWidth={2.5} />
          </span>
          <h1 id="confirmed-title" className={styles.title}>
            Thank you, {order.customerFirstName}. Your order is in.
          </h1>
          <p className={styles.text}>
            {delivery
              ? `Order ${order.orderNumber} should arrive in about ${DELIVERY_ETA_MINUTES.min} to ${DELIVERY_ETA_MINUTES.max} minutes.`
              : `Order ${order.orderNumber} will be ready for pickup in about ${PICKUP_READY_MINUTES} minutes.`}{" "}
            We will send updates by SMS, email and WhatsApp.
          </p>
        </div>

        <dl className={styles.details}>
          {delivery && order.deliveringTo && (
            <div>
              <dt>Delivering to</dt>
              <dd>{order.deliveringTo}</dd>
            </div>
          )}
          {!delivery && order.pickupBranch && (
            <div>
              <dt>Pickup from</dt>
              <dd>{order.pickupBranch.label}</dd>
            </div>
          )}
          <div>
            <dt>{order.paid ? "Paid" : "Payment"}</dt>
            <dd>
              {order.paid
                ? `${formatNaira(order.total)}${order.paidWith ? ` by ${order.paidWith}` : ""}`
                : /^Pay (on delivery|at pickup)$/.test(order.paymentLabel)
                  ? `${formatNaira(order.total)}, ${order.paymentLabel.toLowerCase()}`
                  : `${formatNaira(order.total)}, awaiting payment`}
            </dd>
          </div>
          <div>
            <dt>Items</dt>
            <dd>{items}</dd>
          </div>
        </dl>

        <Tracker steps={order.steps} />

        <div className={styles.actions}>
          <Link href="/" prefetch={false} className={buttonClassName({ variant: "tonal" })}>
            Continue shopping
          </Link>
          <Link
            href={`/orders/${order.orderNumber}`}
            prefetch={false}
            className={buttonClassName({ variant: "primary" })}
          >
            Track order
          </Link>
        </div>
      </section>
    </div>
  );
}
