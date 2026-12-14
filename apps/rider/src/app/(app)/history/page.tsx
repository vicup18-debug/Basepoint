"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, CircleCheck } from "lucide-react";
import { formatNaira, type RiderHistoryDto } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { TabBar } from "@/components/TabBar";
import { ErrorText, Loading, ui } from "@/components/ui";
import { api } from "@/lib/api";
import styles from "./history.module.css";

const RANGES = [
  { value: "today", label: "Today" },
  { value: "week", label: "This week" },
] as const;

/** "Rider: History": today's or this week's deliveries, and what was collected on delivery. */
export default function HistoryPage() {
  return (
    <Suspense fallback={<Loading />}>
      <History />
    </Suspense>
  );
}

function History() {
  const router = useRouter();
  const params = useSearchParams();
  const range = params.get("range") === "week" ? "week" : "today";
  const [history, setHistory] = useState<RiderHistoryDto | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .history(range)
      .then((next) => !cancelled && setHistory(next))
      .catch((caught) => !cancelled && setError(caught instanceof Error ? caught.message : "Couldn't load history."));
    return () => {
      cancelled = true;
    };
  }, [range]);

  const current = history?.range === range ? history : null;

  return (
    <main className={ui.screen}>
      <div className={styles.content}>
        <h1 className={styles.title}>History</h1>
        <div className={styles.tabs} role="tablist" aria-label="Period">
          {RANGES.map((option) => (
            <button
              key={option.value}
              type="button"
              role="tab"
              aria-selected={range === option.value}
              className={cx(styles.tab, range === option.value && styles.tabOn)}
              onClick={() => router.replace(option.value === "today" ? "/history" : "/history?range=week")}
            >
              {option.label}
            </button>
          ))}
        </div>
        <ErrorText>{error}</ErrorText>
        {!current ? (
          !error && <Loading />
        ) : (
          <>
            <section className={styles.summary} aria-label="Summary">
              <p>{current.dateLabel}</p>
              <div className={styles.figures}>
                <p>
                  <strong>{current.delivered}</strong>
                  <span>Delivered</span>
                </p>
                <p>
                  <strong>{current.averageLabel}</strong>
                  <span>Average</span>
                </p>
                <p>
                  <strong>{current.onDutyLabel}</strong>
                  <span>On duty</span>
                </p>
              </div>
            </section>
            {current.collected > 0 && (
              <div className={styles.collected}>
                <span className={styles.collectedIcon}>
                  <CircleCheck aria-hidden strokeWidth={2} />
                </span>
                <div>
                  <strong>{formatNaira(current.collected)} collected on delivery</strong>
                  <span>By transfer or POS, straight to Sidi &amp; Sons. Nothing to hand in.</span>
                </div>
              </div>
            )}
            <ul className={styles.list}>
              {current.rows.length === 0 && (
                <li className={styles.empty}>
                  {range === "today" ? "No deliveries yet today." : "No deliveries this week yet."}
                </li>
              )}
              {current.rows.map((row) => (
                <li key={row.orderNumber} className={styles.row}>
                  <span className={styles.tick}>
                    <Check aria-hidden strokeWidth={2.5} />
                  </span>
                  <span className={styles.rowText}>
                    <strong>{row.place}</strong>
                    <span>
                      {row.orderNumber}
                      {"  ·  "}
                      {row.time}
                    </span>
                  </span>
                  <span className={cx(styles.amount, row.collected && styles.amountCollected)}>{row.amountLabel}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <TabBar />
    </main>
  );
}
