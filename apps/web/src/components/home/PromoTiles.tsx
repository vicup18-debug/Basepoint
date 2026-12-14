import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { cx } from "@sidi/ui";
import styles from "./Home.module.css";

/**
 * The two promo tiles under the order banner. Copy and targets are static for now;
 * move them to the admin (a "banners" table) once marketing wants to change them.
 */
export function PromoTiles() {
  return (
    <div className={styles.promos}>
      <Link prefetch={false} href="/deals?category=snacks-and-pantry" className={styles.promo}>
        <span className={styles.promoText}>
          <span className={styles.promoEyebrow}>Everyday value</span>
          <span className={styles.promoTitle}>Up to 20% off pantry staples</span>
          <span className={styles.promoLink}>
            <span>Shop deals</span>
            <ChevronRight aria-hidden strokeWidth={2} />
          </span>
        </span>
        <span className={styles.backdrop} aria-hidden />
        {/* eslint-disable-next-line @next/next/no-img-element -- decorative, fixed-size art */}
        <img className={styles.promoPhoto} src="/catalog/promo-pantry.png" alt="" />
        <span className={styles.redCorner} aria-hidden />
      </Link>
      <Link prefetch={false} href="/c/home-and-kitchen" className={cx(styles.promo, styles.promoLight)}>
        <span className={styles.promoText}>
          <span className={styles.promoEyebrow}>Home and kitchen</span>
          <span className={styles.promoTitle}>Mugs, cookware and more for your home</span>
          <span className={styles.promoLink}>
            <span>Shop home</span>
            <ChevronRight aria-hidden strokeWidth={2} />
          </span>
        </span>
        {/* eslint-disable-next-line @next/next/no-img-element -- decorative, fixed-size art */}
        <img className={styles.promoPhoto} src="/catalog/promo-home-kitchen.png" alt="" />
      </Link>
    </div>
  );
}
