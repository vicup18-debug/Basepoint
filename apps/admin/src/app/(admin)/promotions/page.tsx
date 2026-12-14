"use client";

import { useState } from "react";
import { MoreHorizontal, Plus } from "lucide-react";
import type { PromotionRow } from "@sidi/shared";
import { Button } from "@sidi/ui";
import { api } from "@/lib/api";
import { formatNaira } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Popover } from "@/components/Shell";
import { Card, ChipTabs, ErrorNote, Loading, PageHeader, Stat, Stats, StatusBadge } from "@/components/ui";
import table from "@/components/table.module.css";
import { PromotionDrawer } from "./PromotionDrawer";
import styles from "./promotions.module.css";

type Tab = "all" | "active" | "scheduled" | "expired";
const TONE = { active: "success", scheduled: "brand", expired: "neutral", paused: "warning" } as const;

/** "Admin: Promotions" and "Create promotion". */
export default function PromotionsPage() {
  const { isMain, session } = useAdmin();
  const [tab, setTab] = useState<Tab>("all");
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data, error: loadError, reload } = useLoad(() => api.promotions({}), "promotions");

  const update = async (row: PromotionRow, input: Parameters<typeof api.updatePromotion>[1]) => {
    setMenu(null);
    setError(null);
    try {
      await api.updatePromotion(row.id, input);
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work.");
    }
  };

  const rows =
    data?.rows.filter((row) => tab === "all" || row.status === tab || (tab === "expired" && row.status === "paused")) ??
    [];

  return (
    <>
      <PageHeader
        title="Promotions"
        subtitle="Promo codes shoppers enter at checkout, and the coupons shown on Home."
        actions={
          isMain && (
            <Button
              variant="brand"
              size="medium"
              icon={<Plus aria-hidden strokeWidth={2} />}
              onClick={() => setCreating(true)}
            >
              Create promotion
            </Button>
          )
        }
      />
      {data && (
        <Stats>
          <Stat label="Active codes" value={data.stats.active} />
          <Stat label="Scheduled" value={data.stats.scheduled} />
          <Stat label="Times used this month" value={data.stats.usedThisMonth.toLocaleString("en-NG")} />
          <Stat label="Discount given this month" value={formatNaira(data.stats.discountThisMonth)} />
        </Stats>
      )}
      {(loadError || error) && <ErrorNote>{loadError ?? error}</ErrorNote>}
      <Card flush>
        <div className={table.toolbar}>
          <ChipTabs
            label="Promotions"
            value={tab}
            onChange={setTab}
            options={[
              { value: "all", label: `All (${data?.counts.all ?? 0})` },
              { value: "active", label: `Active (${data?.counts.active ?? 0})` },
              { value: "scheduled", label: `Scheduled (${data?.counts.scheduled ?? 0})` },
              { value: "expired", label: `Expired (${data?.counts.expired ?? 0})` },
            ]}
          />
        </div>
        {!data ? (
          !loadError && <Loading />
        ) : (
          <table className={table.table}>
            <thead>
              <tr>
                <th style={{ width: 150 }}>Code</th>
                <th style={{ width: 150 }}>Discount</th>
                <th>Conditions</th>
                <th style={{ width: 110 }}>Branches</th>
                <th style={{ width: 150 }}>Used</th>
                <th style={{ width: 170 }}>Dates</th>
                <th style={{ width: 110 }}>Status</th>
                <th style={{ width: 24 }}>
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr className={table.empty}>
                  <td colSpan={8}>No promotions here.</td>
                </tr>
              )}
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>
                    <span className={styles.code}>{row.code}</span>
                  </td>
                  <td>
                    <span className={table.two}>
                      <span className={styles.plain}>{row.discountLabel}</span>
                      <span>{row.discountDetail}</span>
                    </span>
                  </td>
                  <td>
                    <span className={table.two}>
                      <span className={styles.plain}>{row.conditions}</span>
                      <span>{row.conditionsDetail}</span>
                    </span>
                  </td>
                  <td>{row.branchesLabel}</td>
                  <td>
                    <span className={table.two}>
                      <span className={styles.plain}>{row.usedLabel}</span>
                      <span>{row.usedDetail}</span>
                    </span>
                  </td>
                  <td>
                    <span className={table.two}>
                      <span className={styles.plain}>{row.datesLabel}</span>
                      <span>{row.datesYear}</span>
                    </span>
                  </td>
                  <td>
                    <StatusBadge label={row.statusLabel} tone={TONE[row.status]} />
                  </td>
                  <td>
                    {isMain && (
                      <Popover open={menu === row.id} onClose={() => setMenu(null)}>
                        <button
                          type="button"
                          className={table.more}
                          aria-label={`More for ${row.code}`}
                          aria-expanded={menu === row.id}
                          onClick={() => setMenu(menu === row.id ? null : row.id)}
                        >
                          <MoreHorizontal aria-hidden strokeWidth={2} />
                        </button>
                        {menu === row.id && (
                          <ul className={styles.menu} role="menu">
                            {row.status !== "expired" && (
                              <li>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => void update(row, { isActive: row.status === "paused" })}
                                >
                                  {row.status === "paused" ? "Turn back on" : "Pause"}
                                </button>
                              </li>
                            )}
                            <li>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void update(row, { showOnHome: true })}
                              >
                                Show in Coupons for you
                              </button>
                            </li>
                            <li>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void update(row, { showOnHome: false })}
                              >
                                Hide from Home
                              </button>
                            </li>
                            {row.status !== "expired" && (
                              <li>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => void update(row, { expiresAt: new Date().toISOString() })}
                                >
                                  End now
                                </button>
                              </li>
                            )}
                          </ul>
                        )}
                      </Popover>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {creating && (
        <PromotionDrawer
          branches={session.branches}
          onClose={() => setCreating(false)}
          onCreated={async () => {
            setCreating(false);
            await reload();
          }}
        />
      )}
    </>
  );
}
