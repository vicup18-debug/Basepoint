"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, MoreHorizontal } from "lucide-react";
import type { CustomerTab } from "@sidi/shared";
import { buttonClassName } from "@sidi/ui";
import { api, downloadUrl, qs } from "@/lib/api";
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
  Pagination,
  SelectChip,
  Stat,
  Stats,
} from "@/components/ui";
import table from "@/components/table.module.css";
import styles from "./customers.module.css";

const PAGE_SIZE = 20;

/** "Admin: Customers" */
export default function CustomersPage() {
  const { branch, setBranch, session, isMain } = useAdmin();
  const [tab, setTab] = useState<CustomerTab>("all");
  const [page, setPage] = useState(1);
  const [menu, setMenu] = useState<string | null>(null);
  const query = { tab, branch, page };
  const { data, error } = useLoad(() => api.customers(query), JSON.stringify(query));

  return (
    <>
      <PageHeader
        title="Customers"
        subtitle="People with a Sidi & Sons account."
        actions={
          <a
            href={downloadUrl(`/admin/customers/export${qs({ tab, branch })}`)}
            className={buttonClassName({ variant: "tonal", size: "medium" })}
          >
            <Download aria-hidden strokeWidth={2} />
            Export
          </a>
        }
      />
      {data && (
        <Stats>
          <Stat label="Customers" value={data.stats.customers.toLocaleString("en-NG")} />
          <Stat label="New this month" value={data.stats.newThisMonth.toLocaleString("en-NG")} tone="success" />
          <Stat label="Ordered again within 30 days" value={data.stats.repeatRate} />
          <Stat label="Average order value" value={formatNaira(data.stats.averageOrder)} />
        </Stats>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      <Card flush>
        <div className={table.toolbar}>
          <ChipTabs
            label="Customers"
            value={tab}
            onChange={(next) => {
              setTab(next);
              setPage(1);
            }}
            options={[
              { value: "all", label: "All" },
              { value: "new", label: "New this month" },
              { value: "repeat", label: "Repeat customers" },
              { value: "lapsed", label: "Not ordered in 60 days" },
            ]}
          />
          {isMain && (
            <SelectChip
              label="Branch"
              value={branch ?? ""}
              onChange={(next) => setBranch(next || null)}
              options={[
                { value: "", label: "Branch" },
                ...session.branches.map((b) => ({ value: b.id, label: b.name })),
              ]}
            />
          )}
        </div>
        {!data ? (
          !error && <Loading />
        ) : (
          <>
            <table className={table.table}>
              <thead>
                <tr>
                  <th>Customer</th>
                  <th>Contact</th>
                  <th style={{ width: 90 }}>Orders</th>
                  <th style={{ width: 130 }}>Total spent</th>
                  <th style={{ width: 150 }}>Last order</th>
                  <th style={{ width: 140 }}>Nearest branch</th>
                  <th style={{ width: 24 }}>
                    <span className="visually-hidden">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.rows.length === 0 && (
                  <tr className={table.empty}>
                    <td colSpan={7}>No customers here yet.</td>
                  </tr>
                )}
                {data.rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link href={`/customers/${row.id}`} className={styles.person}>
                        <Avatar name={row.name} />
                        <span className={table.two}>
                          <span>{row.name}</span>
                          <span>{row.since}</span>
                        </span>
                      </Link>
                    </td>
                    <td>
                      <span className={table.two}>
                        <span className={styles.plain}>{formatPhone(row.phone)}</span>
                        <span>{row.email ?? ""}</span>
                      </span>
                    </td>
                    <td>{row.orders}</td>
                    <td>{formatNaira(row.totalSpent)}</td>
                    <td>
                      {row.lastOrder ? (
                        <span className={table.two}>
                          <span className={styles.plain}>{row.lastOrder.label}</span>
                          <span>{row.lastOrder.orderNumber}</span>
                        </span>
                      ) : (
                        <span className={table.muted}>No orders yet</span>
                      )}
                    </td>
                    <td>{row.nearestBranch ?? ""}</td>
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
                              <Link role="menuitem" href={`/customers/${row.id}`}>
                                View customer
                              </Link>
                            </li>
                            {row.phone && (
                              <li>
                                <a role="menuitem" href={`tel:${row.phone}`}>
                                  Call
                                </a>
                              </li>
                            )}
                            {row.email && (
                              <li>
                                <a role="menuitem" href={`mailto:${row.email}`}>
                                  Email
                                </a>
                              </li>
                            )}
                          </ul>
                        )}
                      </Popover>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Pagination
              page={data.page}
              pageCount={data.pageCount}
              total={data.stats.customers}
              pageSize={PAGE_SIZE}
              noun="customers"
              onPage={setPage}
            />
          </>
        )}
      </Card>
    </>
  );
}
