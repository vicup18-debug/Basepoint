"use client";

import { useState } from "react";
import Link from "next/link";
import { ButtonLink, cx } from "@sidi/ui";
import { api, type Moderation } from "@/lib/api";
import { formatNaira } from "@/lib/format";
import { useVendor } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Notice, PageHeader, ProductStatus } from "@/components/ui";
import styles from "./products.module.css";

const TABS: { id: Moderation | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "draft", label: "Drafts" },
  { id: "pending_review", label: "In review" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Need changes" },
];

/** "Products": everything the shop sells, by review status. */
export default function ProductsPage() {
  const { session, readOnly } = useVendor();
  const approvedShop = session.vendor.status === "approved";
  const [tab, setTab] = useState<Moderation | "all">("all");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const list = useLoad(
    () => api.products({ status: tab === "all" ? undefined : tab, q: search || undefined }),
    `${tab}|${search}`,
  );
  const counts = list.data?.counts;
  const total = counts ? counts.draft + counts.pending_review + counts.approved + counts.rejected : 0;

  return (
    <>
      <PageHeader
        title="Products"
        subtitle="Add what you sell. Each product is checked by our team before shoppers see it."
        actions={
          approvedShop && !readOnly ? (
            <ButtonLink href="/products/new" variant="brand" size="medium">
              Add a product
            </ButtonLink>
          ) : undefined
        }
      />
      {!approvedShop && (
        <Notice tone="info" title="You can add products once your shop is approved">
          Finish your shop setup and send it for review first.
        </Notice>
      )}
      <Card>
        <div className={styles.bar}>
          <div className={styles.tabs} role="tablist">
            {TABS.map(({ id, label }) => {
              const count = !counts ? null : id === "all" ? total : counts[id];
              return (
                <button
                  key={id}
                  role="tab"
                  aria-selected={tab === id}
                  className={cx(styles.tab, tab === id && styles.on)}
                  onClick={() => setTab(id)}
                >
                  {label}
                  {count !== null && <span className={styles.count}>{count}</span>}
                </button>
              );
            })}
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              setSearch(query.trim());
            }}
          >
            <input
              className={styles.search}
              type="search"
              placeholder="Search your products"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </form>
        </div>
        {list.error && <ErrorNote>{list.error}</ErrorNote>}
        {list.loading && !list.data ? (
          <Loading />
        ) : list.data && list.data.items.length === 0 ? (
          <p className={styles.empty}>
            {search || tab !== "all" ? "No products match." : "You haven't added any products yet."}
          </p>
        ) : (
          <ul className={styles.rows}>
            {list.data?.items.map((product) => (
              <li key={product.id}>
                <Link href={`/products/${product.id}`} className={styles.row}>
                  {product.photoUrl ? (
                    <img className={styles.thumb} src={product.photoUrl} alt="" />
                  ) : (
                    <span className={styles.thumb} aria-hidden />
                  )}
                  <span className={styles.name}>
                    <strong>{product.name}</strong>
                    <span>
                      {product.variantCount} {product.variantCount === 1 ? "option" : "options"} · {product.stock} in
                      stock
                    </span>
                    {product.status === "rejected" && product.rejectionReason && (
                      <span className={styles.reason}>{product.rejectionReason}</span>
                    )}
                  </span>
                  <span className={styles.price}>
                    {product.fromPrice !== null ? `From ${formatNaira(product.fromPrice)}` : ""}
                  </span>
                  <span className={styles.status}>
                    <ProductStatus status={product.status} />
                    {product.isLive && <span className={styles.live}>On sale</span>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
