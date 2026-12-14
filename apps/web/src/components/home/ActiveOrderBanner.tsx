import Link from "next/link";
import { Truck } from "lucide-react";
import type { ActiveOrderDto } from "@sidi/shared";
import { buttonClassName } from "@sidi/ui";
import styles from "./Home.module.css";

/** Blue banner on Home while an order is in progress, with the six-step tracker as segments. */
export function ActiveOrderBanner({ order }: { order: ActiveOrderDto }) {
  return (
    <section className={styles.order} aria-labelledby="active-order">
      <span className={styles.orderIcon}>
        <Truck aria-hidden strokeWidth={2} />
      </span>
      <div className={styles.orderText}>
        <h2 id="active-order" className={styles.orderHeadline}>
          {order.headline}
        </h2>
        <p className={styles.orderDetail}>{order.detail}</p>
        <ol className={styles.progress} aria-label={`Step ${order.currentStep + 1} of ${order.totalSteps}`}>
          {Array.from({ length: order.totalSteps }, (_, step) => (
            <li key={step} className={step <= order.currentStep ? styles.done : undefined} />
          ))}
        </ol>
      </div>
      <Link
        prefetch={false}
        href={`/orders/${order.orderNumber}`}
        className={buttonClassName({ variant: "secondary", size: "medium", className: styles.trackButton })}
      >
        Track order
      </Link>
    </section>
  );
}
