import type { HomeCouponDto } from "@sidi/shared";
import { CouponCard } from "@sidi/ui";
import styles from "./Home.module.css";
import gridStyles from "../product/ProductGrid.module.css";

/** "Coupons for you": promotions the admin switched on for Home ("Show in Coupons for you"). */
export function CouponsRow({ coupons }: { coupons: HomeCouponDto[] }) {
  if (coupons.length === 0) return null;
  return (
    <section className={gridStyles.section} aria-labelledby="coupons-for-you">
      <div className={gridStyles.sectionHeader}>
        <h2 id="coupons-for-you" className={gridStyles.sectionTitle}>
          Coupons for you
        </h2>
      </div>
      <ul className={styles.coupons}>
        {coupons.map((coupon) => (
          <li key={coupon.code}>
            <CouponCard {...coupon} />
          </li>
        ))}
      </ul>
    </section>
  );
}
