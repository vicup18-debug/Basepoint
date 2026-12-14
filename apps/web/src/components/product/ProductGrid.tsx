"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ProductDto } from "@sidi/shared";
import { cx, ProductCard, ProductCardSkeleton } from "@sidi/ui";
import { useCart } from "@/lib/cart";
import { useSaved } from "@/lib/saved";
import styles from "./ProductGrid.module.css";

/** Product cards wired to the cart and saved items. */
export function ProductGrid({
  products,
  singleRow = false,
  loadingCount = 0,
}: {
  products: ProductDto[];
  singleRow?: boolean;
  loadingCount?: number;
}) {
  const cart = useCart();
  const saved = useSaved();
  return (
    <ul className={cx(styles.grid, singleRow && styles.row)}>
      {products.map((product) => (
        <li key={product.id}>
          <ProductCard
            product={product}
            quantity={cart.quantityOf(product.variantId)}
            onAdd={() => cart.add(product)}
            onIncrement={() => cart.increment(product.variantId)}
            onDecrement={() => cart.decrement(product.variantId)}
            saved={saved.isSaved(product.id)}
            onToggleSave={() => saved.toggle(product.id)}
            href={`/p/${product.slug}`}
            linkAs={Link}
          />
        </li>
      ))}
      {Array.from({ length: loadingCount }, (_, index) => (
        <li key={`loading-${index}`} aria-hidden>
          <ProductCardSkeleton />
        </li>
      ))}
    </ul>
  );
}

/** "Section header" component: title on the left, link with chevron on the right. */
export function ProductSection({
  title,
  linkLabel,
  linkHref,
  products,
  columns = 5,
}: {
  title: string;
  linkLabel?: string;
  linkHref?: string;
  products: ProductDto[];
  /** Cards across the row: five on Home, six on the wider product page. */
  columns?: number;
}) {
  const headingId = `section-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section
      className={styles.section}
      aria-labelledby={headingId}
      style={{ "--columns": columns } as React.CSSProperties}
    >
      <div className={styles.sectionHeader}>
        <h2 id={headingId} className={styles.sectionTitle}>
          {title}
        </h2>
        {linkLabel && linkHref && (
          <Link prefetch={false} href={linkHref} className={styles.sectionLink}>
            {linkLabel}
            <ChevronRight aria-hidden strokeWidth={2} />
          </Link>
        )}
      </div>
      <ProductGrid products={products} singleRow />
    </section>
  );
}
