"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { ago, formatNaira } from "@/lib/format";
import { PAYOUT_STATUS, type PayoutStatus } from "@/lib/marketplace";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ChipTabs, ErrorNote, Loading, PageHeader, Pagination, StatusBadge } from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "./payouts.module.css";

type Tab = PayoutStatus | "all";
const TABS: { value: Tab; label: string }[] = [
  { value: "all", label: "All" },
  { value: "processing", label: "On its way" },
  { value: "paid", label: "Paid" },
  { value: "failed", label: "Failed" },
  { value: "reversed", label: "Returned" },
];

/** "Vendor payouts": what the shops are owed, and every transfer sent to them. */
export default function PayoutsPage() {
  const { isMain } = useAdmin();
  const [tab, setTab] = useState<Tab>("all");
  const [page, setPage] = useState(1);
  const { data, error, loading } = useLoad(
    () => api.payouts({ status: tab === "all" ? null : tab, page }),
    `${tab}|${page}|${isMain}`,
  );

  if (!isMain) return <ErrorNote>Only the main admin can see vendor payouts.</ErrorNote>;
  const owed = data?.liabilities;

  return (
    <>
      <PageHeader
        title="Vendor payouts"
        subtitle="Keep enough in your Paystack balance to cover what the shops can withdraw, plus Paystack's transfer fees."
      />
      {owed && (
        <dl className={styles.stats}>
          <div className={styles.stat}>
            <dt>Shops can withdraw now</dt>
            <dd>{formatNaira(owed.owedAvailable)}</dd>
            <p>Make sure your Paystack balance covers this.</p>
          </div>
          <div className={styles.stat}>
            <dt>Held for return windows</dt>
            <dd>{formatNaira(owed.owedPending)}</dd>
            <p>Becomes withdrawable as returns close.</p>
          </div>
          <div className={styles.stat}>
            <dt>On its way to shops</dt>
            <dd>{formatNaira(owed.onItsWay)}</dd>
            <p>
              {owed.onItsWayCount} {owed.onItsWayCount === 1 ? "transfer" : "transfers"} waiting for Paystack.
            </p>
          </div>
        </dl>
      )}
      <Card flush>
        <div className={table.toolbar}>
          <ChipTabs
            label="Payout status"
            value={tab}
            options={TABS}
            onChange={(value) => {
              setTab(value);
              setPage(1);
            }}
          />
        </div>
        {error && <ErrorNote>{error}</ErrorNote>}
        {!data ? (
          loading && <Loading />
        ) : (
          <>
            <table className={table.table}>
              <thead>
                <tr>
                  <th>Shop</th>
                  <th style={{ width: 140 }}>Amount</th>
                  <th>Sent to</th>
                  <th style={{ width: 170 }}>Status</th>
                  <th style={{ width: 110 }}>Requested</th>
                </tr>
              </thead>
              <tbody>
                {data.items.length === 0 && (
                  <tr className={table.empty}>
                    <td colSpan={5}>No payouts yet.</td>
                  </tr>
                )}
                {data.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link className={styles.link} href={`/vendors/${row.vendorId}`}>
                        {row.shop}
                      </Link>
                    </td>
                    <td>{formatNaira(row.amount)}</td>
                    <td>{row.bank}</td>
                    <td>
                      <span className={styles.stack}>
                        <StatusBadge label={PAYOUT_STATUS[row.status].label} tone={PAYOUT_STATUS[row.status].tone} />
                        {row.failureReason && <span className={styles.bad}>{row.failureReason}</span>}
                      </span>
                    </td>
                    <td>{ago(row.requestedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination
              page={data.page}
              pageCount={Math.max(1, Math.ceil(data.total / data.pageSize))}
              total={data.total}
              pageSize={data.pageSize}
              noun="payouts"
              onPage={setPage}
            />
          </>
        )}
      </Card>
    </>
  );
}
