"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { ago, formatNaira } from "@/lib/format";
import { PRODUCT_STATUS, type Moderation } from "@/lib/marketplace";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ChipTabs, ErrorNote, Loading, PageHeader, Pagination, StatusBadge } from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "./review.module.css";

type Tab = Moderation | "all";
const TABS: { value: Tab; label: string }[] = [
  { value: "pending_review", label: "Waiting for review" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "all", label: "All" },
];

/** "Product review": what vendors have added, oldest waiting first. */
export default function ProductReviewPage() {
  const { isMain } = useAdmin();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("pending_review");
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const { data, error, loading } = useLoad(
    () => api.reviewQueue({ status: tab === "all" ? null : tab, q: search || null, page }),
    `${tab}|${search}|${page}|${isMain}`,
  );

  if (!isMain) return <ErrorNote>Only the main admin can review vendor products.</ErrorNote>;
  const counts = data?.counts;
  const total = !counts
    ? 0
    : tab === "all"
      ? counts.draft + counts.pending_review + counts.approved + counts.rejected
      : counts[tab];
  const waiting = counts?.pending_review ?? 0;

  return (
    <>
      <PageHeader
        title="Product review"
        subtitle={
          counts
            ? waiting === 0
              ? "Nothing is waiting for review."
              : `${waiting} ${waiting === 1 ? "product is" : "products are"} waiting for review, oldest first.`
            : "What vendors have added to the store."
        }
      />
      <Card flush>
        <div className={table.toolbar}>
          <ChipTabs
            label="Review status"
            value={tab}
            options={TABS}
            onChange={(value) => {
              setTab(value);
              setPage(1);
            }}
          />
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(query.trim());
              setPage(1);
            }}
          >
            <input
              className={styles.search}
              type="search"
              placeholder="Search by product name"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search products"
            />
          </form>
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!data ? (
          loading && <Loading />
        ) : (
          <>
            <table className={table.table}>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Shop</th>
                  <th style={{ width: 130 }}>From</th>
                  <th style={{ width: 80 }}>Stock</th>
                  <th style={{ width: 160 }}>Status</th>
                  <th style={{ width: 110 }}>Updated</th>
                </tr>
              </thead>
              <tbody>
                {data.items.length === 0 && (
                  <tr className={table.empty}>
                    <td colSpan={6}>
                      {tab === "pending_review" && !search ? "Nothing is waiting for review." : "No products match."}
                    </td>
                  </tr>
                )}
                {data.items.map((item) => (
                  <tr key={item.id} className={styles.row} onClick={() => router.push(`/product-review/${item.id}`)}>
                    <td>
                      <span className={styles.product}>
                        {item.photoUrl ? (
                          <img className={styles.thumb} src={item.photoUrl} alt="" />
                        ) : (
                          <span className={styles.thumb} aria-hidden />
                        )}
                        <span className={styles.names}>
                          <strong>{item.name}</strong>
                          <span>
                            {item.variantCount} {item.variantCount === 1 ? "option" : "options"}
                          </span>
                          {item.status === "rejected" && item.rejectionReason && (
                            <span className={styles.reason}>{item.rejectionReason}</span>
                          )}
                        </span>
                      </span>
                    </td>
                    <td>{item.vendor?.name}</td>
                    <td>{item.fromPrice !== null ? formatNaira(item.fromPrice) : ""}</td>
                    <td>{item.stock}</td>
                    <td>
                      <StatusBadge label={PRODUCT_STATUS[item.status].label} tone={PRODUCT_STATUS[item.status].tone} />
                    </td>
                    <td>{ago(item.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination
              page={data.page}
              pageCount={Math.max(1, Math.ceil(total / data.pageSize))}
              total={total}
              pageSize={data.pageSize}
              noun="products"
              onPage={setPage}
            />
          </>
        )}
      </Card>
    </>
  );
}
