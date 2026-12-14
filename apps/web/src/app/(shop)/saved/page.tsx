"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Heart } from "lucide-react";
import type { ProductDto } from "@sidi/shared";
import { buttonClassName } from "@sidi/ui";
import { ProductGrid } from "@/components/product/ProductGrid";
import { ProductShelf } from "@/components/shelf/PopularShelf";
import { EmptyState } from "@/components/StoreUnavailable";
import { storeApi } from "@/lib/api";
import { useSaved } from "@/lib/saved";
import styles from "@/components/shelf/Page.module.css";

/** "Saved items" and "Empty: saved items". */
export default function SavedPage() {
  const { savedIds, ready } = useSaved();
  const [products, setProducts] = useState<ProductDto[] | null>(null);
  const idsKey = savedIds.join(",");
  const fetched = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!ready) return;
    const ids = idsKey ? idsKey.split(",") : [];
    // Un-saving here keeps the card on screen, so the heart can be tapped again; only new saves refetch.
    if (products && ids.every((id) => fetched.current.has(id))) return;
    if (ids.length === 0) {
      setProducts([]);
      return;
    }
    let cancelled = false;
    storeApi
      .products({ ids: idsKey.split(","), limit: 60 })
      .then((page) => {
        if (cancelled) return;
        const order = idsKey.split(",");
        fetched.current = new Set(order);
        setProducts([...page.items].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)));
      })
      .catch(() => !cancelled && setProducts([]));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- products is only read to skip refetching
  }, [idsKey, ready]);

  const shown = products ?? [];
  const count = savedIds.length;

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <div className={styles.title}>
          <h1>Saved items</h1>
          {products && (
            <span className={styles.count}>
              {count} {count === 1 ? "item" : "items"}
            </span>
          )}
        </div>
      </div>
      {products === null ? (
        <ProductGrid products={[]} loadingCount={5} />
      ) : shown.length === 0 ? (
        <>
          <EmptyState
            icon={<Heart aria-hidden strokeWidth={2} />}
            title="Nothing saved yet"
            action={
              <Link href="/deals" prefetch={false} className={buttonClassName({ variant: "primary" })}>
                Browse deals
              </Link>
            }
          >
            Tap the heart on any product to keep it here for later.
          </EmptyState>
          <ProductShelf />
        </>
      ) : (
        <ProductGrid products={shown} />
      )}
    </div>
  );
}
