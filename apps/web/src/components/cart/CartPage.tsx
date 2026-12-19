"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck, Info, ShoppingCart, Truck } from "lucide-react";
import { discountPercent, formatNaira } from "@sidi/shared";
import { Badge, Button, buttonClassName, cx, QuantityStepper } from "@sidi/ui";
import { EmptyState } from "@/components/StoreUnavailable";
import { ProductShelf } from "@/components/shelf/PopularShelf";
import { useCart, type CartKind } from "@/lib/cart";
import { useSaved } from "@/lib/saved";
import { CouponField } from "./CouponField";
import styles from "./CartPage.module.css";

/** "Cart" (and "Empty: cart") from the design. */
export function CartPage() {
  const cart = useCart();
  const saved = useSaved();
  const router = useRouter();

  if (!cart.ready) return <Heading count={null} />;

  if (cart.lines.length === 0) {
    return (
      <div className={styles.page}>
        <Heading count="0 items" />
        <EmptyState
          icon={<ShoppingCart aria-hidden strokeWidth={2} />}
          title="Your cart is empty"
          action={
            <>
              <Link href="/saved" prefetch={false} className={buttonClassName({ variant: "tonal" })}>
                View saved items
              </Link>
              <Link href="/" prefetch={false} className={buttonClassName({ variant: "primary" })}>
                Start shopping
              </Link>
            </>
          }
        >
          Add a few things and they will show up here, with your total.
        </EmptyState>
        <ProductShelf />
      </div>
    );
  }

  const { totals } = cart;
  const products = cart.lines.length;
  const couponApplied = cart.coupon && !totals.couponError;
  const hasShops = cart.groups.some((group) => group.kind === "marketplace");
  const marketplaceOnly = hasShops && !cart.groups.some((group) => group.kind === "store");
  const kindTotal = (kind: CartKind) =>
    cart.groups.filter((group) => group.kind === kind).reduce((sum, group) => sum + group.subtotal, 0);
  const kindItems = (kind: CartKind) =>
    cart.groups.filter((group) => group.kind === kind).reduce((sum, group) => sum + group.itemCount, 0);
  const checkOut = (kind: CartKind) => {
    cart.startCheckout(kind);
    router.push("/checkout");
  };

  return (
    <div className={styles.page}>
      <Heading
        count={`${products} ${products === 1 ? "product" : "products"}, ${cart.itemCount} ${
          cart.itemCount === 1 ? "item" : "items"
        }`}
      />
      <div className={styles.columns}>
        <div className={styles.left}>
          {cart.mixed && (
            <p className={styles.notice} role="note">
              <Info aria-hidden strokeWidth={2} />
              <span>
                Your cart has items from the Base Point store and from marketplace shops. They are paid for separately:
                check out one now, then the other.
              </span>
            </p>
          )}
          {cart.groups.map((group) => (
            <section
              key={group.key}
              className={styles.group}
              aria-label={group.seller ? `Sold by ${group.seller.name}` : hasShops ? "Base Point store" : undefined}
            >
              {hasShops && (
                <div className={styles.groupHead}>
                  <h2 className={styles.groupTitle}>
                    {group.seller ? `Sold by ${group.seller.name}` : "Base Point store"}
                  </h2>
                  <span className={styles.groupMeta}>
                    {group.itemCount} {group.itemCount === 1 ? "item" : "items"}, {formatNaira(group.subtotal)}
                  </span>
                </div>
              )}
              <ul className={cx(styles.card, styles.items)} aria-label="Items in your cart">
                {group.lines.map((line) => {
                  const percent = discountPercent(line.unitPrice, line.compareAtPrice ?? null);
                  const href = line.slug ? `/p/${line.slug}` : null;
                  return (
                    <li key={line.variantId} className={styles.item}>
                      <span className={styles.photo}>
                        {line.imageUrl && (
                          // eslint-disable-next-line @next/next/no-img-element -- catalogue images come from the API host
                          <img src={line.imageUrl} alt="" />
                        )}
                      </span>
                      <div className={styles.text}>
                        <p className={styles.nameRow}>
                          {href ? (
                            <Link href={href} prefetch={false} className={styles.name}>
                              {line.name}
                            </Link>
                          ) : (
                            <span className={styles.name}>{line.name}</span>
                          )}
                          {percent !== null && <Badge tone="offer">-{percent}%</Badge>}
                        </p>
                        <p className={styles.meta}>{line.unitLabel}</p>
                        <p className={styles.meta}>{formatNaira(line.unitPrice)} each</p>
                        <p className={styles.links}>
                          <button
                            type="button"
                            className={styles.saveLater}
                            onClick={() => {
                              saved.save(line.productId);
                              cart.remove(line.variantId);
                            }}
                          >
                            Save for later
                          </button>
                          <button type="button" className={styles.remove} onClick={() => cart.remove(line.variantId)}>
                            Remove
                          </button>
                        </p>
                      </div>
                      <QuantityStepper
                        quantity={line.quantity}
                        itemName={line.name}
                        onIncrement={() => cart.increment(line.variantId)}
                        onDecrement={() => cart.decrement(line.variantId)}
                      />
                      <span className={styles.lineTotal}>{formatNaira(line.unitPrice * line.quantity)}</span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {!marketplaceOnly && (
            <section className={cx(styles.card, styles.promo)} aria-labelledby="promo-heading">
              <h2 id="promo-heading" className={styles.promoTitle}>
                Promo code
              </h2>
              <CouponField layout="page" />
              {hasShops && <p className={styles.fine}>Promo codes apply to store items only.</p>}
            </section>
          )}
        </div>

        <aside className={cx(styles.card, styles.summary)} aria-labelledby="summary-heading">
          <h2 id="summary-heading" className={styles.summaryTitle}>
            Order summary
          </h2>
          {cart.mixed ? (
            <>
              <dl className={styles.rows}>
                <div>
                  <dt>
                    Base Point store ({kindItems("store")} {kindItems("store") === 1 ? "item" : "items"})
                  </dt>
                  <dd>{formatNaira(kindTotal("store"))}</dd>
                </div>
                <div>
                  <dt>
                    Marketplace ({kindItems("marketplace")} {kindItems("marketplace") === 1 ? "item" : "items"})
                  </dt>
                  <dd>{formatNaira(kindTotal("marketplace"))}</dd>
                </div>
              </dl>
              <Button fullWidth onClick={() => checkOut("store")}>
                Check out store items
              </Button>
              <Button fullWidth variant="secondary" onClick={() => checkOut("marketplace")}>
                Check out marketplace items
              </Button>
              <p className={styles.fine}>
                Delivery is added at checkout: by distance for store items, and per shop for marketplace items.
              </p>
            </>
          ) : (
            <>
              <dl className={styles.rows}>
                <div>
                  <dt>
                    Subtotal ({cart.itemCount} {cart.itemCount === 1 ? "item" : "items"})
                  </dt>
                  <dd>{formatNaira(totals.subtotal)}</dd>
                </div>
                {couponApplied && (
                  <div>
                    <dt>Coupon {cart.coupon!.code}</dt>
                    <dd className={styles.saving}>{formatNaira(-totals.discount)}</dd>
                  </div>
                )}
                <div>
                  <dt>Delivery fee</dt>
                  <dd className={styles.muted}>At checkout</dd>
                </div>
              </dl>
              <div className={styles.total}>
                <span>Estimated total</span>
                <strong>{formatNaira(totals.total)}</strong>
              </div>
              <Link
                href="/checkout"
                prefetch={false}
                className={buttonClassName({ variant: "primary", fullWidth: true })}
              >
                Checkout
              </Link>
              <p className={styles.fine}>
                {marketplaceOnly
                  ? "Each shop sends its own parcel, so delivery is charged per shop and added at checkout."
                  : "Delivery fee depends on your address and is added at checkout. Items sold by weight are priced at packing; we refund any difference."}
              </p>
            </>
          )}
          <ul className={styles.reassurance}>
            <li>
              <CircleCheck aria-hidden strokeWidth={2} />
              Pay by card, bank transfer or mobile money
            </li>
            <li>
              <Truck aria-hidden strokeWidth={2} />
              {marketplaceOnly
                ? "Delivered by dispatch rider, one parcel per shop"
                : "Delivered from the Base Point store, or pick it up"}
            </li>
          </ul>
        </aside>
      </div>

      <div className={styles.shelf}>
        <ProductShelf
          title="You might also need"
          linkLabel=""
          exclude={[...new Set(cart.lines.map((line) => line.productId))]}
        />
      </div>
    </div>
  );
}

function Heading({ count }: { count: string | null }) {
  return (
    <div className={styles.heading}>
      <div className={styles.title}>
        <h1>Your cart</h1>
        {count && <span className={styles.count}>{count}</span>}
      </div>
      <Link href="/" prefetch={false} className={styles.continue}>
        Continue shopping
      </Link>
    </div>
  );
}
