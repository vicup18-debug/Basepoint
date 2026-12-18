"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Home, LogOut, PackageOpen, ShoppingBag, Store, Wallet } from "lucide-react";
import { BasePointLogo, Button, cx } from "@sidi/ui";
import { api } from "@/lib/api";
import { VendorProvider, useVendor } from "@/lib/session";
import { Loading, Notice, ShopStatus } from "./ui";
import styles from "./Shell.module.css";

const NAV = [
  { href: "/", label: "Home", icon: Home, exact: true },
  { href: "/orders", label: "Orders", icon: ShoppingBag, exact: false },
  { href: "/products", label: "Products", icon: PackageOpen, exact: false },
  { href: "/earnings", label: "Earnings", icon: Wallet, exact: false },
  { href: "/setup", label: "Shop setup", icon: Store, exact: false },
];

function Frame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { session, readOnly } = useVendor();

  const signOut = async () => {
    try {
      await api.signOut();
    } finally {
      router.replace("/sign-in");
    }
  };

  return (
    <div className={styles.frame}>
      <aside className={styles.side}>
        <div className={styles.brand}>
          <BasePointLogo size={32} />
          <span className={styles.tag}>SELLERS</span>
        </div>
        <nav className={styles.nav} aria-label="Main">
          {NAV.map(({ href, label, icon: Icon, exact }) => {
            const active = exact ? pathname === href : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                className={cx(styles.link, active && styles.active)}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={18} aria-hidden />
                {label}
              </Link>
            );
          })}
        </nav>
        <div className={styles.account}>
          <div className={styles.shop}>
            <strong>{session.vendor.name}</strong>
            <ShopStatus status={session.vendor.status} />
          </div>
          <span className={styles.person}>{session.user.fullName}</span>
          <Button variant="ghost" size="medium" icon={<LogOut size={16} aria-hidden />} onClick={signOut}>
            Sign out
          </Button>
        </div>
      </aside>
      <main className={styles.main}>
        {readOnly && (
          <Notice tone="error" title="Your shop is suspended">
            {session.vendor.statusReason ?? "Contact support to find out what to do next."} You can look around, but
            nothing can be changed.
          </Notice>
        )}
        {children}
      </main>
    </div>
  );
}

/** The signed-in frame: sidebar, shop name and status, sign out. */
export function VendorShell({ children }: { children: ReactNode }) {
  return (
    <VendorProvider fallback={<Loading label="Opening your shop…" />}>
      <Frame>{children}</Frame>
    </VendorProvider>
  );
}
