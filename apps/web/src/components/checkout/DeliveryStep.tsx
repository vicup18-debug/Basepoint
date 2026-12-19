"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Clock, Plus, ShoppingCart, Truck } from "lucide-react";
import {
  DELIVERY_ETA_MINUTES,
  PICKUP_READY_MINUTES,
  formatNaira,
  type PickupBranchDto,
  type SavedAddressDto,
  type ShopperDto,
} from "@sidi/shared";
import { Button, OptionCard, PhoneField, TextField, buttonClassName, cx } from "@sidi/ui";
import { storeApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { formatAddress, formatPhone, useCheckout, type NewAddress } from "@/lib/checkout";
import { useQuote } from "@/lib/useQuote";
import { EmptyState } from "../StoreUnavailable";
import { AddressForm } from "./AddressForm";
import { OrderSummary } from "./OrderSummary";
import styles from "./Checkout.module.css";

const PHONE_PATTERN = /^(\+?234|0)?[789][01]\d{8}$/;

/** "Checkout 1: Delivery" from the design. */
export function DeliveryStep({
  shopper,
  savedAddresses,
}: {
  shopper: ShopperDto | null;
  savedAddresses: SavedAddressDto[];
}) {
  const router = useRouter();
  const cart = useCart();
  const checkout = useCheckout();
  const { quote, error, errorCode, loading } = useQuote(checkout, savedAddresses);
  // The address being added or edited: a saved one has its id (edits go to the account).
  const [editing, setEditing] = useState<{ id?: string; values: Partial<NewAddress> } | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [branches, setBranches] = useState<PickupBranchDto[] | null>(null);
  const lastDeliveryFee = useRef<number | null>(null);
  const [waitingToContinue, setWaitingToContinue] = useState(false);
  const { update, ready, addressChoice, newAddress, pickupBranch } = checkout;
  // Marketplace items are always delivered, one parcel per shop: there is no pickup for them.
  const marketplace = cart.checkoutKind === "marketplace";
  const fulfillment = marketplace ? "delivery" : checkout.fulfillment;

  // "Choose a branch": nearest first from the chosen address; the closest is picked to start with.
  const fromKey =
    addressChoice && addressChoice !== "new"
      ? `id:${addressChoice}`
      : newAddress?.latitude !== undefined && newAddress?.longitude !== undefined
        ? `at:${newAddress.latitude},${newAddress.longitude}`
        : "";
  useEffect(() => {
    if (!ready || fulfillment !== "pickup") return;
    let cancelled = false;
    const from = fromKey.startsWith("id:")
      ? { addressId: fromKey.slice(3) }
      : fromKey.startsWith("at:")
        ? (() => {
            const [latitude, longitude] = fromKey.slice(3).split(",").map(Number);
            return { latitude, longitude };
          })()
        : {};
    storeApi
      .pickupBranches(from)
      .then((list) => {
        if (cancelled) return;
        setBranches(list);
        if (!list.some((branch) => branch.id === pickupBranch?.id)) {
          const pick = list.find((branch) => branch.closest) ?? list[0];
          if (pick) update({ pickupBranch: { id: pick.id, label: pick.label } });
        }
      })
      .catch(() => !cancelled && setBranches([]));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run only when where we measure from changes
  }, [ready, fulfillment, fromKey]);

  // Preselect the shopper's default address the first time they arrive.
  useEffect(() => {
    if (!ready || addressChoice) return;
    const preferred = savedAddresses.find((address) => address.isDefault) ?? savedAddresses[0];
    if (preferred) update({ addressChoice: preferred.id });
  }, [ready, addressChoice, savedAddresses, update]);

  const closeForm = useCallback(() => setEditing(null), []);

  const saveAddress = async (address: NewAddress) => {
    if (editing?.id) {
      await storeApi.updateAddress(editing.id, address);
      update({ addressChoice: editing.id });
      router.refresh();
    } else if (shopper) {
      // Signed in: new addresses go straight into the account.
      const saved = await storeApi.addAddress(address);
      update({ addressChoice: saved.id, newAddress: null });
      router.refresh();
    } else {
      update({ newAddress: address, addressChoice: "new" });
    }
    setEditing(null);
  };

  const deleteAddress = async () => {
    if (editing?.id) {
      await storeApi.deleteAddress(editing.id);
      if (addressChoice === editing.id) update({ addressChoice: null });
      router.refresh();
    } else {
      update({ newAddress: null, addressChoice: null });
    }
    setEditing(null);
  };

  // "Continue to payment" pressed while the order was still being priced.
  useEffect(() => {
    if (!waitingToContinue || loading) return;
    setWaitingToContinue(false);
    const button = document.getElementById("continue-to-payment");
    button?.click();
  }, [waitingToContinue, loading]);

  if (!cart.ready || !checkout.ready) return null;
  if (cart.checkoutLines.length === 0) {
    return (
      <div style={{ gridColumn: "1 / -1" }}>
        <EmptyState
          icon={<ShoppingCart aria-hidden strokeWidth={2} />}
          title="Your cart is empty"
          action={
            <Link href="/" className={buttonClassName({ variant: "primary", size: "medium" })}>
              Start shopping
            </Link>
          }
        >
          Add a few things, then come back to check out.
        </EmptyState>
      </div>
    );
  }

  const delivery = fulfillment === "delivery";
  const outsideArea = delivery && errorCode === "outside_delivery_area";
  // "We are closed for today": the branch packs it when it opens.
  const closed = quote?.afterHours ?? null;
  const opening = closed ? `${closed.opensAt} ${closed.day}` : "";

  const hasAddress = Boolean(
    checkout.addressChoice &&
      (checkout.addressChoice === "new"
        ? checkout.newAddress
        : savedAddresses.some((a) => a.id === checkout.addressChoice)),
  );
  const contactValid =
    Boolean(shopper) ||
    (checkout.contact.fullName.trim().length >= 2 && PHONE_PATTERN.test(checkout.contact.phone.replace(/\s/g, "")));
  const unavailable = quote?.lines.some((line) => !line.available) ?? false;
  const blocker =
    delivery && !hasAddress
      ? "Add a delivery address to continue."
      : outsideArea
        ? marketplace
          ? "We don't deliver marketplace items to this address yet. Choose another address."
          : "We don't deliver to this address yet. Switch to pickup or choose another address."
        : !delivery && !contactValid
          ? "Add your name and phone number so we can tell you when it's ready."
          : unavailable
            ? "Some items don't have enough stock. Reduce or remove them in your cart."
            : error;

  const continueToPayment = () => {
    if (loading || (!quote && !error)) {
      // Still pricing the order: carry on as soon as the quote is in.
      setWaitingToContinue(true);
      return;
    }
    if (blocker || !quote) {
      setShowErrors(true);
      return;
    }
    router.push("/checkout/review");
  };

  // Keep showing the delivery fee on the Delivery card after switching to pickup.
  if (quote?.distanceKm != null && delivery) lastDeliveryFee.current = quote.deliveryFee;
  const deliveryMeta = marketplace
    ? "Per shop"
    : lastDeliveryFee.current !== null
      ? formatNaira(lastDeliveryFee.current)
      : "By distance";

  return (
    <>
      <div className={styles.form}>
        <h1 className={styles.heading}>How would you like to get your order?</h1>

        {closed && (
          <div className={cx(styles.notice, styles.noticeWide)} role="status">
            <Clock aria-hidden strokeWidth={2} />
            <div>
              <p className={styles.noticeTitle}>
                {closed.when === "today" ? "We are not open yet" : "We are closed for today"}
              </p>
              <p className={styles.noticeText}>
                You can still order now. {quote?.branchName} branch will pack it when we open at {opening}
                {delivery
                  ? `, and it should reach you about ${DELIVERY_ETA_MINUTES.min} to ${DELIVERY_ETA_MINUTES.max} minutes later.`
                  : `, ready to collect from ${closed.readyAt}.`}
              </p>
            </div>
          </div>
        )}

        <section className={styles.card} aria-label="Delivery or pickup">
          <div className={styles.methods} role="radiogroup" aria-label="Delivery or pickup">
            <OptionCard
              name="fulfillment"
              value="delivery"
              checked={delivery}
              onChange={() => update({ fulfillment: "delivery" })}
              title="Delivery"
              description={
                closed
                  ? `Delivered ${closed.day === "tomorrow" ? "tomorrow morning" : closed.day}, after we open at ${closed.opensAt}.`
                  : marketplace
                    ? "Each shop sends its own parcel by dispatch rider, so you may get more than one delivery."
                    : "Our riders bring it to your door, usually within the hour."
              }
              meta={deliveryMeta}
            />
            {!marketplace && (
              <OptionCard
                name="fulfillment"
                value="pickup"
                checked={!delivery}
                onChange={() => update({ fulfillment: "pickup" })}
                title="Pickup"
                description={
                  closed
                    ? `Ready to collect from ${closed.readyAt} ${closed.day}.`
                    : `Collect it from a Base Point branch. Ready in about ${PICKUP_READY_MINUTES} minutes.`
                }
                meta="Free"
              />
            )}
          </div>
        </section>

        {delivery ? (
          <section className={styles.card} aria-labelledby="address-heading">
            <h2 id="address-heading" className={styles.cardTitle}>
              Delivery address
            </h2>
            <div role="radiogroup" aria-labelledby="address-heading" style={{ display: "contents" }}>
              {savedAddresses.map((address) => (
                <OptionCard
                  key={address.id}
                  name="address"
                  value={address.id}
                  checked={checkout.addressChoice === address.id}
                  onChange={(value) => update({ addressChoice: value })}
                  title={address.name ?? address.label}
                  description={`${formatAddress({ line1: address.line1, area: address.area ?? "", city: address.city })}. ${formatPhone(address.phone)}`}
                  meta="Edit"
                  metaLabel={`Edit ${address.name ?? address.label} address`}
                  onMetaClick={() =>
                    setEditing({
                      id: address.id,
                      values: {
                        label: address.label,
                        name: address.name ?? undefined,
                        fullName: address.fullName,
                        phone: formatPhone(address.phone).replace(/^0/, ""),
                        line1: address.line1,
                        area: address.area ?? "",
                        city: address.city,
                        landmark: address.landmark ?? undefined,
                        latitude: address.latitude ?? undefined,
                        longitude: address.longitude ?? undefined,
                        isDefault: address.isDefault,
                      },
                    })
                  }
                />
              ))}
              {checkout.newAddress && (
                <OptionCard
                  name="address"
                  value="new"
                  checked={checkout.addressChoice === "new"}
                  onChange={() => update({ addressChoice: "new" })}
                  title={checkout.newAddress.name || checkout.newAddress.label}
                  description={`${formatAddress(checkout.newAddress)}. ${formatPhone(checkout.newAddress.phone)}`}
                  meta="Edit"
                  metaLabel="Edit new address"
                  onMetaClick={() => setEditing({ values: checkout.newAddress ?? {} })}
                />
              )}
            </div>
            <button
              type="button"
              className={cx(styles.textLink, styles.addLink)}
              onClick={() => setEditing({ values: {} })}
            >
              <Plus aria-hidden strokeWidth={2.25} />
              Add a new address
            </button>
            {outsideArea && hasAddress ? (
              <div className={styles.notice} role="alert">
                <AlertCircle aria-hidden strokeWidth={2} />
                <div>
                  <p className={styles.noticeTitle}>
                    {marketplace ? "We can't deliver there yet" : outsideTitle(error)}
                  </p>
                  <p className={styles.noticeText}>{marketplace ? error : outsideText(error)}</p>
                  {!marketplace && (
                    <button
                      type="button"
                      className={styles.noticeLink}
                      onClick={() => update({ fulfillment: "pickup" })}
                    >
                      Switch to pickup
                    </button>
                  )}
                </div>
              </div>
            ) : (
              quote?.distanceKm != null &&
              hasAddress && (
                <p className={styles.note}>
                  <Truck aria-hidden strokeWidth={2} />
                  {closed
                    ? `${quote.distanceKm}km from ${quote.branchName} branch. Delivery is ${formatNaira(quote.deliveryFee)}, sent out after we open ${closed.day}.`
                    : `${quote.distanceKm}km from the store. Delivery is ${formatNaira(quote.deliveryFee)} and should arrive in about ${DELIVERY_ETA_MINUTES.min} to ${DELIVERY_ETA_MINUTES.max} minutes.`}
                </p>
              )
            )}
          </section>
        ) : (
          <section className={styles.card} aria-labelledby="pickup-heading">
            <h2 id="pickup-heading" className={styles.cardTitle}>
              Choose a branch
            </h2>
            <div role="radiogroup" aria-labelledby="pickup-heading" style={{ display: "contents" }}>
              {(branches ?? []).map((branch) => (
                <OptionCard
                  key={branch.id}
                  name="branch"
                  value={branch.id}
                  checked={checkout.pickupBranch?.id === branch.id}
                  onChange={() => update({ pickupBranch: { id: branch.id, label: branch.label } })}
                  title={branch.label}
                  description={
                    branch.distanceKm !== null
                      ? `${branch.distanceKm}km from your address. ${branch.hoursLabel}.`
                      : `${branch.address}. ${branch.hoursLabel}.`
                  }
                  meta={branch.closest ? "Closest" : undefined}
                />
              ))}
            </div>
            {branches?.length === 0 && (
              <p className={cx(styles.note, styles.noteError)} role="alert">
                <AlertCircle aria-hidden strokeWidth={2} />
                We couldn&apos;t load our branches. Refresh to try again.
              </p>
            )}
            <p className={styles.note}>
              <Clock aria-hidden strokeWidth={2} />
              We will text you when your order is packed and ready. Bring your order number.
            </p>
            {!shopper && (
              <div className={styles.contactRow}>
                <TextField
                  label="Full name"
                  placeholder="For example: Ada Okafor"
                  autoComplete="name"
                  value={checkout.contact.fullName}
                  onChange={(event) => update({ contact: { ...checkout.contact, fullName: event.target.value } })}
                  error={showErrors && checkout.contact.fullName.trim().length < 2 ? "Enter your name." : null}
                />
                <PhoneField
                  label="Phone number"
                  placeholder="803 123 4567"
                  value={checkout.contact.phone}
                  onChange={(event) => update({ contact: { ...checkout.contact, phone: event.target.value } })}
                  helper="We text your pickup updates here."
                  error={
                    showErrors && !PHONE_PATTERN.test(checkout.contact.phone.replace(/\s/g, ""))
                      ? "Enter a valid phone number."
                      : null
                  }
                />
              </div>
            )}
          </section>
        )}

        {delivery && (
          <section className={styles.card}>
            <TextField
              label="Delivery note (optional)"
              placeholder="For example: call me when you get to the gate"
              value={checkout.note}
              maxLength={500}
              onChange={(event) => update({ note: event.target.value })}
            />
          </section>
        )}
      </div>

      <OrderSummary
        quote={quote}
        loading={loading}
        fulfillment={fulfillment}
        onEditCart={cart.open}
        action={
          <>
            {showErrors && blocker && (
              <p className={cx(styles.note, styles.noteError)} role="alert">
                <AlertCircle aria-hidden strokeWidth={2} />
                {blocker}
              </p>
            )}
            <Button
              id="continue-to-payment"
              fullWidth
              onClick={continueToPayment}
              aria-disabled={Boolean(blocker) || undefined}
            >
              {waitingToContinue ? "Checking your order…" : "Continue to payment"}
            </Button>
          </>
        }
      />

      {editing && (
        <AddressForm
          initial={editing.values}
          onCancel={closeForm}
          onSave={saveAddress}
          onDelete={editing.id || editing.values.line1 ? deleteAddress : undefined}
          onSwitchToPickup={marketplace ? undefined : () => update({ fulfillment: "pickup" })}
          deliveryOnly={marketplace}
        />
      )}
    </>
  );
}

/** "We do not deliver to Abuja yet": the API's message is "We do not deliver to X yet. <rest>" */
function outsideTitle(message: string | null): string {
  const match = message?.match(/^(We do not deliver to [^.]+ yet)\./);
  return match?.[1] ?? "This address is outside our delivery area";
}

function outsideText(message: string | null): string {
  const match = message?.match(/^We do not deliver to [^.]+ yet\. (.+)$/);
  return match?.[1] ?? "You can still order and pick up from a Base Point branch.";
}
