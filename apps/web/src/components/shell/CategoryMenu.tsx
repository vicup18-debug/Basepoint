"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { CategoryMenuDto } from "@sidi/shared";
import styles from "./CategoryMenu.module.css";

/** "Category fly-out" from the "Home: category menu open" frame. */
export function CategoryMenu({
  menu,
  onEnter,
  onLeave,
  onNavigate,
}: {
  menu: CategoryMenuDto;
  onEnter: () => void;
  onLeave: () => void;
  onNavigate: () => void;
}) {
  return (
    <>
      <div className={styles.dim} aria-hidden onMouseEnter={onLeave} />
      <div
        className={styles.flyout}
        role="region"
        aria-label={`${menu.name} menu`}
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
      >
        <div className={styles.head}>
          <h2 className="t-h3">{menu.name}</h2>
          <Link href={`/c/${menu.slug}`} prefetch={false} className={styles.viewAll} onClick={onNavigate}>
            Shop all {menu.name.toLowerCase()}
            <ChevronRight aria-hidden strokeWidth={2} />
          </Link>
        </div>
        <div className={styles.columns}>
          {menu.groups.map((group) => (
            <div key={group.name} className={styles.column}>
              <p className={styles.groupName}>{group.name}</p>
              {group.items.map((item) => (
                <Link key={item.slug} href={`/c/${item.slug}`} prefetch={false} onClick={onNavigate}>
                  {item.name}
                </Link>
              ))}
            </div>
          ))}
        </div>
        {menu.promo && (
          <Link href={menu.promo.href} prefetch={false} className={styles.promo} onClick={onNavigate}>
            <span className={styles.promoPhoto}>
              {menu.promo.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- catalog images come from the API host
                <img src={menu.promo.imageUrl} alt="" />
              )}
            </span>
            <span className={styles.promoText}>
              <span className={styles.promoTitle}>{menu.promo.title}</span>
              <span className={styles.promoSubtitle}>{menu.promo.subtitle}</span>
            </span>
            <span className={styles.shopNow}>Shop now</span>
          </Link>
        )}
      </div>
    </>
  );
}
