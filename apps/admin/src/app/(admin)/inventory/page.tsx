"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, Download } from "lucide-react";
import type { InventoryDto, InventoryRow, InventoryTab } from "@sidi/shared";
import { Badge, Button, buttonClassName, cx } from "@sidi/ui";
import { api, downloadUrl, qs } from "@/lib/api";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ChipTabs, ErrorNote, Loading, PageHeader, Stat, Stats, ToggleRow } from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "./inventory.module.css";

/** "Admin: Inventory" */
export default function InventoryPage() {
  const { branch, isMain } = useAdmin();
  const [tab, setTab] = useState<InventoryTab>("attention");
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const { data, error: loadError, reload, setData } = useLoad(() => api.inventory({ tab, branch }), `${tab}:${branch}`);

  const sync = async () => {
    setSyncing(true);
    setError(null);
    try {
      await api.syncNow();
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Sync failed.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle="Stock levels from your stock system, by branch. Set alert levels so nobody runs out by surprise."
        actions={
          <>
            <a
              href={downloadUrl(`/admin/inventory/report${qs({ branch })}`)}
              className={buttonClassName({ variant: "secondary", size: "medium" })}
            >
              <Download aria-hidden strokeWidth={2} />
              Download report
            </a>
            {isMain && (
              <Button variant="tonal" size="medium" onClick={sync} disabled={syncing}>
                {syncing ? "Syncing…" : "Sync now"}
              </Button>
            )}
          </>
        }
      />
      {data && (
        <Stats>
          <Stat
            label="Low stock"
            value={data.stats.low}
            tone="warning"
            surface="warning"
            onClick={() => setTab("low")}
            active={tab === "low"}
          />
          <Stat
            label="Out of stock"
            value={data.stats.out}
            tone="error"
            surface="error"
            onClick={() => setTab("out")}
            active={tab === "out"}
          />
          <Stat label="Last sync, all branches" value={data.stats.lastSync ?? "Not yet"} tone="success" />
          <Stat label="Products not matched" value={data.stats.unmatched} />
        </Stats>
      )}
      {(loadError || error) && <ErrorNote>{loadError ?? error}</ErrorNote>}
      {!data ? (
        !loadError && <Loading />
      ) : (
        <div className={styles.columns}>
          <Card flush className={styles.grow}>
            <div className={table.toolbar}>
              <ChipTabs
                label="Stock"
                value={tab}
                onChange={setTab}
                options={[
                  { value: "attention", label: `Needs attention (${data.counts.attention})` },
                  { value: "all", label: "All products" },
                  { value: "low", label: `Low stock (${data.counts.low})` },
                  { value: "out", label: `Out of stock (${data.counts.out})` },
                ]}
              />
            </div>
            <div className={styles.scroll}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th>Product</th>
                    {data.branches.map((b) => (
                      <th key={b.id} style={{ width: 72 }}>
                        {b.short}
                      </th>
                    ))}
                    <th style={{ width: 104 }}>Alert at</th>
                    <th style={{ width: 130 }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.length === 0 && (
                    <tr className={table.empty}>
                      <td colSpan={data.branches.length + 3}>
                        Nothing needs attention. Every product is above its alert level.
                      </td>
                    </tr>
                  )}
                  {data.rows.map((row) => (
                    <StockRow
                      key={row.variantId}
                      row={row}
                      data={data}
                      onSaved={(alertAt) =>
                        setData({
                          ...data,
                          rows: data.rows.map((r) => (r.variantId === row.variantId ? { ...r, alertAt } : r)),
                        })
                      }
                      onError={setError}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <div className={styles.side}>
            <AlertSettings data={data} canEdit={isMain} onError={setError} />
            <Card title="Sync activity">
              {data.sync.unmatched.length > 0 && (
                <div className={styles.unmatched}>
                  <AlertCircle aria-hidden strokeWidth={2} />
                  <div>
                    <strong>
                      {data.sync.unmatched.length} product{data.sync.unmatched.length === 1 ? "" : "s"} not matched
                    </strong>
                    <span>They are in the stock system but not on the website yet.</span>
                    {isMain && <Link href="/products?add=1">Review</Link>}
                  </div>
                </div>
              )}
              <ul className={styles.runs}>
                {data.sync.runs.length === 0 && <li className={styles.fine}>No syncs yet.</li>}
                {data.sync.runs.map((run, index) => (
                  <li key={`${run.time}-${index}`}>
                    <span>{run.time}</span>
                    <span>{run.text}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

function StockRow({
  row,
  data,
  onSaved,
  onError,
}: {
  row: InventoryRow;
  data: InventoryDto;
  onSaved: (alertAt: number) => void;
  onError: (message: string) => void;
}) {
  const [value, setValue] = useState(String(row.alertAt));
  useEffect(() => setValue(String(row.alertAt)), [row.alertAt]);
  const save = async () => {
    const next = Number(value);
    if (!Number.isInteger(next) || next < 0 || next === row.alertAt) return setValue(String(row.alertAt));
    try {
      await api.setAlertLevel(row.variantId, next);
      onSaved(next);
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "We couldn't save the alert level.");
      setValue(String(row.alertAt));
    }
  };
  return (
    <tr>
      <td>
        <span className={table.product}>
          {row.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- catalogue images come from the API host
            <img src={row.imageUrl} alt="" className={cx(table.thumb, styles.thumb)} />
          ) : (
            <span className={cx(table.thumb, styles.thumb)} />
          )}
          <span className={table.two}>
            <span className={styles.name}>{row.name}</span>
            <span>SKU {row.sku}</span>
          </span>
        </span>
      </td>
      {data.branches.map((b) => {
        const cell = row.branches.find((c) => c.branchId === b.id);
        return (
          <td key={b.id}>
            <span className={cx(styles.qty, cell && styles[cell.tone])}>{cell?.quantity ?? "–"}</span>
          </td>
        );
      })}
      <td>
        <label className={styles.alert}>
          <span className="visually-hidden">Alert when {row.name} is at</span>
          <input
            inputMode="numeric"
            value={value}
            onChange={(event) => setValue(event.target.value.replace(/\D/g, ""))}
            onBlur={() => void save()}
            onKeyDown={(event) => event.key === "Enter" && (event.target as HTMLInputElement).blur()}
          />
          <span>or less</span>
        </label>
      </td>
      <td>
        {row.statusLabel && <Badge tone={row.statusTone === "error" ? "error" : "warning"}>{row.statusLabel}</Badge>}
      </td>
    </tr>
  );
}

function AlertSettings({
  data,
  canEdit,
  onError,
}: {
  data: InventoryDto;
  canEdit: boolean;
  onError: (m: string) => void;
}) {
  const [alerts, setAlerts] = useState(data.alerts);
  const [level, setLevel] = useState(String(data.alerts.defaultLevel));
  const save = async (next: InventoryDto["alerts"]) => {
    setAlerts(next);
    try {
      await api.stockAlertSettings(next);
    } catch (caught) {
      onError(caught instanceof Error ? caught.message : "We couldn't save that.");
      setAlerts(alerts);
    }
  };
  return (
    <Card title="Low-stock alerts">
      <ToggleRow
        boxed={false}
        disabled={!canEdit}
        title="Email the branch manager"
        detail="When a product reaches its alert level."
        checked={alerts.email}
        onChange={(email) => void save({ ...alerts, email })}
      />
      <ToggleRow
        boxed={false}
        disabled={!canEdit}
        title="SMS the branch manager"
        detail="For products that run out completely."
        checked={alerts.sms}
        onChange={(sms) => void save({ ...alerts, sms })}
      />
      <ToggleRow
        boxed={false}
        disabled={!canEdit}
        title="Daily summary to head office"
        detail="Sent at 7am."
        checked={alerts.dailySummary}
        onChange={(dailySummary) => void save({ ...alerts, dailySummary })}
      />
      <label className={styles.level}>
        <span>Default alert level</span>
        <input
          inputMode="numeric"
          disabled={!canEdit}
          value={level}
          onChange={(event) => setLevel(event.target.value.replace(/\D/g, ""))}
          onBlur={() => {
            const n = Number(level);
            if (Number.isInteger(n) && n !== alerts.defaultLevel) void save({ ...alerts, defaultLevel: n });
          }}
        />
        <small>Used for new products. Change it per product in the table.</small>
      </label>
    </Card>
  );
}
