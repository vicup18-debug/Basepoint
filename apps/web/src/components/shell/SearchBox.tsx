"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Clock, LayoutGrid, Plus, Search, X } from "lucide-react";
import { discountPercent, formatNaira, type ProductDto, type SearchSuggestDto } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { storeApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { readStored, writeStored } from "@/lib/storage";
import styles from "./SearchBox.module.css";

const RECENT_KEY = "sidi.recentSearches.v1";
const MAX_RECENT = 5;

/** "₦2,500, approx. 1kg" for items sold by weight, "₦4,050 · 10% off" on offer, otherwise price and pack. */
function productLine(product: ProductDto): string {
  const price = formatNaira(product.price);
  const percent = discountPercent(product.price, product.compareAtPrice);
  if (percent) return `${price}  ·  ${percent}% off`;
  if (product.soldByWeight) {
    const weight = product.unitLabel.split(",")[0]?.toLowerCase();
    return `${price}, ${weight}`;
  }
  return `${price}  ·  ${product.unitLabel}`;
}

/** Bold the part the shopper typed, as in the design ("**veg**etables"). */
function Highlight({ text, query }: { text: string; query: string }) {
  const at = text.toLowerCase().indexOf(query.toLowerCase());
  if (!query || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <strong>{text.slice(at, at + query.length)}</strong>
      {text.slice(at + query.length)}
    </>
  );
}

/** Search bar with the "Search: suggestions while typing" dropdown. */
export function SearchBox() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const cart = useCart();
  const listId = useId();
  const [query, setQuery] = useState(searchParams.get("q") ?? "");
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [results, setResults] = useState<SearchSuggestDto | null>(null);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setQuery(searchParams.get("q") ?? ""), [searchParams]);
  useEffect(() => setRecent(readStored<string[]>(RECENT_KEY, [])), []);

  // Suggestions follow the typing, a beat behind.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      storeApi
        .suggest(q)
        .then((data) => !cancelled && setResults(data))
        .catch(() => !cancelled && setResults(null));
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!boxRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const remember = (term: string) => {
    const next = [term, ...recent.filter((item) => item.toLowerCase() !== term.toLowerCase())].slice(0, MAX_RECENT);
    setRecent(next);
    writeStored(RECENT_KEY, next);
  };

  const go = (term: string) => {
    const q = term.trim();
    if (q) remember(q);
    setOpen(false);
    inputRef.current?.blur();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const target = options[active];
    if (open && target) target.select();
    else go(query);
  };

  const q = query.trim();
  // As in the design, recent searches stay on top while typing, whatever is typed.
  const recentShown = useMemo(() => recent.slice(0, 3), [recent]);

  // Every row the arrow keys can reach, in screen order.
  const options: { key: string; select: () => void }[] = [
    ...recentShown.map((term) => ({ key: `recent-${term}`, select: () => go(term) })),
    ...(results?.suggestions ?? []).map((suggestion) => ({
      key: `suggestion-${suggestion.term}`,
      select: () => go(suggestion.term),
    })),
    ...(results?.categories ?? []).map((category) => ({
      key: `category-${category.slug}`,
      select: () => {
        setOpen(false);
        router.push(`/c/${category.slug}`);
      },
    })),
    ...(results?.products ?? []).map((product) => ({
      key: `product-${product.id}`,
      select: () => {
        setOpen(false);
        router.push(`/p/${product.slug}`);
      },
    })),
    ...(q ? [{ key: "see-all", select: () => go(q) }] : []),
  ];
  const indexOf = (key: string) => options.findIndex((option) => option.key === key);
  const optionId = (key: string) => `${listId}-${key.replace(/[^a-zA-Z0-9-]/g, "")}`;

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (options.length === 0) return;
      setActive((current) => {
        const next = current + (event.key === "ArrowDown" ? 1 : -1);
        return next < -1 ? options.length - 1 : next >= options.length ? -1 : next;
      });
    }
  };

  const showDropdown =
    open && (recentShown.length > 0 || (results && (results.suggestions.length || results.products.length)) || q);
  const activeKey = options[active]?.key;

  const row = (key: string) => ({
    id: optionId(key),
    role: "option" as const,
    "aria-selected": activeKey === key,
    className: cx(styles.row, activeKey === key && styles.rowActive),
    onMouseEnter: () => setActive(indexOf(key)),
  });

  return (
    <div className={styles.box} ref={boxRef}>
      <form role="search" className={styles.search} onSubmit={submit}>
        <Search aria-hidden strokeWidth={2} />
        <label htmlFor="site-search" className="visually-hidden">
          Search products
        </label>
        <input
          ref={inputRef}
          id="site-search"
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder="Search rice, oil, tomatoes and more"
          autoComplete="off"
          enterKeyHint="search"
          role="combobox"
          aria-expanded={Boolean(showDropdown)}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeKey ? optionId(activeKey) : undefined}
        />
        {query && (
          <button
            type="button"
            className={styles.clear}
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              setResults(null);
              inputRef.current?.focus();
            }}
          >
            <X aria-hidden strokeWidth={2} />
          </button>
        )}
      </form>

      {showDropdown && (
        <>
          <div className={styles.dim} aria-hidden onPointerDown={() => setOpen(false)} />
          <div className={styles.dropdown} id={listId} role="listbox" aria-label="Search suggestions">
            {recentShown.length > 0 && (
              <>
                <p className={styles.sectionTitle}>Recent searches</p>
                {recentShown.map((term) => (
                  <div key={term} {...row(`recent-${term}`)}>
                    <button type="button" className={styles.rowMain} onClick={() => go(term)}>
                      <Clock aria-hidden strokeWidth={2} />
                      <span className={styles.recentTerm}>{term}</span>
                    </button>
                    <button
                      type="button"
                      className={styles.remove}
                      onClick={() => {
                        const next = recent.filter((item) => item !== term);
                        setRecent(next);
                        writeStored(RECENT_KEY, next);
                      }}
                    >
                      Remove
                      <span className="visually-hidden"> {term} from recent searches</span>
                    </button>
                  </div>
                ))}
              </>
            )}
            {results && results.suggestions.length > 0 && (
              <>
                <p className={styles.sectionTitle}>Suggestions</p>
                {results.suggestions.map((suggestion) => (
                  <div key={suggestion.term} {...row(`suggestion-${suggestion.term}`)}>
                    <button type="button" className={styles.rowMain} onClick={() => go(suggestion.term)}>
                      <Search aria-hidden strokeWidth={2} />
                      <span className={styles.term}>
                        <Highlight text={suggestion.term} query={q} />
                      </span>
                    </button>
                    {suggestion.offerCount > 0 && (
                      <span className={styles.offer}>{suggestion.offerCount} on offer</span>
                    )}
                  </div>
                ))}
              </>
            )}
            {results && results.categories.length > 0 && (
              <>
                <p className={styles.sectionTitle}>Categories</p>
                {results.categories.map((category) => (
                  <div key={category.slug} {...row(`category-${category.slug}`)}>
                    <Link
                      href={`/c/${category.slug}`}
                      prefetch={false}
                      className={styles.rowMain}
                      onClick={() => setOpen(false)}
                    >
                      <LayoutGrid aria-hidden strokeWidth={2} />
                      <span className={styles.term}>
                        {category.parentName && <strong>{category.parentName}</strong>}
                        {category.parentName ? "  /  " : ""}
                        {category.name}
                      </span>
                    </Link>
                  </div>
                ))}
              </>
            )}
            {results && results.products.length > 0 && (
              <>
                <p className={styles.sectionTitle}>Products</p>
                {results.products.map((product) => (
                  <div
                    key={product.id}
                    {...row(`product-${product.id}`)}
                    className={cx(styles.product, activeKey === `product-${product.id}` && styles.rowActive)}
                  >
                    <Link
                      href={`/p/${product.slug}`}
                      prefetch={false}
                      className={styles.rowMain}
                      onClick={() => setOpen(false)}
                    >
                      <span className={styles.photo}>
                        {product.imageUrl && (
                          // eslint-disable-next-line @next/next/no-img-element -- catalog images come from the API host
                          <img src={product.imageUrl} alt="" />
                        )}
                      </span>
                      <span className={styles.productText}>
                        <span className={styles.productName}>{product.name}</span>
                        <span className={styles.productLine}>{productLine(product)}</span>
                      </span>
                    </Link>
                    <button
                      type="button"
                      className={styles.add}
                      onClick={() => cart.add(product)}
                      disabled={!product.inStock}
                      aria-label={product.inStock ? `Add ${product.name} to cart` : `${product.name} is out of stock`}
                    >
                      <Plus aria-hidden strokeWidth={2} />
                    </button>
                  </div>
                ))}
              </>
            )}
            {q && (
              <button
                type="button"
                {...row("see-all")}
                className={cx(styles.seeAll, activeKey === "see-all" && styles.rowActive)}
                onClick={() => go(q)}
              >
                See all results for &quot;{q}&quot;
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
