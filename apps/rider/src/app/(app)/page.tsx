"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, House, ShoppingCart, Store, Truck } from "lucide-react";
import { formatNaira, type RiderDeliveryDto } from "@sidi/shared";
import { Badge, Button, Toggle, buttonClassName, cx } from "@sidi/ui";
import { PaymentNote, SEP, kmLabel } from "@/components/delivery";
import { TabBar } from "@/components/TabBar";
import { ErrorText, ui } from "@/components/ui";
import { ApiError, api, branchLabel } from "@/lib/api";
import { useRider } from "@/lib/rider";
import styles from "./home.module.css";

/** "Rider: My deliveries" and "Rider: Waiting for orders". */
export default function DeliveriesPage() {
  const router = useRouter();
  const { home, setHome } = useRider();
  const { me, current, upNext } = home;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setDuty = async (onDuty: boolean) => {
    setBusy(true);
    setError(null);
    try {
      setHome(await api.duty(onDuty));
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't change your duty status. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const atBranch = async (delivery: RiderDeliveryDto) => {
    setBusy(true);
    setError(null);
    try {
      await api.atBranch(delivery.id);
      router.push(`/deliveries/${delivery.id}/collect`);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  return (
    <main className={ui.screen}>
      <header className={styles.header}>
        <div className={styles.greeting}>
          <span className={styles.avatar} aria-hidden>
            {me.initials}
          </span>
          <div className={styles.hello}>
            <span>{me.greeting}</span>
            <h1>{me.name}</h1>
          </div>
          <label className={styles.duty}>
            <span className={cx(styles.dot, !me.onDuty && styles.dotOff)} aria-hidden />
            {me.onDuty ? "On duty" : "Off duty"}
            <Toggle
              checked={me.onDuty}
              disabled={busy}
              onChange={(event) => void setDuty(event.target.checked)}
              label="On duty"
            />
          </label>
        </div>
        <div className={styles.stats}>
          <p className={styles.stat}>
            <strong>{me.stats.delivered}</strong>
            <span>Delivered</span>
          </p>
          <p className={styles.stat}>
            <strong>{me.stats.onDutyLabel}</strong>
            <span>On duty</span>
          </p>
          <p className={styles.stat}>
            <strong>{formatNaira(me.stats.collected)}</strong>
            <span>Collected</span>
          </p>
        </div>
      </header>

      <div className={styles.content}>
        <ErrorText>{error}</ErrorText>
        {current ? (
          <>
            <h2 className={styles.sectionLabel}>
              {current.stage === "en_route" || current.stage === "problem"
                ? `On the way to ${current.customer.firstName}`
                : "Your next pickup"}
            </h2>
            <CurrentCard delivery={current} busy={busy} onAtBranch={() => void atBranch(current)} />
            {upNext.map((next) => (
              <Link key={next.id} href={`/deliveries/${next.id}/collect`} className={styles.upNext}>
                <span className={styles.upNextIcon}>
                  <ShoppingCart aria-hidden strokeWidth={2} />
                </span>
                <span className={styles.upNextText}>
                  <strong>Up next: {next.orderNumber}</strong>
                  <span>
                    {[next.branch.name.replace(/\s+branch$/i, ""), next.dropOff.area].filter(Boolean).join(" to ")}
                    {SEP}
                    {next.payOnDelivery ? `collect ${formatNaira(next.collect)}` : "paid online"}
                  </span>
                </span>
                <ChevronRight className={styles.chevron} aria-hidden strokeWidth={2} />
              </Link>
            ))}
          </>
        ) : me.onDuty ? (
          <div className={styles.empty}>
            <span className={styles.ring}>
              <span className={styles.ringInner}>
                <Truck aria-hidden strokeWidth={2} />
              </span>
            </span>
            <h2>Waiting for your next delivery</h2>
            <p>Stay close to a branch. Your phone will ring when an order is assigned to you.</p>
          </div>
        ) : (
          <div className={styles.empty}>
            <span className={cx(styles.ring, styles.ringOff)}>
              <span className={styles.ringInner}>
                <Truck aria-hidden strokeWidth={2} />
              </span>
            </span>
            <h2>You are off duty</h2>
            <p>Switch on duty when you are ready. Branches can only assign orders to riders on duty.</p>
          </div>
        )}
      </div>
      <TabBar />
    </main>
  );
}

function CurrentCard({
  delivery,
  busy,
  onAtBranch,
}: {
  delivery: RiderDeliveryDto;
  busy: boolean;
  onAtBranch: () => void;
}) {
  const distance = kmLabel(delivery.distanceKm);
  const onTheWay = delivery.stage === "en_route" || delivery.stage === "problem";
  return (
    <section className={styles.card} aria-label={`Order ${delivery.orderNumber}`}>
      <div className={styles.cardHead}>
        <div>
          <p className={styles.orderNumber}>{delivery.orderNumber}</p>
          {delivery.awayLabel && <p className={styles.muted}>{delivery.awayLabel}</p>}
        </div>
        {onTheWay ? (
          <Badge tone={delivery.stage === "problem" ? "error" : "warning"}>
            {delivery.stage === "problem" ? "Problem reported" : "En route"}
          </Badge>
        ) : (
          <Badge tone={delivery.packed ? "success" : "warning"}>{delivery.packingBadge}</Badge>
        )}
      </div>
      <div className={styles.route}>
        <div className={styles.stop}>
          <span className={styles.rail}>
            <span className={cx(styles.railDot, styles.railDotBrand)}>
              <Store aria-hidden strokeWidth={2} />
            </span>
            <span className={styles.railLine} />
          </span>
          <span className={styles.stopText}>
            <span className={styles.muted}>Pickup</span>
            <strong>{branchLabel(delivery.branch.name)}</strong>
            <span className={styles.muted}>{onTheWay ? "Collected" : delivery.readyLabel}</span>
          </span>
        </div>
        <div className={styles.stop}>
          <span className={styles.rail}>
            <span className={styles.railDot}>
              <House aria-hidden strokeWidth={2} />
            </span>
          </span>
          <span className={styles.stopText}>
            <span className={styles.muted}>Drop-off</span>
            <strong>{delivery.customer.name}</strong>
            <span className={styles.muted}>{[delivery.dropOff.line, distance].filter(Boolean).join(SEP)}</span>
          </span>
        </div>
      </div>
      <PaymentNote delivery={delivery} />
      {onTheWay ? (
        <Link href={`/deliveries/${delivery.id}`} className={buttonLink}>
          Open delivery
        </Link>
      ) : delivery.stage === "at_branch" ? (
        <Link href={`/deliveries/${delivery.id}/collect`} className={buttonLink}>
          Collect order
        </Link>
      ) : (
        <Button size="xlarge" fullWidth disabled={busy} onClick={onAtBranch}>
          I&apos;m at {branchLabel(delivery.branch.name)}
        </Button>
      )}
    </section>
  );
}

const buttonLink = buttonClassName({ size: "xlarge", fullWidth: true });
