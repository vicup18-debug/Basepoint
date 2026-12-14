"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Phone } from "lucide-react";
import { api } from "@/lib/api";
import { formatNaira, formatPhone } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";
import { Avatar, Card, ErrorNote, Loading, PageHeader, Stat, Stats, StatusBadge } from "@/components/ui";
import styles from "../customers.module.css";

/** "Admin: Customer detail" */
export default function CustomerDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: c, error } = useLoad(() => api.customer(id), id);
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!c) return <Loading />;
  return (
    <>
      <PageHeader crumbs={[{ label: "Customers", href: "/customers" }, { label: c.name }]} title="" />
      <Card className={styles.hero}>
        <div className={styles.heroRow}>
          <Avatar name={c.name} size={64} />
          <div className={styles.heroText}>
            <h1>{c.name}</h1>
            <p>{[formatPhone(c.phone), c.email, c.since].filter(Boolean).join("  ·  ")}</p>
          </div>
          {c.phone && (
            <a href={`tel:${c.phone}`} className={styles.call}>
              <Phone aria-hidden strokeWidth={2} />
              Call
            </a>
          )}
        </div>
      </Card>
      <Stats>
        <Stat label="Orders" value={c.stats.orders} />
        <Stat label="Total spent" value={formatNaira(c.stats.totalSpent)} />
        <Stat label="Average order" value={formatNaira(c.stats.averageOrder)} />
        <Stat label="Nearest branch" value={c.stats.nearestBranch ?? "–"} />
      </Stats>
      <div className={styles.columns}>
        <Card title="Order history" className={styles.grow}>
          <ul className={styles.history}>
            {c.orders.length === 0 && <li className={styles.fine}>No orders yet.</li>}
            {c.orders.map((order) => (
              <li key={order.id}>
                <span className={styles.orderText}>
                  <Link href={`/orders/${order.id}`}>{order.orderNumber}</Link>
                  <span>
                    {order.when} · {order.items} item{order.items === 1 ? "" : "s"}
                  </span>
                </span>
                <StatusBadge label={order.statusLabel} tone={order.statusTone} />
                <strong>{formatNaira(order.total)}</strong>
              </li>
            ))}
          </ul>
        </Card>
        <div className={styles.side}>
          <Card title="Addresses">
            <ul className={styles.addresses}>
              {c.addresses.length === 0 && <li className={styles.fine}>No saved addresses.</li>}
              {c.addresses.map((address) => (
                <li key={address.label + address.line}>
                  <strong>{address.label}</strong>
                  <span>{address.line}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Buys most often">
            <ul className={styles.often}>
              {c.buysMostOften.length === 0 && <li className={styles.fine}>Nothing yet.</li>}
              {c.buysMostOften.map((item) => (
                <li key={item.name}>
                  <span>{item.name}</span>
                  <small>
                    {item.times} time{item.times === 1 ? "" : "s"}
                  </small>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Contact preferences">
            <dl className={styles.prefs}>
              <div>
                <dt>Order updates</dt>
                <dd>{c.contact.orderUpdates}</dd>
              </div>
              <div>
                <dt>Receipts</dt>
                <dd>{c.contact.receipts}</dd>
              </div>
              <div>
                <dt>Deals and offers</dt>
                <dd>{c.contact.deals}</dd>
              </div>
            </dl>
          </Card>
        </div>
      </div>
    </>
  );
}
