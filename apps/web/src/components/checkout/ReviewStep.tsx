"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CircleCheck, Clock, Store, Truck, User } from "lucide-react";
import {
  DELIVERY_ETA_MINUTES,
  PICKUP_READY_MINUTES,
  formatNaira,
  type PaymentMethod,
  type QuoteDto,
  type SavedAddressDto,
  type ShopperDto,
} from "@sidi/shared";
import { Button, OptionCard, cx } from "@sidi/ui";
import { ApiError, storeApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { formatAddress, formatPhone, selectedAddress, useCheckout } from "@/lib/checkout";
import { useQuote } from "@/lib/useQuote";
import { OrderSummary } from "./OrderSummary";
import styles from "./Checkout.module.css";

type MethodSwitch = keyof QuoteDto["paymentMethods"];

const PAYMENT_METHODS: { value: PaymentMethod; setting: MethodSwitch; title: string; description: string }[] = [
  { value: "card", setting: "card", title: "Card", description: "Pay with your debit or credit card." },
  {
    value: "bank_transfer",
    setting: "bankTransfer",
    title: "Bank transfer",
    description: "Pay into a one-time account number. Confirmed automatically.",
  },
  {
    value: "mobile_money",
    setting: "mobileMoney",
    title: "Mobile money",
    description: "Pay from your mobile money wallet.",
  },
];

/** "Pay on delivery" appears only when every item in the cart allows it (and it's on in Settings). */
function payOnDelivery(delivery: boolean) {
  return {
    value: "pay_on_delivery" as PaymentMethod,
    title: delivery ? "Pay on delivery" : "Pay at pickup",
    description: delivery
      ? "Pay the rider by bank transfer or card (POS) when your order arrives. No cash on delivery. Shown because every item in your cart allows it."
      : "Pay by transfer, card or cash when you collect your order. Shown because every item in your cart allows it.",
  };
}

function withoutId<T extends { id?: string }>({ id: _id, ...rest }: T): Omit<T, "id"> {
  return rest;
}

/** "Checkout 2: Review and pay" from the design. */
export function ReviewStep({
  shopper,
  savedAddresses,
}: {
  shopper: ShopperDto | null;
  savedAddresses: SavedAddressDto[];
}) {
  const router = useRouter();
  const cart = useCart();
  const checkout = useCheckout();
  const { quote, error: quoteError, loading } = useQuote(checkout, savedAddresses);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const marketplace = cart.checkoutKind === "marketplace";
  // Marketplace items are always delivered.
  const delivery = marketplace || checkout.fulfillment === "delivery";
  const address = selectedAddress(checkout, savedAddresses);
  const ready = cart.ready && checkout.ready;
  const missingStep = ready && (cart.checkoutLines.length === 0 || (delivery && !address));

  // Step 1 isn't complete (e.g. a refresh after the session ended): go back to it.
  useEffect(() => {
    if (missingStep && !submitting) router.replace("/checkout");
  }, [missingStep, submitting, router]);

  // Back from Paystack: this order is already placed, so show its payment instead of placing it again.
  const pending = checkout.ready ? checkout.pendingPayment : null;
  useEffect(() => {
    if (pending && !submitting) router.replace(`/checkout/callback?reference=${encodeURIComponent(pending.reference)}`);
  }, [pending, submitting, router]);
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  // Methods switched on in Settings; until the quote is in, show the usual three.
  const methods = [
    ...PAYMENT_METHODS.filter((method) => !quote || quote.paymentMethods[method.setting]),
    ...(quote?.payOnDeliveryAvailable ? [payOnDelivery(delivery)] : []),
  ];
  const chosen = methods.some((method) => method.value === checkout.paymentMethod)
    ? checkout.paymentMethod
    : (methods[0]?.value ?? checkout.paymentMethod);
  const payLater = chosen === "pay_on_delivery";

  // The chosen method is no longer offered (cart changed, or switched off): fall back to the first.
  useEffect(() => {
    if (quote && chosen !== checkout.paymentMethod) checkout.update({ paymentMethod: chosen });
  }, [quote, chosen, checkout]);

  if (!ready || missingStep || (pending && !submitting)) return null;

  const contactName = shopper?.fullName ?? address?.fullName ?? checkout.contact.fullName;
  const contactPhone = shopper?.phone ?? address?.phone ?? checkout.contact.phone;

  const pay = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const order = await storeApi.createOrder({
        fulfillmentType: delivery ? "delivery" : "pickup",
        branchId: delivery ? undefined : checkout.pickupBranch?.id,
        lines: cart.checkoutLines.map((line) => ({ variantId: line.variantId, quantity: line.quantity })),
        // Only send a code the server accepted, so the order matches the total on screen.
        couponCode: quote?.coupon?.code,
        paymentMethod: chosen,
        note: delivery ? checkout.note.trim() || undefined : undefined,
        customer: { fullName: contactName, phone: contactPhone },
        ...(delivery && address
          ? address.id
            ? { addressId: address.id }
            : { address: { ...withoutId(address), isDefault: checkout.newAddress?.isDefault } }
          : {}),
      });
      if (order.paymentReference)
        checkout.rememberPayment({ reference: order.paymentReference, orderNumber: order.orderNumber });
      if (order.paymentUrl) {
        // The cart is kept until Paystack confirms, so a cancelled payment loses nothing.
        window.location.assign(order.paymentUrl);
        return;
      }
      if (order.paymentReference) {
        // The order is saved but Paystack couldn't be reached: the next page offers "Try again".
        router.push(`/checkout/callback?reference=${encodeURIComponent(order.paymentReference)}`);
        return;
      }
      // Pay on delivery (straight to the branch), or payments not switched on (the order waits for payment).
      cart.clear();
      checkout.reset();
      router.push(shopper ? `/order-confirmed?order=${order.orderNumber}` : `/checkout/done/${order.orderNumber}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "We couldn't place your order. Please try again.");
      setSubmitting(false);
    }
  };

  const total = quote?.total ?? cart.totals.total;
  const blocked = Boolean(quoteError) || (quote?.lines.some((line) => !line.available) ?? false);

  return (
    <>
      <div className={styles.form}>
        <h1 className={styles.heading}>Review and pay</h1>

        <section className={styles.card} aria-labelledby="details-heading">
          <div className={styles.cardHead}>
            <h2 id="details-heading" className={styles.cardTitle}>
              {delivery ? "Delivery details" : "Pickup details"}
            </h2>
            <button type="button" className={styles.textLink} onClick={() => router.push("/checkout")}>
              Edit
            </button>
          </div>
          <div className={styles.detail}>
            <span className={styles.detailIcon}>
              {delivery ? <Truck aria-hidden strokeWidth={2} /> : <Store aria-hidden strokeWidth={2} />}
            </span>
            <span className={styles.detailText}>
              <strong>
                {delivery && address
                  ? `Delivery to ${address.name || address.label}`
                  : `Pickup from ${checkout.pickupBranch?.label ?? "Base Point"}`}
              </strong>
              {delivery && address && <span>{formatAddress(address)}</span>}
            </span>
          </div>
          <div className={styles.detail}>
            <span className={styles.detailIcon}>
              <Clock aria-hidden strokeWidth={2} />
            </span>
            <span className={styles.detailText}>
              <strong>
                {delivery
                  ? `Arrives in about ${DELIVERY_ETA_MINUTES.min} to ${DELIVERY_ETA_MINUTES.max} minutes`
                  : `Ready in about ${PICKUP_READY_MINUTES} minutes`}
              </strong>
              <span>{delivery ? "Counted from when your order is packed" : "We'll text you when it's ready"}</span>
            </span>
          </div>
          <div className={styles.detail}>
            <span className={styles.detailIcon}>
              <User aria-hidden strokeWidth={2} />
            </span>
            <span className={styles.detailText}>
              <strong>{contactName}</strong>
              <span>{formatPhone(contactPhone)}</span>
            </span>
          </div>
        </section>

        <section className={styles.card} aria-labelledby="payment-heading">
          <h2 id="payment-heading" className={styles.cardTitle}>
            Payment method
          </h2>
          <div role="radiogroup" aria-labelledby="payment-heading" style={{ display: "contents" }}>
            {methods.map((method) => (
              <OptionCard
                key={method.value}
                name="payment"
                value={method.value}
                checked={chosen === method.value}
                onChange={(value) => checkout.update({ paymentMethod: value as PaymentMethod })}
                title={method.title}
                description={method.description}
              />
            ))}
          </div>
          <p className={cx(styles.note, styles.noteMuted)}>
            <CircleCheck aria-hidden strokeWidth={2} />
            Payments are handled by our secure payment partner. We never store your full card details.
          </p>
        </section>
      </div>

      <OrderSummary
        quote={quote}
        loading={loading}
        fulfillment={delivery ? "delivery" : "pickup"}
        onEditCart={cart.open}
        action={
          <>
            {(error || quoteError) && (
              <p className={cx(styles.note, styles.noteError)} role="alert">
                <AlertCircle aria-hidden strokeWidth={2} />
                {error ?? quoteError}
              </p>
            )}
            <Button fullWidth onClick={pay} disabled={submitting || loading || !quote || blocked}>
              {submitting
                ? payLater
                  ? "Placing your order…"
                  : "Opening secure payment…"
                : payLater
                  ? "Place order"
                  : `Pay ${formatNaira(total)}`}
            </Button>
          </>
        }
        footnote={
          <p className={cx(styles.fine, styles.center)}>
            {payLater ? "By placing your order" : "By paying"}, you agree to our Terms and Refund policy.
          </p>
        }
      />
    </>
  );
}
