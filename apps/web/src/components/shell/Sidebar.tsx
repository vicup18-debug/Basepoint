"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Heart, House, LayoutGrid, Tag, Truck, User } from "lucide-react";
import type { CategoryDto } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { useSession } from "@/lib/session";
import { Logo } from "../Logo";
import styles from "./Shell.module.css";

const NAV = [
  { href: "/", label: "Home", Icon: House, signedInOnly: false },
  { href: "/deals", label: "Deals", Icon: Tag, signedInOnly: false },
  { href: "/saved", label: "Saved items", Icon: Heart, signedInOnly: true },
  { href: "/orders", label: "Orders", Icon: Truck, signedInOnly: true },
  { href: "/account", label: "Account", Icon: User, signedInOnly: true },
] as const;

/**
 * Sidebar from the design. Signed out it shows Home and Deals only ("Home (signed out)").
 * Hovering a category opens its fly-out menu (desktop); clicking goes to the category.
 */
export function Sidebar({
  categories,
  activeOrderCount,
  menuSlug,
  onCategoryHover,
  onCategoryLeave,
}: {
  categories: CategoryDto[];
  activeOrderCount: number;
  menuSlug: string | null;
  onCategoryHover: (slug: string) => void;
  onCategoryLeave: () => void;
}) {
  const pathname = usePathname();
  const { signedIn } = useSession();
  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  return (
    <div className={styles.sidebarColumn}>
      <nav className={styles.sidebar} aria-label="Shop">
        <div className={styles.logoArea}>
          <Logo className={styles.logoHorizontal} />
          <Logo variant="mark" className={styles.logoMark} />
        </div>

        {NAV.filter((item) => signedIn || !item.signedInOnly).map(({ href, label, Icon }) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            className={cx(styles.navItem, isActive(href) && styles.navItemActive)}
            aria-current={isActive(href) ? "page" : undefined}
            title={label}
          >
            <Icon aria-hidden strokeWidth={2} />
            <span className={styles.navLabel}>{label}</span>
            {href === "/orders" && activeOrderCount > 0 && (
              <span className={styles.navCount} aria-label={`${activeOrderCount} in progress`}>
                {activeOrderCount}
              </span>
            )}
          </Link>
        ))}

        <div className={styles.divider} aria-hidden />
        <p className={styles.sectionHeading} id="sidebar-categories">
          Categories
        </p>
        <ul
          aria-labelledby="sidebar-categories"
          style={{ listStyle: "none", margin: 0, padding: 0, display: "contents" }}
          onMouseLeave={onCategoryLeave}
        >
          {categories.map((category) => {
            const href = `/c/${category.slug}`;
            const active = pathname === href || menuSlug === category.slug;
            return (
              <li key={category.id} style={{ display: "contents" }}>
                <Link
                  href={href}
                  prefetch={false}
                  className={cx(styles.categoryItem, active && styles.categoryItemActive)}
                  aria-current={pathname === href ? "page" : undefined}
                  title={category.name}
                  onMouseEnter={() => onCategoryHover(category.slug)}
                >
                  {category.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element -- catalog images come from the API host
                    <img className={styles.thumb} src={category.imageUrl} alt="" loading="lazy" />
                  ) : (
                    <span className={styles.thumb} aria-hidden />
                  )}
                  <span className={styles.categoryLabel}>{category.name}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        <Link
          href="/categories"
          prefetch={false}
          className={cx(styles.navItem, isActive("/categories") && styles.navItemActive)}
          title="All categories"
        >
          <LayoutGrid aria-hidden strokeWidth={2} />
          <span className={styles.navLabel}>All categories</span>
        </Link>

        <div className={styles.spacer} />
        <div className={styles.sidebarFooter}>
          <Link href="/help" prefetch={false}>
            Help
          </Link>
          <Link href="/terms" prefetch={false}>
            Terms
          </Link>
          <Link href="/privacy" prefetch={false}>
            Privacy
          </Link>
        </div>
      </nav>
    </div>
  );
}
