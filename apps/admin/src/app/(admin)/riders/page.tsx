"use client";

import { useState } from "react";
import { MoreHorizontal, Plus, Truck } from "lucide-react";
import type { AdminRiderRow } from "@sidi/shared";
import { Button } from "@sidi/ui";
import { api } from "@/lib/api";
import { formatNaira, formatPhone } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Popover } from "@/components/Shell";
import {
  Avatar,
  Card,
  ChipTabs,
  ErrorNote,
  Loading,
  PageHeader,
  SelectChip,
  Stat,
  Stats,
  StatusBadge,
} from "@/components/ui";
import table from "@/components/table.module.css";
import { RiderDrawer } from "./RiderDrawer";
import styles from "./riders.module.css";

type Range = "today" | "7d" | "30d";

/**
 * "Admin: Riders" and "Add rider". Sidi and Sons has no riders of its own: every rider comes
 * from a dispatch company, booked by phone or WhatsApp and assigned on the order.
 */
export default function RidersPage() {
  const { branch, session } = useAdmin();
  const [company, setCompany] = useState("all");
  const [range, setRange] = useState<Range>("today");
  const [editing, setEditing] = useState<AdminRiderRow | "new" | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError, reload } = useLoad(() => api.riders(range, branch), `${range}:${branch}`);

  const toggleOffers = async (row: AdminRiderRow) => {
    setMenu(null);
    await api
      .updateRider(row.id, { canBeOffered: !row.canBeOffered })
      .catch((caught: Error) => setError(caught.message));
    await reload();
  };

  const all = data?.riders ?? [];
  const rows = company === "all" ? all : all.filter((row) => (row.provider ?? "") === company);
  const rangeWord = range === "today" ? "Today" : range === "7d" ? "7 days" : "30 days";
  const companies = (data?.providers ?? []).map((name) => ({
    name,
    riders: all.filter((row) => row.provider === name),
  }));

  return (
    <>
      <PageHeader
        title="Riders"
        subtitle="Riders from your dispatch companies. Book one by phone or WhatsApp, then assign them on the order."
        actions={
          <Button
            variant="brand"
            size="medium"
            icon={<Plus aria-hidden strokeWidth={2} />}
            onClick={() => setEditing("new")}
          >
            Add rider
          </Button>
        }
      />
      {data && (
        <Stats>
          <Stat label="Available" value={data.stats.available} tone="success" />
          <Stat label="On a delivery" value={data.stats.onDelivery} tone="warning" />
          <Stat label="Deliveries today" value={data.stats.deliveriesToday} />
          <Stat label="Rider fees today" value={formatNaira(data.stats.feesToday)} />
        </Stats>
      )}
      {(loadError || error) && <ErrorNote>{loadError ?? error}</ErrorNote>}
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      <div className={styles.columns}>
        <Card flush className={styles.grow}>
          <div className={table.toolbar}>
            <ChipTabs
              label="Dispatch company"
              value={company}
              onChange={setCompany}
              options={[
                { value: "all", label: `All (${all.length})` },
                ...companies.map((entry) => ({
                  value: entry.name,
                  label: `${entry.name} (${entry.riders.length})`,
                })),
              ]}
            />
            <SelectChip
              label="Period"
              value={range}
              onChange={setRange}
              options={[
                { value: "today", label: "Today" },
                { value: "7d", label: "Last 7 days" },
                { value: "30d", label: "Last 30 days" },
              ]}
            />
          </div>
          {!data ? (
            !loadError && <Loading />
          ) : (
            <table className={table.table}>
              <thead>
                <tr>
                  <th>Rider</th>
                  <th style={{ width: 150 }}>Status</th>
                  <th>Current order</th>
                  <th style={{ width: 80 }}>{rangeWord}</th>
                  <th style={{ width: 90 }}>Avg time</th>
                  <th style={{ width: 24 }}>
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr className={table.empty}>
                    <td colSpan={6}>No riders here yet. Add the riders your dispatch companies send you.</td>
                  </tr>
                )}
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span className={styles.rider}>
                        <Avatar name={row.name} />
                        <span className={table.two}>
                          <span>{row.name}</span>
                          <span>{[formatPhone(row.phone), row.provider].filter(Boolean).join(" · ")}</span>
                        </span>
                      </span>
                    </td>
                    <td>
                      <span className={styles.status}>
                        <StatusBadge
                          label={row.statusLabel}
                          tone={
                            row.status === "available"
                              ? "success"
                              : row.status === "on_delivery"
                                ? "warning"
                                : "neutral"
                          }
                        />
                        {row.inApp && <span className={styles.inApp}>In the rider app</span>}
                      </span>
                    </td>
                    <td>
                      {row.currentOrder && (
                        <span className={table.two}>
                          <span>{row.currentOrder.title}</span>
                          <span>{row.currentOrder.detail}</span>
                        </span>
                      )}
                    </td>
                    <td>{row.today}</td>
                    <td>{row.avgMinutes !== null ? `${row.avgMinutes} min` : ""}</td>
                    <td>
                      <Popover open={menu === row.id} onClose={() => setMenu(null)}>
                        <button
                          type="button"
                          className={table.more}
                          aria-label={`More for ${row.name}`}
                          aria-expanded={menu === row.id}
                          onClick={() => setMenu(menu === row.id ? null : row.id)}
                        >
                          <MoreHorizontal aria-hidden strokeWidth={2} />
                        </button>
                        {menu === row.id && (
                          <ul className={styles.menu} role="menu">
                            <li>
                              <button type="button" role="menuitem" onClick={() => (setMenu(null), setEditing(row))}>
                                Edit rider
                              </button>
                            </li>
                            <li>
                              <button type="button" role="menuitem" onClick={() => void toggleOffers(row)}>
                                {row.canBeOffered ? "Stop offering orders" : "Start offering orders"}
                              </button>
                            </li>
                            <li>
                              <a role="menuitem" href={`tel:${row.phone.replace(/\s/g, "")}`}>
                                Call {row.name.split(" ")[0]}
                              </a>
                            </li>
                          </ul>
                        )}
                      </Popover>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card title="Dispatch companies" className={styles.side}>
          <p className={styles.fine}>
            Riders are booked from these companies by phone or WhatsApp and paid per delivery. Each rider gets an SMS
            with the pickup and drop-off, and can update the delivery in the rider app. Customers see the same tracking.
          </p>
          <ul className={styles.tp}>
            {companies.map((entry) => {
              const today = entry.riders.reduce((sum, row) => sum + row.today, 0);
              const free = entry.riders.filter((row) => row.status === "available").length;
              return (
                <li key={entry.name}>
                  <button type="button" className={styles.tpCard} onClick={() => setCompany(entry.name)}>
                    <Truck aria-hidden strokeWidth={2} />
                    <span className={styles.tpText}>
                      <strong>{entry.name}</strong>
                      <span>
                        {entry.riders.length} {entry.riders.length === 1 ? "rider" : "riders"} · {free} available ·{" "}
                        {today} {rangeWord.toLowerCase() === "today" ? "today" : `in ${rangeWord.toLowerCase()}`}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <Button variant="tonal" size="medium" fullWidth onClick={() => setEditing("new")}>
            Add a rider
          </Button>
        </Card>
      </div>
      {editing && (
        <RiderDrawer
          rider={editing === "new" ? null : editing}
          providers={data?.providers ?? []}
          defaultProvider={company === "all" ? "" : company}
          branches={session.branches}
          onClose={() => setEditing(null)}
          onSaved={async (message) => {
            setEditing(null);
            setNotice(message);
            await reload();
          }}
        />
      )}
    </>
  );
}
