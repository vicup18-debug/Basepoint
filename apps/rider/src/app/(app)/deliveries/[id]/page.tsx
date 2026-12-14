"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, CircleAlert, MapPin, Package, Phone, Truck } from "lucide-react";
import { formatNaira, type CantDeliverReason, type RiderDeliveryDto } from "@sidi/shared";
import { Button, cx } from "@sidi/ui";
import { RouteMap } from "@/components/RouteMap";
import { SlideToConfirm } from "@/components/SlideToConfirm";
import { bagsLabel } from "@/components/delivery";
import { ErrorText, Gone, Loading, Note, Sheet, ui } from "@/components/ui";
import { ApiError, api, branchLabel, mapsLink, telLink } from "@/lib/api";
import { useRider } from "@/lib/rider";
import styles from "./delivery.module.css";

// Same estimate as the API: roads are about 1.3 times the straight line, 3.5 minutes a kilometre in Kaduna traffic.
const ROAD_FACTOR = 1.3;
const MIN_PER_KM = 3.5;

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** "2.8km to go · about 9 min": from the phone's location when allowed, otherwise the branch-to-door estimate. */
function useEta(delivery: RiderDeliveryDto | null): string | null {
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const lat = delivery?.dropOff.latitude ?? null;
  const lng = delivery?.dropOff.longitude ?? null;
  useEffect(() => {
    if (lat === null || lng === null || !("geolocation" in navigator)) return;
    const watch = navigator.geolocation.watchPosition(
      (position) => setHere({ lat: position.coords.latitude, lng: position.coords.longitude }),
      () => setHere(null),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [lat, lng]);
  if (!delivery) return null;
  const km = here && lat !== null && lng !== null ? haversineKm(here, { lat, lng }) * ROAD_FACTOR : delivery.distanceKm;
  if (km === null) return null;
  const minutes = Math.max(1, Math.round(km * MIN_PER_KM));
  return `${km < 10 ? km.toFixed(1) : Math.round(km)}km to go  ·  about ${minutes} min`;
}

const REASONS: { value: CantDeliverReason; label: (name: string) => string }[] = [
  { value: "not_answering", label: (name) => `${name} is not answering` },
  { value: "wrong_address", label: () => "Wrong or unclear address" },
  { value: "refused", label: (name) => `${name} refused the order` },
  { value: "other", label: () => "Something else" },
];

/** "Rider: Delivery detail" (on the way), with the "Can't deliver?" sheet. */
export default function DeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { refresh } = useRider();
  const [delivery, setDelivery] = useState<RiderDeliveryDto | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [showItems, setShowItems] = useState(false);
  const [cantDeliver, setCantDeliver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eta = useEta(delivery);

  useEffect(() => {
    api
      .delivery(id)
      .then((found) => {
        if (found.stage === "en_route" || found.stage === "problem") setDelivery(found);
        else router.replace(`/deliveries/${id}/collect`);
      })
      .catch((caught) => setGone(caught instanceof Error ? caught.message : "This delivery isn't available."));
  }, [id, router]);

  if (gone) return <Gone message={gone} />;
  if (!delivery) return <Loading />;

  const delivered = async () => {
    // Pay on delivery: "Confirm delivered" asks how the customer paid.
    if (delivery.payOnDelivery) {
      router.push(`/deliveries/${delivery.id}/delivered`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.delivered(delivery.id, { handedTo: "customer" });
      await refresh();
      router.replace("/");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't confirm the delivery. Try again.");
      setBusy(false);
    }
  };

  return (
    <main className={styles.screen}>
      <div className={styles.map}>
        <RouteMap
          pickupLabel={`Pickup: ${branchLabel(delivery.branch.name)}`}
          dropLabel={`Drop-off: ${delivery.customer.firstName}`}
        />
      </div>
      <div className={styles.overlay}>
        <button
          type="button"
          className={cx(ui.back, ui.backRaised)}
          aria-label="Back to deliveries"
          onClick={() => router.push("/")}
        >
          <ChevronLeft aria-hidden strokeWidth={2} />
        </button>
        {eta && (
          <p className={styles.eta}>
            <Truck aria-hidden strokeWidth={2} />
            {eta}
          </p>
        )}
      </div>

      <section className={styles.sheet} aria-labelledby="delivering-to">
        <span className={styles.grabber} aria-hidden />
        <div className={styles.head}>
          <div className={styles.headText}>
            <span>Delivering to</span>
            <h1 id="delivering-to">{delivery.customer.name}</h1>
          </div>
          {delivery.customer.phone && (
            <a href={telLink(delivery.customer.phone)} className={styles.round}>
              <span>
                <Phone aria-hidden strokeWidth={2} />
              </span>
              Call
            </a>
          )}
          <a href={mapsLink(delivery.dropOff)} target="_blank" rel="noreferrer" className={styles.round}>
            <span>
              <MapPin aria-hidden strokeWidth={2} />
            </span>
            Maps
          </a>
        </div>
        <div className={styles.address}>
          <MapPin aria-hidden strokeWidth={2} />
          <div>
            <strong>{delivery.dropOff.line}</strong>
            {delivery.dropOff.landmark && <span>{delivery.dropOff.landmark}</span>}
          </div>
        </div>
        {delivery.dropOff.note && <p className={styles.customerNote}>“{delivery.dropOff.note}”</p>}
        <div className={styles.items}>
          <button
            type="button"
            className={cx(styles.itemsToggle, showItems && styles.open)}
            aria-expanded={showItems}
            onClick={() => setShowItems((open) => !open)}
          >
            <Package aria-hidden strokeWidth={2} />
            <span className={styles.itemsText}>
              <strong>{bagsLabel(delivery)}</strong>
              {delivery.payOnDelivery ? (
                <span className={styles.collect}>Pay on delivery, collect {formatNaira(delivery.collect)}</span>
              ) : (
                <span className={styles.paid}>Paid online, nothing to collect</span>
              )}
            </span>
            <ChevronDown aria-hidden strokeWidth={2} />
          </button>
          {showItems && (
            <ul className={styles.lines}>
              {delivery.lines.map((line) => (
                <li key={line.name}>
                  <span>{line.name}</span>
                  <span>×{line.quantity}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        {delivery.stage === "problem" && (
          <Note tone="warning" small icon={<CircleAlert aria-hidden strokeWidth={2} />}>
            Problem reported. Staff will call you with what to do next. Keep the order safe until then.
          </Note>
        )}
        <ErrorText>{error}</ErrorText>
        <div className={styles.spacer} />
        <SlideToConfirm label="Slide when delivered" disabled={busy} onConfirm={() => void delivered()} />
        {delivery.stage !== "problem" && (
          <button type="button" className={styles.cant} onClick={() => setCantDeliver(true)}>
            Can&apos;t deliver?
          </button>
        )}
      </section>

      {cantDeliver && (
        <CantDeliverSheet
          delivery={delivery}
          onClose={() => setCantDeliver(false)}
          onReported={(updated) => {
            setDelivery(updated);
            setCantDeliver(false);
          }}
        />
      )}
    </main>
  );
}

function CantDeliverSheet({
  delivery,
  onClose,
  onReported,
}: {
  delivery: RiderDeliveryDto;
  onClose: () => void;
  onReported: (delivery: RiderDeliveryDto) => void;
}) {
  const [reason, setReason] = useState<CantDeliverReason>("not_answering");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = delivery.customer.firstName;

  const report = async () => {
    if (reason === "other" && !note.trim()) {
      setError("Tell the branch what happened.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onReported(await api.problem(delivery.id, reason, note.trim() || undefined));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't report the problem. Call the branch.");
      setBusy(false);
    }
  };

  return (
    <Sheet label="Can't deliver?" onClose={onClose}>
      <h2 className={styles.sheetTitle}>Can&apos;t deliver?</h2>
      <p className={styles.sheetText}>
        Tell us what happened. {branchLabel(delivery.branch.name)} is alerted straight away.
      </p>
      <div role="radiogroup" aria-label="What happened" style={{ display: "contents" }}>
        {REASONS.map((option) => (
          <label key={option.value} className={cx(styles.reason, reason === option.value && styles.reasonOn)}>
            <input
              type="radio"
              name="reason"
              value={option.value}
              checked={reason === option.value}
              onChange={() => setReason(option.value)}
            />
            {option.label(name)}
          </label>
        ))}
      </div>
      {reason === "other" && (
        <textarea
          className={styles.noteField}
          placeholder="What happened?"
          aria-label="What happened?"
          maxLength={255}
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      )}
      <Note tone="warning" small icon={<CircleAlert aria-hidden strokeWidth={2} />}>
        Staff will call you with what to do next. Keep the order safe until then.
      </Note>
      <ErrorText>{error}</ErrorText>
      <Button size="xlarge" fullWidth disabled={busy} onClick={() => void report()}>
        {busy ? "Reporting…" : "Report problem"}
      </Button>
    </Sheet>
  );
}
