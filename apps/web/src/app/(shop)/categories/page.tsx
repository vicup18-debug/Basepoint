import type { Metadata } from "next";
import Link from "next/link";
import { StoreUnavailable } from "@/components/StoreUnavailable";
import { safely } from "@/lib/api";
import { serverApi } from "@/lib/server-api";
import aisle from "@/components/aisle/Aisle.module.css";
import styles from "./categories.module.css";

export const metadata: Metadata = { title: "All categories" };

/** Uses the "Category tile" (large) from the design system. */
export default async function CategoriesPage() {
  const categories = await safely(serverApi.categories());
  return (
    <div className={aisle.aisle}>
      <div className={aisle.title}>
        <h1>All categories</h1>
      </div>
      {categories ? (
        <ul className={styles.grid}>
          {categories.map((category) => (
            <li key={category.id}>
              <Link href={`/c/${category.slug}`} className={styles.tile}>
                <span className={styles.image}>
                  {category.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element -- catalog images come from the API host
                    <img src={category.imageUrl} alt="" loading="lazy" />
                  )}
                </span>
                <span className={styles.name}>{category.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <StoreUnavailable />
      )}
    </div>
  );
}
