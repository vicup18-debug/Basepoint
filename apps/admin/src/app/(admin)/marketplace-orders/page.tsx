"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { ago, formatNaira } from "@/lib/format";
import { SUB_ORDER_STATUS } from "@/lib/marketplace";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ChipTabs, ErrorNote, Loading, PageHeader, StatusBadge } from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "./parcels.module.css";

type Tab = "packed" | "with_courier" | "awaiting_vendor" | "accepted" | "delivered" | "cancelled";
const TABS: { value: Tab; label: string }[] = [
  { value: "packed", label: "Ready for pickup" },
  { value: "with_courier", label: "On the way" },
  { value: "awaiting_vendor", label: "Waiting for the shop" },
  { value: "accepted", label: "Being packed" },
  { value: "delivered", label: "Delivered" },
  { value: "cancelled", label: "Cancelled" },
];

/** "Marketplace orders": each shop's parcel, for the dispatch companies to collect and deliver. */
export default function MarketplaceOrdersPage() {
  const { isMain } = useAdmin();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("packed");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, loading } = useLoad(
    () => api.parcels({ status: tab, q: search || null }),
    `${tab}|${search}|${isMain}`,
  );

  if (!isMain) return <ErrorNote>Only the main admin can manage marketplace orders.</ErrorNote>;
  const ready = data?.counts.packed ?? 0;

  return (
    <>
      <PageHeader
        title="Marketplace orders"
        subtitle={
          data
            ? ready === 0
              ? "No parcels are waiting to be collected."
              : `${ready} ${ready === 1 ? "parcel is" : "parcels are"} ready for the dispatch company to collect.`
            : "Parcels from the shops, to collect and deliver."
        }
      />
      <Card flush>
        <div className={table.toolbar}>
          <ChipTabs label="Parcel status" value={tab} options={TABS} onChange={setTab} />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(query.trim());
            }}
          >
            <input
              className={styles.search}
              type="search"
              placeholder="Search by order number"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search"
            />
          </form>
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!data ? (
          loading && <Loading />
        ) : (
          <table className={table.table}>
            <thead>
              <tr>
                <th>Parcel</th>
                <th>Shop</th>
                <th>Items</th>
                <th style={{ width: 120 }}>Value</th>
                <th style={{ width: 190 }}>Status</th>
                <th style={{ width: 110 }}>Placed</th>
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 && (
                <tr className={table.empty}>
                  <td colSpan={6}>Nothing here.</td>
                </tr>
              )}
              {data.items.map((row) => (
                <tr key={row.id} className={styles.row} onClick={() => router.push(`/marketplace-orders/${row.id}`)}>
                  <td>
                    <span className={styles.stack}>
                      <strong>{row.number}</strong>
                      <span>for {row.buyerFirstName}</span>
                    </span>
                  </td>
                  <td>{row.shop}</td>
                  <td>
                    <span className={styles.stack}>
                      <span>{row.firstItem}</span>
                      <span>{row.itemCount} in all</span>
                    </span>
                  </td>
                  <td>{formatNaira(row.subtotal)}</td>
                  <td>
                    <StatusBadge label={SUB_ORDER_STATUS[row.status].label} tone={SUB_ORDER_STATUS[row.status].tone} />
                  </td>
                  <td>{ago(row.placedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </>
  );
}
