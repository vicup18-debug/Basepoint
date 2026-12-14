"use client";

import Link from "next/link";
import { ButtonLink } from "@sidi/ui";
import { api } from "@/lib/api";
import { useVendor } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, Notice, PageHeader } from "@/components/ui";
import styles from "./home.module.css";

/** Where the shop stands and what to do next. */
export default function HomePage() {
  const { session } = useVendor();
  const { vendor, onboarding } = session;
  const approved = vendor.status === "approved";
  const waiting = useLoad(
    () => (approved ? api.orders({ status: "awaiting_vendor" }) : Promise.resolve(null)),
    `waiting-${vendor.status}`,
  );
  const products = useLoad(() => (approved ? api.products({}) : Promise.resolve(null)), `counts-${vendor.status}`);

  return (
    <>
      <PageHeader title={`Welcome, ${session.user.fullName.split(" ")[0]}`} subtitle={vendor.name} />

      {vendor.status === "applied" && (
        <Notice
          tone="info"
          title="Finish setting up your shop"
          action={
            <ButtonLink href="/setup" variant="brand" size="medium">
              Continue setup
            </ButtonLink>
          }
        >
          Add your business details, documents and payout account, then send it to us for review.
        </Notice>
      )}
      {vendor.status === "under_review" && (
        <Notice tone="warning" title="We're reviewing your shop">
          You'll get an email as soon as there's a decision. You can still add documents if we ask for more.
        </Notice>
      )}
      {vendor.status === "rejected" && (
        <Notice
          tone="error"
          title="Your application needs changes"
          action={
            <ButtonLink href="/setup" variant="brand" size="medium">
              Fix and resubmit
            </ButtonLink>
          }
        >
          {vendor.statusReason ?? "Please check your details and documents."}
        </Notice>
      )}
      {approved && waiting.data && waiting.data.counts.awaiting_vendor > 0 && (
        <Notice
          tone="warning"
          title={`${waiting.data.counts.awaiting_vendor} new ${waiting.data.counts.awaiting_vendor === 1 ? "order is" : "orders are"} waiting for you`}
          action={
            <ButtonLink href="/orders" variant="brand" size="medium">
              Open orders
            </ButtonLink>
          }
        >
          Accept them soon: a shop that doesn't answer in time loses the order.
        </Notice>
      )}
      {approved && (
        <Notice tone="success" title="Your shop is approved">
          Add products and send them for review. Shoppers see a product once it is approved and the marketplace is open.
        </Notice>
      )}

      {(vendor.status === "applied" || vendor.status === "rejected") && (
        <Card
          title="Before you can submit"
          description={onboarding.missing.length ? undefined : "Everything is in place."}
        >
          {onboarding.missing.length > 0 ? (
            <ul className={styles.todo}>
              {onboarding.missing.map((item) => (
                <li key={item}>
                  <span aria-hidden className={styles.dot} />
                  <Link href="/setup">{item}</Link>
                </li>
              ))}
            </ul>
          ) : (
            <ButtonLink href="/setup" variant="brand" size="medium">
              Review and submit
            </ButtonLink>
          )}
        </Card>
      )}

      {approved && (
        <Card
          title="Your products"
          aside={
            <ButtonLink href="/products/new" variant="brand" size="medium">
              Add a product
            </ButtonLink>
          }
        >
          {products.data ? (
            <dl className={styles.stats}>
              <div>
                <dt>Drafts</dt>
                <dd>{products.data.counts.draft}</dd>
              </div>
              <div>
                <dt>In review</dt>
                <dd>{products.data.counts.pending_review}</dd>
              </div>
              <div>
                <dt>Approved</dt>
                <dd>{products.data.counts.approved}</dd>
              </div>
              <div>
                <dt>Need changes</dt>
                <dd>{products.data.counts.rejected}</dd>
              </div>
            </dl>
          ) : (
            <p>Loading…</p>
          )}
        </Card>
      )}
    </>
  );
}
