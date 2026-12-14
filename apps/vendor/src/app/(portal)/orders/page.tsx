"use client";

import { useState } from "react";
import Link from "next/link";
import { Badge, cx } from "@sidi/ui";
import { api } from "@/lib/api";
import { ORDER_BADGE } from "@/lib/orderStatus";
import { formatNaira, plural, shortDate, timeLeft } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, PageHeader } from "@/components/ui";
import styles from "./orders.module.css";

type Tab = "awaiting_vendor" | "accepted" | "packed" | "with_courier" | "delivered" | "cancelled";
const TABS: { id: Tab; label: string }[] = [
  { id: "awaiting_vendor", label: "New" },
  { id: "accepted", label: "To pack" },
  { id: "packed", label: "Ready for pickup" },
  { id: "with_courier", label: "On the way" },
  { id: "delivered", label: "Delivered" },
  { id: "cancelled", label: "Cancelled" },
];
/** "Orders": each customer order is split by shop, and this shows the shop's own part. */
export default function OrdersPage() {
  const [tab, setTab] = useState<Tab>("awaiting_vendor");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const list = useLoad(() => api.orders({ status: tab, q: search || undefined }), `${tab}|${search}`);
  const counts = list.data?.counts;

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle="Accept new orders quickly: a shop that doesn't answer in time loses the order."
      />
      <Card>
        <div className={styles.bar}>
          <div className={styles.tabs} role="tablist">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                role="tab"
                aria-selected={tab === id}
                className={cx(styles.tab, tab === id && styles.on)}
                onClick={() => setTab(id)}
              >
                {label}
                {counts && <span className={styles.count}>{counts[id]}</span>}
              </button>
            ))}
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(query.trim());
            }}
          >
            <input
              type="search"
              placeholder="Search by order number"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </form>
        </div>
        {list.error && <ErrorNote>{list.error}</ErrorNote>}
        {list.loading && !list.data ? (
          <Loading />
        ) : list.data && list.data.items.length === 0 ? (
          <p className={styles.empty}>{tab === "awaiting_vendor" ? "No new orders right now." : "Nothing here."}</p>
        ) : (
          <ul className={styles.rows}>
            {list.data?.items.map((order) => {
              const left = order.status === "awaiting_vendor" ? timeLeft(order.acceptBy) : null;
              return (
                <li key={order.id}>
                  <Link href={`/orders/${order.id}`} className={styles.row}>
                    <span className={styles.who}>
                      <strong>{order.number}</strong>
                      <span>
                        {order.buyerFirstName} · {shortDate(order.placedAt)}
                      </span>
                    </span>
                    <span className={styles.who}>
                      <span>{order.firstItem}</span>
                      <span>{plural(order.itemCount, "item")}</span>
                    </span>
                    <span className={styles.who}>
                      <span className={styles.money}>{formatNaira(order.net)}</span>
                      <span>you earn</span>
                    </span>
                    <span className={styles.who}>
                      <Badge tone={ORDER_BADGE[order.status].tone}>{ORDER_BADGE[order.status].label}</Badge>
                      {left && <span className={left === "overdue" ? styles.late : styles.soon}>{left}</span>}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
