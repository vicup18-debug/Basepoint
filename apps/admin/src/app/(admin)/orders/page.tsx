"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Download, MoreHorizontal, Store, Truck } from "lucide-react";
import type { AdminOrderListDto, AdminOrderTab } from "@sidi/shared";
import { buttonClassName, cx } from "@sidi/ui";
import { api, downloadUrl, qs } from "@/lib/api";
import { formatNaira, formatPhone } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Popover } from "@/components/Shell";
import {
  Card,
  ChipTabs,
  ErrorNote,
  Loading,
  PageHeader,
  Pagination,
  SelectChip,
  Stat,
  Stats,
  StatusBadge,
} from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "./orders.module.css";

type TypeFilter = "all" | "delivery" | "pickup";
type Range = "today" | "7d" | "30d" | "all";
const PAGE_SIZE = 20;

/** "Admin: Orders" */
export default function OrdersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Orders />
    </Suspense>
  );
}

function Orders() {
  const { branch } = useAdmin();
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<AdminOrderTab>((params.get("tab") as AdminOrderTab) ?? "all");
  const [type, setType] = useState<TypeFilter>("all");
  const [range, setRange] = useState<Range>("today");
  const [page, setPage] = useState(1);
  const query = { tab, branch, type: type === "all" ? null : type, range, page };
  const { data, error } = useLoad(() => api.orders(query), JSON.stringify(query));

  const choose = (next: AdminOrderTab) => {
    setTab(next);
    setPage(1);
    router.replace(next === "all" ? "/orders" : `/orders?tab=${next}`, { scroll: false });
  };

  return (
    <>
      <PageHeader
        title="Orders"
        subtitle={data ? `${data.dateLabel}  ·  ${data.scopeLabel}` : " "}
        actions={
          <a
            href={downloadUrl(`/admin/orders/export${qs({ ...query, page: null })}`)}
            className={buttonClassName({ variant: "tonal", size: "medium" })}
          >
            <Download aria-hidden strokeWidth={2} />
            Export
          </a>
        }
      />
      {data && (
        <Stats>
          <Stat
            label="New orders"
            value={data.stats.newOrders}
            tone="brand"
            active={data.stats.newOrders > 0}
            onClick={() => choose("new")}
          />
          <Stat label="Being prepared" value={data.stats.preparing} onClick={() => choose("preparing")} />
          <Stat label="Ready to hand over" value={data.stats.ready} onClick={() => choose("ready")} />
          <Stat label="Out for delivery" value={data.stats.out} tone="warning" onClick={() => choose("out")} />
          <Stat
            label="Completed today"
            value={data.stats.completedToday}
            tone="success"
            onClick={() => choose("completed")}
          />
        </Stats>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      <Card flush>
        <div className={table.toolbar}>
          <ChipTabs
            label="Status"
            value={tab}
            onChange={choose}
            options={(
              [
                ["all", "All"],
                ["new", "New"],
                ["preparing", "Preparing"],
                ["ready", "Ready"],
                ["out", "Out for delivery"],
                ["completed", "Completed"],
                ["cancelled", "Cancelled"],
              ] as const
            ).map(([value, label]) => ({ value, label: data ? `${label} (${data.counts[value]})` : label }))}
          />
          <div className={table.filters}>
            <SelectChip
              label="Delivery or pickup"
              value={type}
              onChange={(value) => {
                setType(value);
                setPage(1);
              }}
              options={[
                { value: "all", label: "Delivery and pickup" },
                { value: "delivery", label: "Delivery" },
                { value: "pickup", label: "Pickup" },
              ]}
            />
            <SelectChip
              label="Period"
              value={range}
              onChange={(value) => {
                setRange(value);
                setPage(1);
              }}
              options={[
                { value: "today", label: "Today" },
                { value: "7d", label: "Last 7 days" },
                { value: "30d", label: "Last 30 days" },
                { value: "all", label: "All time" },
              ]}
            />
          </div>
        </div>
        {!data ? (
          !error && <Loading />
        ) : (
          <>
            <OrdersTable data={data} />
            <Pagination
              page={data.page}
              pageCount={data.pageCount}
              total={data.total}
              pageSize={PAGE_SIZE}
              noun="orders"
              onPage={setPage}
            />
          </>
        )}
      </Card>
    </>
  );
}

function OrdersTable({ data }: { data: AdminOrderListDto }) {
  const [menu, setMenu] = useState<string | null>(null);
  return (
    <table className={table.table}>
      <thead>
        <tr>
          <th style={{ width: 90 }}>Order</th>
          <th>Customer</th>
          <th style={{ width: 110 }}>Branch</th>
          <th style={{ width: 50 }}>Items</th>
          <th style={{ width: 100 }}>Total</th>
          <th style={{ width: 120 }}>Payment</th>
          <th style={{ width: 100 }}>Type</th>
          <th style={{ width: 150 }}>Status</th>
          <th style={{ width: 90 }}>Placed</th>
          <th style={{ width: 24 }}>
            <span className="visually-hidden">Actions</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {data.rows.length === 0 && (
          <tr className={table.empty}>
            <td colSpan={10}>No orders here for this period.</td>
          </tr>
        )}
        {data.rows.map((row) => (
          <tr key={row.id} className={cx(row.statusLabel === "New" && table.highlight)}>
            <td>
              <Link href={`/orders/${row.id}`} className={table.link}>
                {row.orderNumber}
              </Link>
            </td>
            <td>
              <span className={table.two}>
                <span>{row.customerName}</span>
                <span>{formatPhone(row.customerPhone)}</span>
              </span>
            </td>
            <td className={table.nowrap}>{row.branchName}</td>
            <td>{row.itemCount}</td>
            <td className={table.strong}>{formatNaira(row.total)}</td>
            <td>
              <span className={cx(table.two, table.twoPlain)}>
                <span>{row.paymentLabel}</span>
                <span
                  className={
                    row.paymentState === "Paid"
                      ? table.success
                      : row.paymentState === "Due on delivery" || row.paymentState === "Awaiting payment"
                        ? table.warning
                        : undefined
                  }
                >
                  {row.paymentState}
                </span>
              </span>
            </td>
            <td>
              <span className={table.iconText}>
                {row.fulfillmentType === "delivery" ? (
                  <Truck aria-hidden strokeWidth={2} />
                ) : (
                  <Store aria-hidden strokeWidth={2} />
                )}
                {row.fulfillmentType === "delivery" ? "Delivery" : "Pickup"}
              </span>
            </td>
            <td>
              <StatusBadge label={row.statusLabel} tone={row.statusTone} />
            </td>
            <td className={table.nowrap}>{row.placedAt}</td>
            <td>
              <Popover open={menu === row.id} onClose={() => setMenu(null)}>
                <button
                  type="button"
                  className={table.more}
                  aria-label={`More for ${row.orderNumber}`}
                  aria-expanded={menu === row.id}
                  onClick={() => setMenu(menu === row.id ? null : row.id)}
                >
                  <MoreHorizontal aria-hidden strokeWidth={2} />
                </button>
                {menu === row.id && (
                  <ul className={styles.rowMenu} role="menu">
                    <li>
                      <Link role="menuitem" href={`/orders/${row.id}`}>
                        Open order
                      </Link>
                    </li>
                    <li>
                      <Link role="menuitem" href={`/orders/${row.id}?print=1`}>
                        Print packing slip
                      </Link>
                    </li>
                  </ul>
                )}
              </Popover>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
