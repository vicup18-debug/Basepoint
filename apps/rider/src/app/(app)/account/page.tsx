"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BarChart3, ChevronRight, Phone, Store } from "lucide-react";
import type { RiderAccountDto } from "@sidi/shared";
import { cx } from "@sidi/ui";
import { TabBar } from "@/components/TabBar";
import { ErrorText, Loading, ui } from "@/components/ui";
import { ApiError, api, formatPhone, telLink } from "@/lib/api";
import { useRider } from "@/lib/rider";
import styles from "./account.module.css";

/** A row that opens to show more ("Usual area"). */
function Expandable({
  icon,
  title,
  detail,
  children,
}: {
  icon: ReactNode;
  title: string;
  detail: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <li className={styles.item}>
      <button
        type="button"
        className={cx(styles.row, open && styles.open)}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {icon}
        <span className={styles.rowText}>
          <strong>{title}</strong>
          <span>{detail}</span>
        </span>
        <ChevronRight className={styles.chevron} aria-hidden strokeWidth={2} />
      </button>
      {open && <ul className={styles.more}>{children}</ul>}
    </li>
  );
}

/** "Rider: Account" */
export default function AccountPage() {
  const router = useRouter();
  const { home } = useRider();
  const [account, setAccount] = useState<RiderAccountDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .account()
      .then(setAccount)
      .catch((caught) => setError(caught instanceof Error ? caught.message : "Couldn't load your account."));
  }, []);

  const signOut = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.signOut();
      router.replace("/sign-in");
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : "Couldn't sign you out. Try again.");
      setBusy(false);
    }
  };

  const me = account?.me ?? home.me;
  return (
    <main className={ui.screen}>
      <div className={styles.content}>
        <div className={styles.profile}>
          <span className={styles.avatar} aria-hidden>
            {me.initials}
          </span>
          <div>
            <h1>{me.name}</h1>
            <p>
              {formatPhone(me.phone)}
              {"  ·  "}
              {me.kindLabel}
            </p>
          </div>
        </div>

        {!account ? (
          error ? null : (
            <Loading />
          )
        ) : (
          <>
            <ul className={styles.group}>
              <Expandable icon={<Store aria-hidden strokeWidth={2} />} title="Usual area" detail={account.usualArea}>
                <li>Your branch manager sets your usual area. Call them to change it.</li>
              </Expandable>
              <li className={styles.item}>
                <Link href="/history?range=week" className={styles.row}>
                  <BarChart3 aria-hidden strokeWidth={2} />
                  <span className={styles.rowText}>
                    <strong>This week</strong>
                    <span>
                      {account.week.deliveries} {account.week.deliveries === 1 ? "delivery" : "deliveries"}
                      {account.week.avgMinutes !== null && `  ·  avg ${account.week.avgMinutes} min`}
                    </span>
                  </span>
                  <ChevronRight className={styles.chevron} aria-hidden strokeWidth={2} />
                </Link>
              </li>
            </ul>

            <ul className={styles.group}>
              <CallRow label="Call your branch manager" phone={account.branchManagerPhone} />
              <CallRow label="Call head office" phone={account.headOfficePhone} />
            </ul>
          </>
        )}

        <ErrorText>{error}</ErrorText>
        <button type="button" className={styles.signOut} disabled={busy} onClick={() => void signOut()}>
          {busy ? "Signing out…" : "Go off duty and sign out"}
        </button>
      </div>
      <TabBar />
    </main>
  );
}

function CallRow({ label, phone }: { label: string; phone: string | null }) {
  return (
    <li className={styles.item}>
      {phone ? (
        <a href={telLink(phone)} className={styles.row}>
          <Phone aria-hidden strokeWidth={2} />
          <span className={styles.rowText}>
            <strong>{label}</strong>
          </span>
        </a>
      ) : (
        <button type="button" className={styles.row} disabled>
          <Phone aria-hidden strokeWidth={2} />
          <span className={styles.rowText}>
            <strong>{label}</strong>
            <span>Number not set up yet</span>
          </span>
        </button>
      )}
    </li>
  );
}
