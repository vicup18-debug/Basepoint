"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BarChart3,
  Boxes,
  ChevronDown,
  Eye,
  LayoutGrid,
  MoreHorizontal,
  Package,
  Search,
  Settings,
  ShoppingCart,
  Store,
  Tag,
  Truck,
  Users,
  Check,
  ClipboardCheck,
  PackageCheck,
  Banknote,
} from "lucide-react";
import type { AdminSearchDto } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { api, STORE_URL } from "@/lib/api";
import { AdminProvider, useAdmin } from "@/lib/session";
import { Logo } from "./Logo";
import { Alerts } from "./Alerts";
import styles from "./Shell.module.css";

const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutGrid },
  { href: "/orders", label: "Orders", icon: ShoppingCart, count: true },
  { href: "/products", label: "Products", icon: Package },
  { href: "/inventory", label: "Inventory", icon: Boxes },
  { href: "/promotions", label: "Promotions", icon: Tag },
  { href: "/vendors", label: "Vendors", icon: Store, mainOnly: true },
  { href: "/product-review", label: "Product review", icon: ClipboardCheck, mainOnly: true },
  { href: "/marketplace-orders", label: "Marketplace orders", icon: PackageCheck, mainOnly: true },
  { href: "/payouts", label: "Vendor payouts", icon: Banknote, mainOnly: true },
  { href: "/riders", label: "Riders", icon: Truck },
  { href: "/customers", label: "Customers", icon: Users },
  { href: "/reports", label: "Reports", icon: BarChart3 },
];

/** Every signed-in admin page: sidebar, top bar, the bell and the "New order" pop-up. */
export function AdminShell({ children }: { children: ReactNode }) {
  return (
    <AdminProvider fallback={<div className={styles.loading} aria-busy="true" />}>
      <div className={styles.app}>
        <Sidebar />
        <div className={styles.main}>
          <TopBar />
          <main className={styles.content}>{children}</main>
        </div>
      </div>
    </AdminProvider>
  );
}

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { session, isMain, branch, branchLabel, setBranch } = useAdmin();
  const [branchOpen, setBranchOpen] = useState(false);
  const [staffOpen, setStaffOpen] = useState(false);
  const choices = isMain ? [{ id: null, name: "All branches" }, ...session.branches] : session.branches;

  const signOut = async () => {
    await api.signOut().catch(() => undefined);
    router.replace("/sign-in");
  };

  return (
    <aside className={cx(styles.sidebar, "no-print")}>
      <div className={styles.brand}>
        <Link href="/" aria-label="Dashboard">
          <Logo />
        </Link>
        <span className={styles.adminTag}>STORE ADMIN</span>
      </div>

      <Popover open={branchOpen} onClose={() => setBranchOpen(false)} className={styles.switcherWrap}>
        <button
          type="button"
          className={styles.switcher}
          onClick={() => choices.length > 1 && setBranchOpen((open) => !open)}
          aria-haspopup={choices.length > 1 ? "listbox" : undefined}
          aria-expanded={branchOpen}
        >
          <Store aria-hidden strokeWidth={2} className={styles.switcherIcon} />
          <span className={styles.switcherText}>
            <span>Branch</span>
            <strong>{branchLabel}</strong>
          </span>
          {choices.length > 1 && <ChevronDown aria-hidden strokeWidth={2} className={styles.switcherChevron} />}
        </button>
        {branchOpen && (
          <ul className={styles.menu} role="listbox" aria-label="Branch">
            {choices.map((choice) => (
              <li key={choice.id ?? "all"}>
                <button
                  type="button"
                  role="option"
                  aria-selected={branch === choice.id}
                  className={styles.menuItem}
                  onClick={() => {
                    setBranch(choice.id);
                    setBranchOpen(false);
                  }}
                >
                  {choice.name}
                  {branch === choice.id && <Check aria-hidden strokeWidth={2} />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Popover>

      <nav className={styles.nav} aria-label="Admin">
        {NAV.filter((item) => !item.mainOnly || isMain).map((item) => {
          const Icon = item.icon;
          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cx(styles.navItem, active && styles.navActive)}
              aria-current={active ? "page" : undefined}
            >
              <Icon aria-hidden strokeWidth={2} />
              <span>{item.label}</span>
              {item.count && session.newOrders > 0 && (
                <span className={styles.count} aria-label={`${session.newOrders} new`}>
                  {session.newOrders}
                </span>
              )}
            </Link>
          );
        })}
        <span className={styles.spacer} />
        <Link
          href="/settings"
          className={cx(styles.navItem, isActive(pathname, "/settings") && styles.navActive)}
          aria-current={isActive(pathname, "/settings") ? "page" : undefined}
        >
          <Settings aria-hidden strokeWidth={2} />
          <span>Settings</span>
        </Link>
      </nav>

      <Popover open={staffOpen} onClose={() => setStaffOpen(false)} className={styles.staff}>
        <span className={styles.avatar} aria-hidden>
          {session.staff.initials}
        </span>
        <span className={styles.staffText}>
          <strong>{session.staff.fullName}</strong>
          <span>{session.staff.placeLabel}</span>
        </span>
        <button
          type="button"
          className={styles.iconButton}
          aria-label="Account menu"
          aria-expanded={staffOpen}
          onClick={() => setStaffOpen((open) => !open)}
        >
          <MoreHorizontal aria-hidden strokeWidth={2} />
        </button>
        {staffOpen && (
          <ul className={cx(styles.menu, styles.menuUp)} role="menu">
            <li>
              <span className={styles.menuNote}>
                {session.staff.roleLabel} · {session.staff.email}
              </span>
            </li>
            <li>
              <button type="button" role="menuitem" className={styles.menuItem} onClick={signOut}>
                Sign out
              </button>
            </li>
          </ul>
        )}
      </Popover>
    </aside>
  );
}

/** Closes on Escape and on a click outside. */
export function Popover({
  open,
  onClose,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) closeRef.current();
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && closeRef.current();
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className={cx(styles.popover, className)}>
      {children}
    </div>
  );
}

function TopBar() {
  return (
    <header className={cx(styles.topBar, "no-print")}>
      <GlobalSearch />
      <span className={styles.spacer} />
      <a href={STORE_URL} target="_blank" rel="noreferrer" className={styles.viewStore}>
        <Eye aria-hidden strokeWidth={2} />
        View store
      </a>
      <Alerts />
    </header>
  );
}

/** "Search orders, products or customers" */
function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<AdminSearchDto | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api
        .search(term)
        .then((found) => !cancelled && setResults(found))
        .catch(() => undefined);
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [q]);

  const go = (href: string) => {
    setOpen(false);
    setQ("");
    router.push(href);
  };
  const empty = results && !results.orders.length && !results.products.length && !results.customers.length;

  return (
    <Popover open={open} onClose={() => setOpen(false)} className={styles.searchWrap}>
      <label className={styles.search}>
        <Search aria-hidden strokeWidth={2} />
        <span className="visually-hidden">Search</span>
        <input
          type="search"
          value={q}
          placeholder="Search orders, products or customers"
          onChange={(event) => {
            setQ(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
        />
      </label>
      {open && results && (
        <div className={styles.searchResults} role="listbox" aria-label="Search results">
          {empty && <p className={styles.menuNote}>Nothing matches &ldquo;{q.trim()}&rdquo;.</p>}
          {(
            [
              [
                "Orders",
                results.orders.map((o) => ({
                  key: o.id,
                  title: o.orderNumber,
                  detail: o.detail,
                  href: `/orders/${o.id}`,
                })),
              ],
              [
                "Products",
                results.products.map((p) => ({
                  key: p.id,
                  title: p.name,
                  detail: p.detail,
                  href: `/products/${p.id}`,
                })),
              ],
              [
                "Customers",
                results.customers.map((c) => ({
                  key: c.id,
                  title: c.name,
                  detail: c.detail,
                  href: `/customers/${c.id}`,
                })),
              ],
            ] as const
          ).map(([heading, rows]) =>
            rows.length ? (
              <div key={heading}>
                <p className={styles.searchHeading}>{heading}</p>
                {rows.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    role="option"
                    aria-selected={false}
                    className={styles.searchRow}
                    onClick={() => go(row.href)}
                  >
                    <strong>{row.title}</strong>
                    <span>{row.detail}</span>
                  </button>
                ))}
              </div>
            ) : null,
          )}
        </div>
      )}
    </Popover>
  );
}
