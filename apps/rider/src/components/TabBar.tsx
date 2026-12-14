"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Clock, Truck, User } from "lucide-react";
import { cx } from "@sidi/ui";
import styles from "./TabBar.module.css";

const TABS = [
  { href: "/", label: "Deliveries", icon: Truck },
  { href: "/history", label: "History", icon: Clock },
  { href: "/account", label: "Account", icon: User },
];

export function TabBar() {
  const pathname = usePathname();
  return (
    <nav className={styles.bar} aria-label="Rider app">
      {TABS.map(({ href, label, icon: Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            className={cx(styles.tab, active && styles.active)}
            aria-current={active ? "page" : undefined}
          >
            <Icon aria-hidden strokeWidth={2} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
