"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { RiderDeliveryDto } from "@sidi/shared";
import { Badge, Button, Checkbox } from "@sidi/ui";
import { PaymentNote, SEP } from "@/components/delivery";
import { BottomAction, ErrorText, Gone, Loading, TopBar, ui } from "@/components/ui";
import { ApiError, api, branchLabel } from "@/lib/api";
import styles from "./collect.module.css";

const POLL_MS = 10_000;

/** "Rider: Collect at branch": show the order number, check the bags, start the delivery. */
export default function CollectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [delivery, setDelivery] = useState<RiderDeliveryDto | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      api
        .delivery(id)
        .then((found) => {
          if (found.stage === "en_route" || found.stage === "problem") router.replace(`/deliveries/${id}`);
          else setDelivery(found);
        })
        .catch((caught) => setGone(caught instanceof Error ? caught.message : "This delivery isn't available.")),
    [id, router],
  );

  useEffect(() => {
    void load();
  }, [load]);

  // Waiting for the packer: check again until it's packed.
  const packed = delivery?.packed ?? false;
  useEffect(() => {
    if (!delivery || packed) return;
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [delivery, packed, load]);

  if (gone) return <Gone message={gone} />;
  if (!delivery) return <Loading />;

  const checks = [
    ...Array.from({ length: delivery.bags }, (_, i) => ({
      key: `bag-${i}`,
      label: `Bag ${i + 1} of ${delivery.bags}`,
    })),
    {
      key: "number",
      label:
        delivery.bags === 1
          ? "Order number on the bag matches"
          : delivery.bags === 2
            ? "Order number on both bags matches"
            : "Order number on every bag matches",
    },
  ];
  const allChecked = checks.every((check) => checked[check.key]);
  const place = delivery.dropOff.area ?? delivery.dropOff.line;

  const start = async () => {
    if (!allChecked) {
      setError("Tick each check before you leave the branch.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      // Arriving here straight from "Up next" counts as being at the branch.
      if (delivery.stage === "assigned" || delivery.stage === "accepted") await api.atBranch(delivery.id);
      await api.startDelivery(delivery.id);
      router.replace(`/deliveries/${delivery.id}`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Something went wrong. Try again.");
      setBusy(false);
      void load();
    }
  };

  return (
    <main className={ui.screen}>
      <TopBar title="Collect order" subtitle={branchLabel(delivery.branch.name)} backHref="/" />
      <div className={styles.content}>
        <section className={styles.packer} aria-label="Show this to the packer">
          <p className={styles.overline}>Show this to the packer</p>
          <p className={styles.number}>{delivery.orderNumber}</p>
          <p className={styles.who}>{[delivery.customer.name, place].filter(Boolean).join(SEP)}</p>
        </section>
        <section className={styles.check} role="group" aria-labelledby="check-title">
          <div className={styles.checkHead}>
            <span id="check-title">Check before you leave</span>
            <Badge tone={delivery.packed ? "success" : "warning"}>{delivery.packingBadge}</Badge>
          </div>
          {checks.map((check) => (
            <Checkbox
              key={check.key}
              label={check.label}
              checked={Boolean(checked[check.key])}
              onChange={(event) => {
                setError(null);
                setChecked((current) => ({ ...current, [check.key]: event.target.checked }));
              }}
            />
          ))}
        </section>
        <PaymentNote delivery={delivery} from />
      </div>
      <BottomAction>
        <ErrorText>{error}</ErrorText>
        {!delivery.packed && <p className={styles.hint}>Not packed yet. The branch knows you are here.</p>}
        <Button size="xlarge" fullWidth disabled={busy || !delivery.packed} onClick={() => void start()}>
          {busy ? "Starting…" : "Start delivery"}
        </Button>
      </BottomAction>
    </main>
  );
}
