"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleCheck, Heart, House, MapPin, ShoppingCart, Tag, Truck } from "lucide-react";
import {
  DELIVERY_ETA_MINUTES,
  PICKUP_READY_MINUTES,
  discountPercent,
  formatNaira,
  type ProductDetailDto,
  type ProductDto,
  type SavedAddressDto,
} from "@sidi/shared";
import { Badge, Button, Chip, QuantityStepper, cx } from "@sidi/ui";
import { storeApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { useSaved } from "@/lib/saved";
import { useSession } from "@/lib/session";
import styles from "./ProductPage.module.css";

// PLACEHOLDER until Base Point confirms its returns policy (the design shows "[Return window]").

/** The top card (gallery, price, options, add to cart) and the "Delivery and returns" panel. */
export function ProductDetail({ detail }: { detail: ProductDetailDto }) {
  const { product } = detail;
  const cart = useCart();
  const saved = useSaved();
  const { shopper } = useSession();

  const defaultVariant = detail.variants.find((variant) => variant.isDefault) ?? detail.variants[0];
  const [variantId, setVariantId] = useState(defaultVariant?.id ?? product.variantId);
  const [photo, setPhoto] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const variant = detail.variants.find((item) => item.id === variantId) ?? defaultVariant;

  // What goes in the cart: the product as the chosen option.
  const chosen: ProductDto = useMemo(() => {
    if (!variant) return product;
    const unitLabel =
      detail.optionLabel && variant.optionValue && !variant.unitLabel.includes(variant.optionValue)
        ? `${variant.optionValue}, ${variant.unitLabel.charAt(0).toLowerCase()}${variant.unitLabel.slice(1)}`
        : variant.unitLabel;
    return {
      ...product,
      variantId: variant.id,
      unitLabel,
      price: variant.price,
      compareAtPrice: variant.compareAtPrice,
      inStock: variant.inStock,
    };
  }, [product, variant, detail.optionLabel]);

  const percent = discountPercent(chosen.price, chosen.compareAtPrice);
  const isSaved = saved.isSaved(product.id);
  const images = detail.images.length > 0 ? detail.images : [product.imageUrl].filter((url): url is string => !!url);
  const showFirstOrderOffer = !product.soldByWeight && (!shopper || shopper.isNewCustomer);

  return (
    <div className={styles.top}>
      <section className={cx(styles.card, styles.product)} aria-labelledby="product-title">
        <div className={styles.gallery}>
          <div className={styles.mainPhoto}>
            {images[photo] && (
              // eslint-disable-next-line @next/next/no-img-element -- catalogue images come from the API host
              <img src={images[photo]} alt={product.name} />
            )}
            {percent !== null && (
              <Badge tone="offer" className={styles.photoBadge}>
                -{percent}%
              </Badge>
            )}
          </div>
          {images.length > 1 && (
            <div className={styles.thumbs} role="group" aria-label="Photos">
              {images.map((url, index) => (
                <button
                  key={url}
                  type="button"
                  className={cx(styles.thumb, index === photo && styles.thumbSelected)}
                  onClick={() => setPhoto(index)}
                  aria-label={`Photo ${index + 1} of ${images.length}`}
                  aria-pressed={index === photo}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- catalogue images come from the API host */}
                  <img src={url} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className={styles.info}>
          <div className={styles.titleRow}>
            <div>
              <p className={styles.eyebrow}>
                {detail.category.name}
                {detail.subcategory && ` · ${detail.subcategory.name}`}
              </p>
              <h1 id="product-title" className={styles.title}>
                {product.name}
              </h1>
              {product.seller && <p className={styles.soldBy}>Sold by {product.seller.name}</p>}
            </div>
            <button
              type="button"
              className={cx(styles.save, isSaved && styles.saveOn)}
              onClick={() => saved.toggle(product.id)}
              aria-pressed={isSaved}
              aria-label={isSaved ? `Remove ${product.name} from saved items` : `Save ${product.name}`}
            >
              <Heart aria-hidden strokeWidth={2} fill={isSaved ? "currentColor" : "none"} />
            </button>
          </div>

          <div className={styles.priceRow}>
            <span className={cx(styles.price, chosen.compareAtPrice !== null && styles.priceOffer)}>
              {formatNaira(chosen.price)}
            </span>
            {chosen.compareAtPrice && (
              <span className={styles.was}>
                <span className="visually-hidden">was </span>
                {formatNaira(chosen.compareAtPrice)}
              </span>
            )}
            {product.soldByWeight && variant?.optionValue ? (
              <Badge tone="neutral">Approx. {variant.optionValue} pack</Badge>
            ) : (
              chosen.compareAtPrice && (
                <Badge tone="success">You save {formatNaira(chosen.compareAtPrice - chosen.price)}</Badge>
              )
            )}
          </div>

          <div>
            <Badge tone={chosen.inStock ? "success" : "neutral"}>{chosen.inStock ? "In stock" : "Out of stock"}</Badge>
          </div>

          <hr className={styles.rule} />

          {detail.optionLabel && detail.variants.length > 1 && (
            <div className={styles.options} role="radiogroup" aria-labelledby="option-label">
              <p id="option-label" className={styles.optionLabel}>
                {detail.optionLabel}
              </p>
              <div className={styles.chips}>
                {detail.variants.map((item) => (
                  <Chip
                    key={item.id}
                    role="radio"
                    aria-pressed={undefined}
                    aria-checked={item.id === variantId}
                    selected={item.id === variantId}
                    className={styles.optionChip}
                    onClick={() => setVariantId(item.id)}
                  >
                    {item.optionValue}
                  </Chip>
                ))}
              </div>
            </div>
          )}

          <div className={styles.actions}>
            <QuantityStepper
              quantity={quantity}
              itemName={product.name}
              size="large"
              className={styles.stepper}
              onIncrement={() => setQuantity((value) => Math.min(99, value + 1))}
              onDecrement={() => setQuantity((value) => Math.max(1, value - 1))}
            />
            <Button
              icon={<ShoppingCart aria-hidden strokeWidth={2} />}
              disabled={!chosen.inStock}
              onClick={() => {
                cart.add(chosen, { quantity });
                setQuantity(1);
              }}
            >
              {chosen.inStock ? "Add to cart" : "Out of stock"}
            </Button>
          </div>

          {product.soldByWeight ? (
            <p className={cx(styles.note, styles.noteBrand)}>
              <Tag aria-hidden strokeWidth={2} />
              Priced by weight. We weigh it at packing: if it comes in lighter, we refund the difference. You never pay
              more than {formatNaira(chosen.price)}.
            </p>
          ) : (
            showFirstOrderOffer && (
              <p className={cx(styles.note, styles.noteSuccess)}>
                <Tag aria-hidden strokeWidth={2} />
                New customers get 10% off their first order with BASE10
              </p>
            )
          )}
        </div>
      </section>

      <DeliveryPanel
        variantId={chosen.variantId}
        returnWindowHours={detail.returnWindowHours}
        sold={Boolean(product.seller)}
      />
    </div>
  );
}

/** "Delivery and returns": the fee to the shopper's default address, pickup, and the returns rule. */
function DeliveryPanel({
  variantId,
  returnWindowHours,
  sold,
}: {
  variantId: string;
  returnWindowHours: number | null;
  /** Sold by a marketplace shop: delivered as its own parcel, no pickup. */
  sold: boolean;
}) {
  const { shopper, openSignIn } = useSession();
  const [address, setAddress] = useState<SavedAddressDto | null>(null);
  const [fee, setFee] = useState<number | null>(null);
  // Without an address: "from ₦700", the lowest fee in Settings.
  const [minFee, setMinFee] = useState<number | null>(null);
  const returns = returnsCopy(returnWindowHours);

  useEffect(() => {
    let cancelled = false;
    storeApi
      .store()
      .then((info) => !cancelled && setMinFee(info.deliveryFee.minFee))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!shopper) {
      setAddress(null);
      return;
    }
    let cancelled = false;
    storeApi
      .addresses()
      .then((list) => !cancelled && setAddress(list.find((item) => item.isDefault) ?? list[0] ?? null))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [shopper]);

  useEffect(() => {
    if (!address) {
      setFee(null);
      return;
    }
    let cancelled = false;
    storeApi
      .quote({
        fulfillmentType: "delivery",
        lines: [{ variantId, quantity: 1 }],
        address: {
          area: address.area ?? "",
          city: address.city,
          latitude: address.latitude ?? undefined,
          longitude: address.longitude ?? undefined,
        },
      })
      .then((quote) => !cancelled && setFee(quote.deliveryFee))
      .catch(() => !cancelled && setFee(null));
    return () => {
      cancelled = true;
    };
  }, [address, variantId]);

  return (
    <aside className={cx(styles.card, styles.delivery)} aria-labelledby="delivery-heading">
      <div className={styles.deliveryHead}>
        <h2 id="delivery-heading" className={styles.eyebrowGrey}>
          Delivery and returns
        </h2>
        <div className={styles.location}>
          <MapPin aria-hidden strokeWidth={2} />
          <span>
            {address ? [address.name ?? address.label, address.area].filter(Boolean).join(", ") : "Set your location"}
          </span>
          {shopper ? (
            <a href="/account#addresses" className={styles.change}>
              Change
            </a>
          ) : (
            <button type="button" className={styles.change} onClick={() => openSignIn()}>
              Sign in
            </button>
          )}
        </div>
      </div>
      <div className={styles.deliveryRow}>
        <span className={styles.deliveryIcon}>
          <Truck aria-hidden strokeWidth={2} />
        </span>
        <div>
          <p className={styles.deliveryTitle}>
            Delivery:{" "}
            {fee !== null ? formatNaira(fee) : minFee !== null ? `from ${formatNaira(minFee)}` : "by distance"}
          </p>
          <p className={styles.deliveryText}>
            Arrives in about {DELIVERY_ETA_MINUTES.min} to {DELIVERY_ETA_MINUTES.max} minutes after your order is
            packed.
          </p>
        </div>
      </div>
      <div className={styles.deliveryRow}>
        <span className={styles.deliveryIcon}>
          <House aria-hidden strokeWidth={2} />
        </span>
        <div>
          {sold ? (
            <>
              <p className={styles.deliveryTitle}>Sent by the seller</p>
              <p className={styles.deliveryText}>
                Marketplace items are delivered to you by dispatch rider, as a separate parcel for each shop. There is
                no pickup.
              </p>
            </>
          ) : (
            <>
              <p className={styles.deliveryTitle}>Pickup in store: free</p>
              <p className={styles.deliveryText}>
                Choose a Base Point branch at checkout. Ready in about {PICKUP_READY_MINUTES} minutes.
              </p>
            </>
          )}
        </div>
      </div>
      <div className={styles.deliveryRow}>
        <span className={styles.deliveryIcon}>
          <CircleCheck aria-hidden strokeWidth={2} />
        </span>
        <div>
          <p className={styles.deliveryTitle}>{returns.title}</p>
          <p className={styles.deliveryText}>{returns.text}</p>
        </div>
      </div>
    </aside>
  );
}

/** "Returns: 7 days / Return within 7 days if it is faulty or unused." (set per product in the admin). */
function returnsCopy(hours: number | null): { title: string; text: string } {
  if (!hours) {
    return {
      title: "Returns: not returnable",
      text: "This item can't be returned. If something is wrong when it arrives, tell us and we will refund it.",
    };
  }
  if (hours < 48) {
    return {
      title: `Returns: ${hours} hours`,
      text: `Report any problem within ${hours} hours of delivery for a refund.`,
    };
  }
  const days = Math.round(hours / 24);
  return { title: `Returns: ${days} days`, text: `Return within ${days} days if it is faulty or unused.` };
}
