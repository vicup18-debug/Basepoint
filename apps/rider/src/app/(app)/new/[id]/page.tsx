"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, CircleAlert, CircleCheck, House, Phone, Store } from "lucide-react";
import { formatNaira, type RiderDeliveryDto } from "@sidi/shared";
import { Button, buttonClassName, cx } from "@sidi/ui";
import { SEP, kmLabel } from "@/components/delivery";
import { ErrorText, Gone, Loading } from "@/components/ui";
import { ApiError, api, branchLabel, branchPlace, telLink } from "@/lib/api";
import { useRider } from "@/lib/rider";
import styles from "./new.module.css";

/** "Rider: New delivery assigned": opens (with a ring) when a branch assigns an order. */
export default function NewDeliveryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { refresh } = useRider();
  const [delivery, setDelivery] = useState<RiderDeliveryDto | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .delivery(id)
      .then((found) => (found.stage === "assigned" ? setDelivery(found) : router.replace("/")))
      .catch((caught) => setGone(caught instanceof Error ? caught.message : "This delivery isn't available."));
  }, [id, router]);

  if (gone) return <Gone message={gone} />;
  if (!delivery) return <Loading />;

  const accept = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.accept(delivery.id);
      await refresh();
      router.replace("/");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  const distance = kmLabel(delivery.distanceKm);
  return (
    <main className={styles.screen}>
      <div className={styles.top}>
        <span className={styles.ring} aria-hidden>
          <span className={styles.ringInner}>
            <Bell strokeWidth={2} />
          </span>
        </span>
        <p className={styles.overline}>New delivery</p>
        <h1 className={styles.number}>{delivery.orderNumber}</h1>
        <p className={styles.by}>Assigned to you by {delivery.assignedBy}</p>
      </div>
      <div className={styles.spacer} />
      <section className={styles.details} aria-label="Delivery details">
        <div className={styles.line}>
          <span className={styles.icon}>
            <Store aria-hidden strokeWidth={2} />
          </span>
          <span className={styles.text}>
            <strong>Pickup: {branchLabel(delivery.branch.name)}</strong>
            <span>{delivery.readyLabel}</span>
          </span>
        </div>
        <div className={styles.line}>
          <span className={styles.icon}>
            <House aria-hidden strokeWidth={2} />
          </span>
          <span className={styles.text}>
            <strong>Drop-off: {delivery.customer.name}</strong>
            <span>{[delivery.dropOff.line, distance].filter(Boolean).join(SEP)}</span>
          </span>
        </div>
        <div className={styles.line}>
          <span className={cx(styles.icon, delivery.payOnDelivery ? styles.iconWarning : styles.iconSuccess)}>
            {delivery.payOnDelivery ? (
              <CircleAlert aria-hidden strokeWidth={2} />
            ) : (
              <CircleCheck aria-hidden strokeWidth={2} />
            )}
          </span>
          <span className={styles.text}>
            <strong>{delivery.payOnDelivery ? "Pay on delivery" : "Paid online"}</strong>
            <span>{delivery.payOnDelivery ? `Collect ${formatNaira(delivery.collect)}` : "Nothing to collect"}</span>
          </span>
        </div>
      </section>
      <div className={styles.actions}>
        {error && (
          <div className={styles.error}>
            <ErrorText>{error}</ErrorText>
          </div>
        )}
        <Button
          variant="secondary"
          size="xlarge"
          fullWidth
          className={styles.accept}
          disabled={busy}
          onClick={() => void accept()}
        >
          {busy ? "Accepting…" : `Got it, heading to ${branchPlace(delivery.branch.name)}`}
        </Button>
        {delivery.branch.phone && (
          <a
            href={telLink(delivery.branch.phone)}
            className={buttonClassName({ size: "xlarge", fullWidth: true, className: styles.call })}
          >
            <Phone aria-hidden strokeWidth={2} />
            Call the branch
          </a>
        )}
      </div>
    </main>
  );
}
