"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleCheck, X } from "lucide-react";
import { formatNaira } from "@sidi/shared";
import { buttonClassName, cx } from "@sidi/ui";
import { useCart } from "@/lib/cart";
import styles from "./AddedToCart.module.css";

const SHOW_FOR_MS = 4_000;

/** "Added to cart": under the cart icon for about 4 seconds after adding, then fades. */
export function AddedToCart() {
  const cart = useCart();
  const pathname = usePathname();
  const [leaving, setLeaving] = useState(false);
  const [paused, setPaused] = useState(false);
  const notice = cart.added;
  const { dismissAdded } = cart;
  const dismissRef = useRef(dismissAdded);
  dismissRef.current = dismissAdded;

  // Not on the cart page itself, and gone when the shopper moves on.
  useEffect(() => dismissRef.current(), [pathname]);

  useEffect(() => {
    setLeaving(false);
    if (!notice || paused) return;
    const fade = window.setTimeout(() => setLeaving(true), SHOW_FOR_MS);
    const remove = window.setTimeout(() => dismissRef.current(), SHOW_FOR_MS + 250);
    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(remove);
    };
  }, [notice, paused]);

  if (!notice || pathname === "/cart") return null;
  const { product, quantity } = notice;

  return (
    <div
      className={cx(styles.toast, leaving && styles.leaving)}
      role="status"
      aria-live="polite"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className={styles.head}>
        <CircleCheck aria-hidden strokeWidth={2} />
        <p>Added to your cart</p>
        <button type="button" className={styles.close} onClick={dismissAdded} aria-label="Close">
          <X aria-hidden strokeWidth={2} />
        </button>
      </div>
      <div className={styles.item}>
        <span className={styles.photo}>
          {product.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element -- catalog images come from the API host
            <img src={product.imageUrl} alt="" />
          )}
        </span>
        <span className={styles.text}>
          <span className={styles.name}>{product.name}</span>
          <span className={styles.meta}>
            Qty {quantity}
            {"  ·  "}
            {formatNaira(product.price * quantity)}
          </span>
        </span>
      </div>
      <div className={styles.cartLine}>
        <span>
          Cart: {cart.itemCount} {cart.itemCount === 1 ? "item" : "items"}
        </span>
        <strong>{formatNaira(cart.totals.total)} estimated</strong>
      </div>
      <div className={styles.actions}>
        <Link href="/cart" prefetch={false} className={buttonClassName({ variant: "tonal", size: "medium" })}>
          View cart
        </Link>
        <Link href="/checkout" prefetch={false} className={buttonClassName({ variant: "primary", size: "medium" })}>
          Checkout
        </Link>
      </div>
    </div>
  );
}
