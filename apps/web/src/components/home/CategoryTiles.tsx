import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { CategoryDto } from "@sidi/shared";
import styles from "./Home.module.css";
import gridStyles from "../product/ProductGrid.module.css";

/** "Shop by category" row of category tiles (signed-out Home). */
export function CategoryTiles({ categories }: { categories: CategoryDto[] }) {
  if (categories.length === 0) return null;
  return (
    <section className={gridStyles.section} aria-labelledby="shop-by-category">
      <div className={gridStyles.sectionHeader}>
        <h2 id="shop-by-category" className={gridStyles.sectionTitle}>
          Shop by category
        </h2>
        <Link prefetch={false} href="/categories" className={gridStyles.sectionLink}>
          All categories
          <ChevronRight aria-hidden strokeWidth={2} />
        </Link>
      </div>
      <ul className={styles.tiles}>
        {categories.map((category) => (
          <li key={category.id}>
            <Link prefetch={false} href={`/c/${category.slug}`} className={styles.tile}>
              <span className={styles.tileImage}>
                {category.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- catalog images come from the API host
                  <img src={category.imageUrl} alt="" loading="lazy" />
                )}
              </span>
              <span className={styles.tileLabel}>{category.shortName}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
