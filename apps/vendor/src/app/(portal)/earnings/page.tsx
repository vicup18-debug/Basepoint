"use client";

import { useState } from "react";
import { Badge, Button, type BadgeTone } from "@sidi/ui";
import { api, type PayoutDto } from "@/lib/api";
import { formatNaira, shortDate } from "@/lib/format";
import { useVendor } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, Notice, PageHeader } from "@/components/ui";
import styles from "./earnings.module.css";

const PAYOUT: Record<PayoutDto["status"], { label: string; tone: BadgeTone }> = {
  processing: { label: "On its way", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  failed: { label: "Didn't go through", tone: "error" },
  reversed: { label: "Returned by the bank", tone: "error" },
};

/** "Earnings": what the shop has earned, what it can withdraw, and what has been paid. */
export default function EarningsPage() {
  const { isOwner, readOnly } = useVendor();
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState(1);
  const earnings = useLoad(() => api.earnings(), `e-${version}`);
  const payouts = useLoad(() => api.payouts(), `p-${version}`);
  const entries = useLoad(() => api.earningsEntries(page), `n-${page}-${version}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PayoutDto["status"] | null>(null);
  const data = earnings.data;

  const withdraw = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const done = await api.withdraw();
      setResult(done.status);
      setVersion((current) => current + 1);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't start that payout. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (earnings.error && !data) return <ErrorNote>{earnings.error}</ErrorNote>;
  if (!data) return <Loading />;
  const pages = entries.data ? Math.max(1, Math.ceil(entries.data.total / entries.data.pageSize)) : 1;

  return (
    <>
      <PageHeader
        title="Earnings"
        subtitle="Your sales, less Base Point's commission. Delivery fees go to the dispatch company."
      />

      <dl className={styles.balances}>
        <div className={styles.balance}>
          <dt>Available to withdraw</dt>
          <dd>{formatNaira(data.balances.available)}</dd>
        </div>
        <div className={styles.balance}>
          <dt>Waiting for the return window</dt>
          <dd>{formatNaira(data.balances.pending)}</dd>
          <p>Released {data.returnWindowDays} days after each delivery.</p>
        </div>
        <div className={styles.balance}>
          <dt>Withdrawn so far</dt>
          <dd>{formatNaira(data.balances.paidOut)}</dd>
        </div>
      </dl>

      {result === "processing" && (
        <Notice tone="success" title="Your payout is on its way">
          It usually reaches your bank within minutes.
        </Notice>
      )}
      {result === "paid" && <Notice tone="success" title="Your payout has been sent" />}
      {(result === "failed" || result === "reversed") && (
        <Notice tone="error" title="The payout didn't go through">
          Your money is back in your available balance. We'll look into it: try again later.
        </Notice>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}

      <Card title="Withdraw">
        <div className={styles.withdraw}>
          <div>
            {data.bankAccount ? (
              <p>
                Money goes to {data.bankAccount.bankName}, {data.bankAccount.accountName}, ending{" "}
                {data.bankAccount.accountLast4}.
              </p>
            ) : (
              <p>Add a payout account in Shop setup first.</p>
            )}
            {!data.canWithdraw && data.blockedReason && <p className={styles.muted}>{data.blockedReason}</p>}
            {!isOwner && <p className={styles.muted}>Only the shop owner can withdraw.</p>}
          </div>
          <Button variant="brand" disabled={busy || !data.canWithdraw || !isOwner || readOnly} onClick={withdraw}>
            {busy ? "Sending…" : `Withdraw ${formatNaira(data.balances.available)}`}
          </Button>
        </div>
      </Card>

      <Card title="Payouts">
        {payouts.data && payouts.data.items.length === 0 ? (
          <p className={styles.muted}>No payouts yet.</p>
        ) : (
          <ul className={styles.rows}>
            {payouts.data?.items.map((payout) => (
              <li key={payout.id} className={styles.row}>
                <span className={styles.who}>
                  <strong>{formatNaira(payout.amount)}</strong>
                  <span>
                    {payout.bank} · {shortDate(payout.requestedAt)}
                  </span>
                </span>
                <span />
                <Badge tone={PAYOUT[payout.status].tone}>{PAYOUT[payout.status].label}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Every movement of your money">
        {entries.data && entries.data.items.length === 0 ? (
          <p className={styles.muted}>Nothing yet. Your first delivered order will appear here.</p>
        ) : (
          <ul className={styles.rows}>
            {entries.data?.items.map((entry) => (
              <li key={entry.id} className={styles.row}>
                <span className={styles.who}>
                  <strong>{entry.label}</strong>
                  <span>
                    {entry.order ? `${entry.order} · ` : ""}
                    {entry.bucket === "pending" ? "Waiting" : "Available"} · {shortDate(entry.at)}
                  </span>
                </span>
                <span />
                <span className={entry.amount >= 0 ? styles.plus : styles.minus}>
                  {entry.amount >= 0 ? "+" : "−"} {formatNaira(Math.abs(entry.amount))}
                </span>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <div className={styles.pager}>
            <Button
              variant="ghost"
              size="medium"
              disabled={page <= 1}
              onClick={() => setPage((current) => current - 1)}
            >
              Newer
            </Button>
            <span className={styles.muted}>
              Page {page} of {pages}
            </span>
            <Button
              variant="ghost"
              size="medium"
              disabled={page >= pages}
              onClick={() => setPage((current) => current + 1)}
            >
              Older
            </Button>
          </div>
        )}
      </Card>
    </>
  );
}
