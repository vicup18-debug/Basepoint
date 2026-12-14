import { ProductCardSkeleton } from "@sidi/ui";
import grid from "@/components/product/ProductGrid.module.css";

/** Shown while a shop page loads, using the design's skeleton cards. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <ul className={grid.grid}>
        {Array.from({ length: 10 }, (_, index) => (
          <li key={index}>
            <ProductCardSkeleton />
          </li>
        ))}
      </ul>
    </div>
  );
}
