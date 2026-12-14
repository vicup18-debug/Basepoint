"use client";

import { useState } from "react";
import { ChevronDown, Download } from "lucide-react";
import { Button } from "@sidi/ui";
import { api, downloadUrl, qs } from "@/lib/api";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Popover } from "@/components/Shell";
import { Card, ErrorNote, Loading, PageHeader, SelectChip } from "@/components/ui";
import styles from "./reports.module.css";

const REPORTS = [
  { kind: "sales-summary", title: "Sales summary", detail: "Daily sales, orders and average order value" },
  { kind: "orders", title: "All orders", detail: "Every order with items, payment and status" },
  { kind: "product-performance", title: "Product performance", detail: "Units sold and sales per product" },
  { kind: "promotions", title: "Promotions", detail: "Uses and discount given per code" },
  { kind: "refunds", title: "Refunds", detail: "Weight differences and unavailable items" },
  { kind: "rider-deliveries", title: "Rider deliveries", detail: "Deliveries and times per rider and partner" },
];

/** Today's date in Lagos as "2026-10-19". */
function lagosToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos" }).format(new Date());
}
function shift(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function presets(): { key: string; label: string; from: string; to: string }[] {
  const today = lagosToday();
  const [y, m] = today.split("-").map(Number) as [number, number];
  const pad = (n: number) => String(n).padStart(2, "0");
  const monthStart = `${y}-${pad(m)}-01`;
  const lastStart = m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`;
  return [
    { key: "last-month", label: "Last month", from: lastStart, to: shift(monthStart, -1) },
    { key: "this-month", label: "This month so far", from: monthStart, to: today },
    { key: "7d", label: "Last 7 days", from: shift(today, -6), to: today },
    { key: "30d", label: "Last 30 days", from: shift(today, -29), to: today },
    { key: "year", label: "This year", from: `${y}-01-01`, to: today },
  ];
}

/** "₦31.4m", "₦640k" */
function short(kobo: number): string {
  const naira = kobo / 100;
  if (naira >= 1_000_000) return `₦${(naira / 1_000_000).toFixed(1)}m`;
  if (naira >= 1_000) return `₦${Math.round(naira / 1_000)}k`;
  return `₦${Math.round(naira)}`;
}

/** "Admin: Reports" */
export default function ReportsPage() {
  const { branch, setBranch, session, isMain } = useAdmin();
  const [period, setPeriod] = useState(() => presets()[0]!);
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(period.from);
  const [to, setTo] = useState(period.to);
  const params = { from: period.from, to: period.to, branch };
  const { data, error } = useLoad(() => api.reports(params), JSON.stringify(params));
  const peak = Math.max(1, ...(data?.byCategory.map((c) => c.sales) ?? [1]));

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Sales and order reports for any period, ready to download."
        actions={
          <>
            <Popover open={open} onClose={() => setOpen(false)}>
              <button type="button" className={styles.period} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
                {data?.rangeLabel ?? period.label}
                <ChevronDown aria-hidden strokeWidth={2} />
              </button>
              {open && (
                <div className={styles.menu}>
                  {presets().map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      className={styles.preset}
                      onClick={() => {
                        setPeriod(p);
                        setFrom(p.from);
                        setTo(p.to);
                        setOpen(false);
                      }}
                    >
                      {p.label}
                    </button>
                  ))}
                  <div className={styles.custom}>
                    <label>
                      From
                      <input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} />
                    </label>
                    <label>
                      To
                      <input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} />
                    </label>
                    <Button
                      variant="tonal"
                      size="medium"
                      fullWidth
                      disabled={!from || !to || from > to}
                      onClick={() => {
                        setPeriod({ key: "custom", label: "Custom", from, to });
                        setOpen(false);
                      }}
                    >
                      Show this period
                    </Button>
                  </div>
                </div>
              )}
            </Popover>
            {isMain && (
              <SelectChip
                label="Branch"
                value={branch ?? ""}
                onChange={(next) => setBranch(next || null)}
                options={[
                  { value: "", label: "All branches" },
                  ...session.branches.map((b) => ({ value: b.id, label: b.name })),
                ]}
              />
            )}
          </>
        }
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {!data ? (
        !error && <Loading />
      ) : (
        <>
          <div className={styles.kpis}>
            {data.kpis.map((kpi) => (
              <div key={kpi.label} className={styles.kpi}>
                <span>{kpi.label}</span>
                <strong>{kpi.value}</strong>
                {kpi.note && <small className={styles[kpi.noteTone]}>{kpi.note}</small>}
              </div>
            ))}
          </div>
          <div className={styles.columns}>
            <Card title="Sales by category" className={styles.grow}>
              {data.byCategory.length === 0 && <p className={styles.fine}>No sales in this period.</p>}
              <ul className={styles.bars}>
                {data.byCategory.map((row) => (
                  <li key={row.name}>
                    <span className={styles.barName}>{row.name}</span>
                    <span className={styles.track}>
                      <span style={{ width: `${(row.sales / peak) * 100}%` }} />
                    </span>
                    <strong>{short(row.sales)}</strong>
                  </li>
                ))}
              </ul>
            </Card>
            <Card className={styles.side}>
              <div>
                <h2 className={styles.title}>Download a report</h2>
                <p className={styles.fine}>CSV files for the selected period and branches.</p>
              </div>
              <ul className={styles.downloads}>
                {REPORTS.map((report) => (
                  <li key={report.kind}>
                    <a href={downloadUrl(`/admin/reports/download/${report.kind}${qs(params)}`)}>
                      <span>
                        <strong>{report.title}</strong>
                        <small>{report.detail}</small>
                      </span>
                      <Download aria-hidden strokeWidth={2} />
                    </a>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </>
      )}
    </>
  );
}
