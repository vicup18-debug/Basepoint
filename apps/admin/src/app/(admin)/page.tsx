"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, Clock, Truck } from "lucide-react";
import type { DashboardDto, DashboardRange } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { api } from "@/lib/api";
import { formatNaira } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ChipTabs, ErrorNote, Loading, PageHeader } from "@/components/ui";
import styles from "./dashboard.module.css";

const RANGES: { value: DashboardRange; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
];

const BAR_MAX = 150;

/** "Admin: Dashboard" */
export default function DashboardPage() {
  const { branch } = useAdmin();
  const [range, setRange] = useState<DashboardRange>("today");
  const { data, error } = useLoad(() => api.dashboard(range, branch), `${range}:${branch}`);

  return (
    <>
      <PageHeader
        title={data?.greeting ?? "Dashboard"}
        subtitle={data?.subtitle}
        actions={<ChipTabs label="Period" value={range} options={RANGES} onChange={setRange} />}
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {!data ? !error && <Loading /> : <Dashboard data={data} />}
    </>
  );
}

function Dashboard({ data }: { data: DashboardDto }) {
  const peak = Math.max(1, ...data.sales.map((day) => day.value));
  return (
    <>
      <div className={styles.kpis}>
        {data.kpis.map((kpi) => (
          <div key={kpi.label} className={styles.kpi}>
            <span className={styles.kpiLabel}>{kpi.label}</span>
            <strong className={styles.kpiValue}>{kpi.value}</strong>
            {kpi.note && <span className={cx(styles.kpiNote, styles[kpi.noteTone])}>{kpi.note}</span>}
          </div>
        ))}
      </div>

      <div className={styles.row}>
        <Card
          title={data.salesTitle}
          aside={<span className={styles.total}>{data.salesTotalLabel}</span>}
          className={styles.grow}
        >
          <div className={styles.bars} role="img" aria-label={`${data.salesTitle}: ${data.salesTotalLabel}`}>
            {data.sales.map((day) => (
              <div key={day.label} className={cx(styles.barCol, day.current && styles.barCurrent)}>
                <span className={styles.barValue}>{day.valueLabel}</span>
                <span className={styles.bar} style={{ height: `${Math.max(4, (day.value / peak) * BAR_MAX)}px` }} />
                <span className={styles.barLabel}>{day.label}</span>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Orders right now" className={styles.side360}>
          <ul className={styles.tracks}>
            {data.ordersNow.map((row) => (
              <li key={row.label}>
                <div className={styles.trackTop}>
                  <span>{row.label}</span>
                  <strong>{row.count}</strong>
                </div>
                <div className={styles.track}>
                  <span
                    className={cx(styles.fill, styles[`fill_${row.tone}`])}
                    style={{ width: `${Math.min(96, row.count * 4.8)}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <div className={styles.row}>
        <Card title="Branches today" className={styles.grow}>
          <table className={styles.branches}>
            <thead>
              <tr>
                <th>Branch</th>
                <th>Orders</th>
                <th>Sales</th>
                <th>Avg fulfilment</th>
              </tr>
            </thead>
            <tbody>
              {data.branches.map((row) => (
                <tr key={row.name}>
                  <td className={styles.branchName}>{row.name}</td>
                  <td>{row.orders}</td>
                  <td>{formatNaira(row.sales)}</td>
                  <td className={row.slow ? styles.warning : undefined}>
                    {row.avgFulfilmentMinutes !== null ? `${row.avgFulfilmentMinutes} min` : "–"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="Top sellers today" className={styles.side320}>
          {data.topSellers.length === 0 && <p className={styles.quiet}>No sales yet.</p>}
          <ol className={styles.sellers}>
            {data.topSellers.map((item, index) => (
              <li key={item.name}>
                <span className={cx(styles.rank, index === 0 && styles.rankFirst)}>{index + 1}</span>
                <span className={styles.sellerName}>{item.name}</span>
                <span className={styles.sold}>{item.soldLabel}</span>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Needs attention" className={styles.side300}>
          {data.attention.length === 0 && <p className={styles.quiet}>All clear.</p>}
          <ul className={styles.attention}>
            {data.attention.map((item) => {
              const Icon = item.kind === "stock" ? AlertCircle : item.kind === "waiting" ? Clock : Truck;
              const text = (
                <>
                  <strong>{item.title}</strong>
                  <span>{item.detail}</span>
                </>
              );
              return (
                <li key={item.title}>
                  <Icon aria-hidden strokeWidth={2} className={item.kind === "stock" ? styles.error : styles.warning} />
                  {item.href ? (
                    <Link href={item.href} className={styles.attentionText}>
                      {text}
                    </Link>
                  ) : (
                    <span className={styles.attentionText}>{text}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
    </>
  );
}
