"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Chip } from "@sidi/ui";
import { ProductShelf } from "@/components/shelf/PopularShelf";
import { EmptyState } from "@/components/StoreUnavailable";
import { storeApi } from "@/lib/api";
import styles from "./Aisle.module.css";

/** "Search: no results": popular searches to try, then what's popular this week. */
export function NoResults({ query }: { query: string }) {
  const router = useRouter();
  const [popular, setPopular] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    storeApi
      .popularSearches()
      .then((terms) => !cancelled && setPopular(terms))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className={styles.noResults}>
      <EmptyState
        compact
        icon={<Search aria-hidden strokeWidth={2} />}
        title={`No results for "${query}"`}
        extra={
          popular.length > 0 && (
            <div className={styles.popular}>
              <p className={styles.popularTitle}>Popular searches</p>
              <div className={styles.popularChips}>
                {popular.map((term) => (
                  <Chip key={term} onClick={() => router.push(`/search?q=${encodeURIComponent(term)}`)}>
                    {term}
                  </Chip>
                ))}
              </div>
            </div>
          )
        }
      >
        Check the spelling, try a shorter search, or browse a category instead.
      </EmptyState>
      <ProductShelf />
    </div>
  );
}
