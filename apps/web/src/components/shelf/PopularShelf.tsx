"use client";

import { useEffect, useState } from "react";
import type { ProductDto } from "@sidi/shared";
import { ProductSection } from "@/components/product/ProductGrid";
import { storeApi } from "@/lib/api";

/**
 * A row of products under an empty state or the cart: "Popular this week" or
 * "You might also need". Leaves out what's already in the cart when asked.
 */
export function ProductShelf({
  title = "Popular this week",
  linkLabel = "View all",
  linkHref = "/popular",
  exclude = [],
}: {
  title?: string;
  linkLabel?: string;
  linkHref?: string;
  exclude?: string[];
}) {
  const [products, setProducts] = useState<ProductDto[] | null>(null);
  const key = exclude.join(",");

  useEffect(() => {
    let cancelled = false;
    storeApi
      .products({ limit: 5, exclude: key ? key.split(",") : undefined, inStock: true })
      .then((page) => !cancelled && setProducts(page.items))
      .catch(() => !cancelled && setProducts([]));
    return () => {
      cancelled = true;
    };
  }, [key]);

  if (!products || products.length === 0) return null;
  return <ProductSection title={title} linkLabel={linkLabel} linkHref={linkHref} products={products} />;
}
