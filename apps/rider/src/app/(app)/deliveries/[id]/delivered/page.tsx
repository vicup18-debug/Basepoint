"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, Tag } from "lucide-react";
import { formatNaira, type RiderDeliveryDto } from "@sidi/shared";
import { Badge, Button, Chip, cx } from "@sidi/ui";
import { RouteMap } from "@/components/RouteMap";
import { ErrorText, Gone, Loading, Note, Sheet } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { useRider } from "@/lib/rider";
import styles from "../delivery.module.css";

/** Transfer or POS only: dispatch riders don't take cash for Sidi & Sons. */
type Method = "transfer" | "card";

const METHODS: { value: Method; label: string; icon: typeof Tag; hint: (name: string) => string }[] = [
  {
    value: "transfer",
    label: "Transfer",
    icon: CircleCheck,
    hint: () => "Check the transfer has arrived before you leave. No cash: Sidi & Sons doesn't take cash on delivery.",
  },
  {
    value: "card",
    label: "Card (POS)",
    icon: Tag,
    hint: () =>
      "Wait for the POS to print a successful receipt before you leave. No cash: Sidi & Sons doesn't take cash on delivery.",
  },
];

/** "Rider: Confirm delivered": pay on delivery orders record how the customer paid. */
export default function ConfirmDeliveredPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { refresh } = useRider();
  const [delivery, setDelivery] = useState<RiderDeliveryDto | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>("transfer");
  const [handedTo, setHandedTo] = useState<"customer" | "someone_else">("customer");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .delivery(id)
      .then(setDelivery)
      .catch((caught) => setGone(caught instanceof Error ? caught.message : "This delivery isn't available."));
  }, [id]);

  if (gone) return <Gone message={gone} />;
  if (!delivery) return <Loading />;

  const name = delivery.customer.firstName;
  const chosen = METHODS.find((option) => option.value === method) ?? METHODS[0]!;

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.delivered(delivery.id, { method: delivery.payOnDelivery ? method : undefined, handedTo });
      await refresh();
      router.replace("/");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't confirm the delivery. Try again.");
      setBusy(false);
    }
  };

  return (
    <main className={styles.screen}>
      <div className={cx(styles.map, styles.mapFixed)}>
        <RouteMap />
      </div>
      <Sheet label="Confirm delivered" className={styles.sheetGap} onClose={() => router.back()}>
        <div className={styles.collectTop}>
          <p>
            {delivery.orderNumber}
            {"  ·  "}
            {delivery.customer.name}
          </p>
          {delivery.payOnDelivery ? (
            <>
              <h1 className={styles.collectAmount}>Collect {formatNaira(delivery.collect)}</h1>
              <Badge tone="warning">Pay on delivery</Badge>
            </>
          ) : (
            <>
              <h1 className={styles.collectAmount}>Paid online</h1>
              <Badge tone="success">Nothing to collect</Badge>
            </>
          )}
        </div>
        {delivery.payOnDelivery && (
          <>
            <p className={styles.question} id="paid-by">
              How did {name} pay?
            </p>
            <div className={styles.methods} role="radiogroup" aria-labelledby="paid-by">
              {METHODS.map(({ value, label, icon: Icon }) => (
                <label key={value} className={cx(styles.method, method === value && styles.methodOn)}>
                  <input
                    type="radio"
                    name="method"
                    value={value}
                    checked={method === value}
                    onChange={() => setMethod(value)}
                  />
                  <Icon aria-hidden strokeWidth={2} />
                  {label}
                </label>
              ))}
            </div>
            <Note tone="subtle" small icon={<CircleAlert aria-hidden strokeWidth={2} />}>
              {chosen.hint(name)}
            </Note>
          </>
        )}
        <p className={styles.question} id="handed-to">
          Handed to
        </p>
        <div className={styles.chips} role="radiogroup" aria-labelledby="handed-to">
          <Chip
            role="radio"
            aria-pressed={undefined}
            aria-checked={handedTo === "customer"}
            selected={handedTo === "customer"}
            onClick={() => setHandedTo("customer")}
          >
            {name}
          </Chip>
          <Chip
            role="radio"
            aria-pressed={undefined}
            aria-checked={handedTo === "someone_else"}
            selected={handedTo === "someone_else"}
            onClick={() => setHandedTo("someone_else")}
          >
            Someone else
          </Chip>
        </div>
        <ErrorText>{error}</ErrorText>
        <Button size="xlarge" fullWidth disabled={busy} onClick={() => void confirm()}>
          {busy ? "Confirming…" : "Confirm delivered"}
        </Button>
      </Sheet>
    </main>
  );
}
