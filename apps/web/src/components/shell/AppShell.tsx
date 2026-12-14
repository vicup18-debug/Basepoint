"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { CategoryDto, CategoryMenuDto } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { Footer } from "./Footer";
import { CategoryMenu } from "./CategoryMenu";
import { AddedToCart } from "../cart/AddedToCart";
import styles from "./Shell.module.css";

/** Pages that open with the sidebar collapsed to icons, as in "Product page (sidebar collapsed)". */
const collapsedByDefault = (pathname: string) => pathname.startsWith("/p/");

/** Sidebar + top bar + footer from the Figma Home frame, shared by every shopping page. */
export function AppShell({
  categories,
  menus,
  activeOrderCount,
  children,
}: {
  categories: CategoryDto[];
  menus: CategoryMenuDto[];
  activeOrderCount: number;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(collapsedByDefault(pathname));
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuSlug, setMenuSlug] = useState<string | null>(null);
  const openTimer = useRef<number | undefined>(undefined);
  const closeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setMobileOpen(false);
    setMenuSlug(null);
    setCollapsed(collapsedByDefault(pathname));
  }, [pathname]);

  useEffect(() => {
    if (!menuSlug) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuSlug(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuSlug]);

  const toggleMenu = () => {
    if (window.matchMedia("(max-width: 1023px)").matches) setMobileOpen((open) => !open);
    else setCollapsed((value) => !value);
  };

  // Hover intent: a short pause before opening, a grace period before closing, so
  // moving the pointer from the sidebar into the fly-out doesn't flicker.
  const hoverCategory = useCallback((slug: string) => {
    if (window.matchMedia("(max-width: 1023px)").matches) return;
    window.clearTimeout(closeTimer.current);
    window.clearTimeout(openTimer.current);
    openTimer.current = window.setTimeout(() => setMenuSlug(slug), 120);
  }, []);
  const keepMenu = useCallback(() => window.clearTimeout(closeTimer.current), []);
  const leaveMenu = useCallback(() => {
    window.clearTimeout(openTimer.current);
    closeTimer.current = window.setTimeout(() => setMenuSlug(null), 200);
  }, []);

  const menu = menuSlug ? menus.find((entry) => entry.slug === menuSlug) : null;

  return (
    <>
      <div className={cx(styles.app, collapsed && styles.collapsed, mobileOpen && styles.sidebarOpen)}>
        <Sidebar
          categories={categories}
          activeOrderCount={activeOrderCount}
          menuSlug={menu ? menuSlug : null}
          onCategoryHover={hoverCategory}
          onCategoryLeave={leaveMenu}
        />
        <div className={styles.backdrop} onClick={() => setMobileOpen(false)} aria-hidden />
        <div className={styles.main}>
          <TopBar onToggleMenu={toggleMenu} menuExpanded={mobileOpen || !collapsed} />
          {menu && (
            <CategoryMenu menu={menu} onEnter={keepMenu} onLeave={leaveMenu} onNavigate={() => setMenuSlug(null)} />
          )}
          <main id="main" className={styles.content}>
            {children}
          </main>
        </div>
      </div>
      <Footer />
      <AddedToCart />
    </>
  );
}
