"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Badge, Button } from "@sidi/ui";
import { api } from "@/lib/api";
import { formatNaira } from "@/lib/format";
import { PRODUCT_STATUS } from "@/lib/marketplace";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { ReasonModal } from "@/components/ReasonModal";
import { Card, ErrorNote, Loading, PageHeader, StatusBadge } from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "../review.module.css";

const RETURNS: Record<number, string> = { 24: "24 hours", 168: "7 days", 336: "14 days" };

/** One vendor product, as shoppers would see it, with the decision to make. */
export default function ReviewProductPage() {
  const { id } = useParams<{ id: string }>();
  const { isMain } = useAdmin();
  const { data, error, setData } = useLoad(() => api.reviewProduct(id), id);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!isMain) return <ErrorNote>Only the main admin can review vendor products.</ErrorNote>;
  if (error && !data) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading />;

  const status = PRODUCT_STATUS[data.status];
  const run = async (action: () => ReturnType<typeof api.reviewProduct>) => {
    setBusy(true);
    setProblem(null);
    try {
      setData(await action());
      setAsking(false);
    } catch (caught) {
      setProblem(caught instanceof Error ? caught.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        crumbs={[{ label: "Product review", href: "/product-review" }, { label: data.name }]}
        title={data.name}
        badge={<StatusBadge label={status.label} tone={status.tone} />}
        subtitle={
          data.isLive
            ? "On sale to shoppers now."
            : data.status === "approved"
              ? "Approved, but not visible to shoppers (hidden by the vendor, or the marketplace is closed)."
              : undefined
        }
        actions={
          <>
            {data.status === "pending_review" && (
              <>
                <Button variant="secondary" size="medium" disabled={busy} onClick={() => setAsking(true)}>
                  Send back
                </Button>
                <Button
                  variant="brand"
                  size="medium"
                  disabled={busy}
                  onClick={() => run(() => api.approveVendorProduct(id))}
                >
                  Approve
                </Button>
              </>
            )}
            {data.status === "approved" && (
              <Button variant="secondary" size="medium" disabled={busy} onClick={() => setAsking(true)}>
                Take down
              </Button>
            )}
          </>
        }
      />
      {problem && !asking && <ErrorNote>{problem}</ErrorNote>}
      {data.status === "rejected" && data.rejectionReason && <ErrorNote>Sent back: {data.rejectionReason}</ErrorNote>}

      <Card title="Photos">
        {data.photos.length === 0 ? (
          <p className={styles.muted}>No photos.</p>
        ) : (
          <div className={styles.photos}>
            {data.photos.map((photo) => (photo.url ? <img key={photo.id} src={photo.url} alt="" /> : null))}
          </div>
        )}
      </Card>

      <Card title="Details">
        <dl className={styles.facts}>
          <div>
            <dt>Shop</dt>
            <dd>
              {data.vendor ? (
                <Link className={styles.link} href={`/vendors/${data.vendor.id}`}>
                  {data.vendor.name}
                </Link>
              ) : (
                "Unknown"
              )}
            </dd>
          </div>
          <div>
            <dt>Category</dt>
            <dd>{data.categoryName ?? "Not set"}</dd>
          </div>
          <div>
            <dt>Brand</dt>
            <dd>{data.brand || "Not given"}</dd>
          </div>
          <div>
            <dt>Returns</dt>
            <dd>
              {data.returnWindowHours === null
                ? "No returns"
                : (RETURNS[data.returnWindowHours] ?? `${data.returnWindowHours} hours`)}
            </dd>
          </div>
          <div className={styles.wide}>
            <dt>Description</dt>
            <dd>{data.description || "Not given"}</dd>
          </div>
          {data.keyFeatures.length > 0 && (
            <div className={styles.wide}>
              <dt>Key features</dt>
              <dd>
                <ul className={styles.features}>
                  {data.keyFeatures.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
              </dd>
            </div>
          )}
        </dl>
      </Card>

      <Card title="Options" flush>
        <table className={table.table}>
          <thead>
            <tr>
              <th>Option</th>
              <th>SKU</th>
              <th style={{ width: 120 }}>Price</th>
              <th style={{ width: 120 }}>Was</th>
              <th style={{ width: 80 }}>Stock</th>
              <th style={{ width: 140 }} />
            </tr>
          </thead>
          <tbody>
            {data.variants.map((variant) => (
              <tr key={variant.id}>
                <td>{variant.variantName}</td>
                <td>{variant.sku}</td>
                <td>{formatNaira(variant.price)}</td>
                <td>{variant.compareAtPrice ? formatNaira(variant.compareAtPrice) : ""}</td>
                <td>{variant.stock}</td>
                <td>
                  {variant.isDefault && <Badge tone="brand">Default</Badge>}{" "}
                  {!variant.isActive && <Badge tone="neutral">Off sale</Badge>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {asking && (
        <ReasonModal
          title={data.status === "approved" ? "Take this product down" : "Send this product back"}
          description={
            data.status === "approved"
              ? "It leaves the store straight away. The vendor is emailed your reason and can fix it and submit it again."
              : "The vendor is emailed your reason and can fix it and submit it again."
          }
          label="What needs to change?"
          minLength={5}
          confirm={data.status === "approved" ? "Take down" : "Send back"}
          busy={busy}
          problem={problem}
          onClose={() => {
            setAsking(false);
            setProblem(null);
          }}
          onConfirm={(reason) => run(() => api.rejectVendorProduct(id, reason))}
        />
      )}
    </>
  );
}
