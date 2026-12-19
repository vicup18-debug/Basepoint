"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { ShoppingCart, X } from "lucide-react";
import { formatNaira } from "@sidi/shared";
import { Button, QuantityStepper } from "@sidi/ui";
import { useCart, type CartKind } from "@/lib/cart";
import { CouponField } from "./CouponField";
import styles from "./CartDrawer.module.css";

/** The cart panel. Opens from the top bar's cart button and replaces a separate cart page. */
export function CartDrawer() {
  const cart = useCart();
  const router = useRouter();
  const panelRef = useRef<HTMLDivElement>(null);
  const { isOpen, close } = cart;

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previouslyFocused?.focus?.();
    };
  }, [isOpen, close]);

  if (!isOpen) return null;

  const { lines, totals, itemCount } = cart;
  const empty = lines.length === 0;
  const hasWeighed = lines.some((line) => line.soldByWeight);
  const hasShops = cart.groups.some((group) => group.kind === "marketplace");
  const marketplaceOnly = hasShops && !cart.mixed && cart.checkoutKind === "marketplace";
  const kindTotal = (kind: CartKind) =>
    cart.groups.filter((group) => group.kind === kind).reduce((sum, group) => sum + group.subtotal, 0);
  const checkOut = (kind: CartKind) => {
    cart.startCheckout(kind);
    close();
    router.push("/checkout");
  };

  return (
    <>
      <div className={styles.backdrop} onClick={close} aria-hidden />
      <div
        ref={panelRef}
        className={styles.panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        tabIndex={-1}
      >
        <div className={styles.header}>
          <h2 id="cart-title" className={styles.title}>
            Your cart
          </h2>
          <div className={styles.headerEnd}>
            <span className={styles.count}>
              {itemCount} {itemCount === 1 ? "item" : "items"}
            </span>
            <button type="button" className={styles.close} onClick={close} aria-label="Close cart">
              <X aria-hidden strokeWidth={2} />
            </button>
          </div>
        </div>

        {empty ? (
          <>
            <div className={styles.empty}>
              <span className={styles.emptyIcon}>
                <ShoppingCart aria-hidden strokeWidth={2} />
              </span>
              <p className={styles.emptyTitle}>Your cart is empty</p>
              <p className={styles.emptyText}>Tap + on any item to add it here.</p>
            </div>
            <div className={styles.firstOrder}>
              <strong>New here? Get 10% off your first order</strong>
              <span>Use code BASE10 at checkout on orders above ₦10,000.</span>
            </div>
          </>
        ) : (
          <>
            <div className={styles.scroll}>
              {cart.groups.map((group) => (
                <section key={group.key} aria-label={group.seller ? `Sold by ${group.seller.name}` : undefined}>
                  {hasShops && (
                    <p className={styles.groupHead}>
                      <span>{group.seller ? `Sold by ${group.seller.name}` : "Base Point store"}</span>
                      <span className={styles.groupMeta}>{formatNaira(group.subtotal)}</span>
                    </p>
                  )}
                  <ul className={styles.items}>
                    {group.lines.map((line) => (
                      <li key={line.variantId} className={styles.item}>
                        {line.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- catalog images come from the API host
                          <img className={styles.photo} src={line.imageUrl} alt="" />
                        ) : (
                          <span className={styles.photo} aria-hidden />
                        )}
                        <div className={styles.itemText}>
                          <span className={styles.itemName}>{line.name}</span>
                          <span className={styles.itemMeta}>
                            {line.quantity > 1
                              ? `${line.unitLabel}, ${formatNaira(line.unitPrice)} each`
                              : line.unitLabel}
                          </span>
                          <span className={styles.itemPrice}>{formatNaira(line.unitPrice * line.quantity)}</span>
                        </div>
                        <QuantityStepper
                          tone="subtle"
                          quantity={line.quantity}
                          itemName={line.name}
                          onIncrement={() => cart.increment(line.variantId)}
                          onDecrement={() => cart.decrement(line.variantId)}
                        />
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <div className={styles.divider} />
              {cart.mixed ? (
                <div className={styles.summary}>
                  <p className={styles.note}>
                    Store groceries and marketplace items are paid for separately. Check out one now, then the other.
                  </p>
                  <div className={styles.row}>
                    <span>Base Point store</span>
                    <strong>{formatNaira(kindTotal("store"))}</strong>
                  </div>
                  <div className={styles.row}>
                    <span>Marketplace</span>
                    <strong>{formatNaira(kindTotal("marketplace"))}</strong>
                  </div>
                  <p className={styles.note}>Delivery is added at checkout.</p>
                </div>
              ) : (
                <>
                  {!marketplaceOnly && <CouponField />}
                  <div className={styles.summary}>
                    <div className={styles.row}>
                      <span>Subtotal</span>
                      <strong>{formatNaira(totals.subtotal)}</strong>
                    </div>
                    {totals.discount > 0 && cart.coupon && (
                      <div className={styles.row}>
                        <span>Coupon {cart.coupon.code}</span>
                        <strong className={styles.saving}>{formatNaira(-totals.discount)}</strong>
                      </div>
                    )}
                    <div className={styles.row}>
                      <span>Delivery fee</span>
                      <strong className={styles.muted}>Added at checkout</strong>
                    </div>
                    <div className={styles.divider} />
                    <div className={styles.total}>
                      <span>Estimated total</span>
                      <strong>{formatNaira(totals.total)}</strong>
                    </div>
                    <p className={styles.note}>
                      {marketplaceOnly
                        ? "Each shop sends its own parcel, so delivery is charged per shop."
                        : "Delivery fee depends on your address."}
                      {hasWeighed && " Items sold by weight are priced at packing, and we refund any difference."}
                    </p>
                  </div>
                </>
              )}
            </div>
            {cart.mixed ? (
              <>
                <Button fullWidth onClick={() => checkOut("store")}>
                  Check out store items
                </Button>
                <Button fullWidth variant="secondary" onClick={() => checkOut("marketplace")}>
                  Check out marketplace items
                </Button>
              </>
            ) : (
              <Button
                fullWidth
                onClick={() => {
                  close();
                  router.push("/checkout");
                }}
              >
                Checkout
              </Button>
            )}
          </>
        )}
      </div>
    </>
  );
}
