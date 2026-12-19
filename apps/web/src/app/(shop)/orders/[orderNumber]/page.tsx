import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin, Store, Truck } from "lucide-react";
import { formatNaira, type OrderDetailDto } from "@sidi/shared";
import { Badge, buttonClassName } from "@sidi/ui";
import { SignInPrompt } from "@/components/auth/SignInPrompt";
import { OrderActions } from "@/components/orders/OrderActions";
import { Tracker } from "@/components/orders/Tracker";
import { ApiError, safely } from "@/lib/api";
import { formatPlaced } from "@/lib/format";
import { serverApi } from "@/lib/server-api";
import styles from "@/components/orders/OrderDetail.module.css";

type Props = { params: Promise<{ orderNumber: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { orderNumber } = await params;
  return { title: `Order ${orderNumber.toUpperCase()}` };
}

/** "Order tracking". */
function ItemList({ list }: { list: OrderDetailDto["items"] }) {
  return (
    <ul className={styles.items}>
      {list.map((item) => (
        <li key={item.variantId}>
          <span className={styles.photo}>
            {item.imageUrl && (
              // eslint-disable-next-line @next/next/no-img-element -- catalogue images come from the API host
              <img src={item.imageUrl} alt="" />
            )}
          </span>
          <span className={styles.itemText}>
            {item.productSlug ? (
              <Link href={`/p/${item.productSlug}`} prefetch={false} className={styles.itemName}>
                {item.name}
              </Link>
            ) : (
              <span className={styles.itemName}>{item.name}</span>
            )}
            <span className={styles.itemMeta}>{item.quantityLabel}</span>
          </span>
          <span className={styles.itemPrice}>{formatNaira(item.lineTotal)}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function OrderPage({ params }: Props) {
  const { orderNumber } = await params;
  const me = await safely(serverApi.me());
  if (!me?.shopper) {
    return (
      <div className={styles.page}>
        <SignInPrompt
          title={`Sign in to see order ${orderNumber.toUpperCase()}`}
          text="Sign in with the phone number you ordered with."
          next={`/orders/${orderNumber}`}
        />
      </div>
    );
  }
  const order = await serverApi.order(orderNumber).catch((error: unknown) => {
    if (error instanceof ApiError && error.status === 404) notFound();
    throw error;
  });
  const items = `${order.itemCount} ${order.itemCount === 1 ? "item" : "items"}`;
  const placed = formatPlaced(order.placedAt).replace(", ", " at ");
  const delivery = order.fulfillmentType === "delivery";

  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
          <Link href="/orders" prefetch={false}>
            Orders
          </Link>
          <span aria-hidden>/</span>
          <span aria-current="page">{order.orderNumber}</span>
        </nav>
        <div className={styles.titleRow}>
          <h1 className={styles.title}>Order {order.orderNumber}</h1>
          <Badge tone={order.statusTone}>{order.statusLabel}</Badge>
        </div>
        <p className={styles.sub}>
          Placed {placed}. {items}.
        </p>
      </div>

      <div className={styles.columns}>
        <div className={styles.column}>
          <section className={styles.card} aria-labelledby="progress-heading">
            <div className={styles.cardHead}>
              <h2 id="progress-heading" className={styles.cardTitle}>
                Order progress
              </h2>
              {order.etaLabel && <span className={styles.eta}>{order.etaLabel}</span>}
            </div>
            <Tracker steps={order.steps} />
          </section>

          {delivery && order.rider && (
            <section className={styles.card} aria-label="Your rider">
              <div className={styles.person}>
                <span className={styles.avatar}>
                  <Truck aria-hidden strokeWidth={2} />
                </span>
                <div className={styles.personText}>
                  <p className={styles.personTitle}>{order.rider.name} is delivering your order</p>
                  {order.deliveringTo && <p className={styles.personSub}>Delivering to {order.deliveringTo}</p>}
                </div>
                <a href={`tel:${order.rider.phone}`} className={buttonClassName({ variant: "tonal", size: "medium" })}>
                  Call rider
                </a>
              </div>
            </section>
          )}
          {delivery && !order.rider && order.deliveringTo && (
            <section className={styles.card} aria-label="Delivery address">
              <div className={styles.person}>
                <span className={styles.avatar}>
                  <MapPin aria-hidden strokeWidth={2} />
                </span>
                <div className={styles.personText}>
                  <p className={styles.personTitle}>Delivering to {order.deliveringTo}</p>
                  <p className={styles.personSub}>We will text you when a rider has your order.</p>
                </div>
              </div>
            </section>
          )}
          {!delivery && order.pickupBranch && (
            <section className={styles.card} aria-label="Pickup branch">
              <div className={styles.person}>
                <span className={styles.avatar}>
                  <Store aria-hidden strokeWidth={2} />
                </span>
                <div className={styles.personText}>
                  <p className={styles.personTitle}>Pickup from {order.pickupBranch.label}</p>
                  <p className={styles.personSub}>
                    {order.pickupBranch.address}. {order.pickupBranch.hoursLabel}.
                  </p>
                </div>
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    `${order.pickupBranch.label}, ${order.pickupBranch.address}`,
                  )}`}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClassName({ variant: "tonal", size: "medium" })}
                >
                  Directions
                </a>
              </div>
            </section>
          )}
        </div>

        <div className={styles.column}>
          <section className={styles.card} aria-labelledby="items-heading">
            <h2 id="items-heading" className={styles.cardTitle}>
              Items
            </h2>
            {order.parcels.length > 0 ? (
              order.parcels.map((parcel) => (
                <div key={parcel.number} className={styles.parcel}>
                  <div className={styles.parcelHead}>
                    <span className={styles.parcelName}>Sold by {parcel.shopName}</span>
                    <Badge tone={parcel.statusTone}>{parcel.statusLabel}</Badge>
                  </div>
                  <ItemList list={parcel.items} />
                  <p className={styles.parcelMeta}>
                    Parcel {parcel.number} · Delivery {formatNaira(parcel.deliveryFee)}
                  </p>
                </div>
              ))
            ) : (
              <ItemList list={order.items} />
            )}
            <dl className={styles.rows}>
              <div>
                <dt>Subtotal</dt>
                <dd>{formatNaira(order.subtotal)}</dd>
              </div>
              {order.discount > 0 && (
                <div>
                  <dt>{order.couponCode ? `Coupon ${order.couponCode}` : "Discount"}</dt>
                  <dd className={styles.saving}>{formatNaira(-order.discount)}</dd>
                </div>
              )}
              {delivery ? (
                <div>
                  <dt>Delivery{order.distanceKm !== null ? ` (${order.distanceKm}km)` : ""}</dt>
                  <dd>{formatNaira(order.deliveryFee)}</dd>
                </div>
              ) : (
                <div>
                  <dt>Pickup</dt>
                  <dd className={styles.saving}>Free</dd>
                </div>
              )}
              <div className={styles.totalRow}>
                <dt>{order.paymentLabel}</dt>
                <dd>{formatNaira(order.total)}</dd>
              </div>
            </dl>
            {order.weightNote && <p className={styles.note}>{order.weightNote}</p>}
          </section>

          <OrderActions order={order} />
        </div>
      </div>
    </div>
  );
}
