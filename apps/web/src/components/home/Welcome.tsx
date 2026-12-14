"use client";

import { useSession } from "@/lib/session";
import styles from "./Home.module.css";

/** "Welcome" banner on Home for signed-out shoppers. */
export function Welcome() {
  const { openSignIn } = useSession();
  return (
    <section className={styles.welcome} aria-labelledby="welcome-title">
      <div className={styles.welcomeText}>
        <p className={styles.welcomeEyebrow}>Welcome to Sidi &amp; Sons</p>
        <h1 id="welcome-title" className={styles.welcomeTitle}>
          Everything you need. Under one roof.
        </h1>
        <p className={styles.welcomeBody}>
          Food, household, fashion, electronics and more, packed by our team and delivered to your door.
        </p>
        <div className={styles.welcomeActions}>
          <button type="button" className={styles.welcomeButton} onClick={() => openSignIn()}>
            Create an account
          </button>
          <span className={styles.welcomeOffer}>10% off your first order</span>
        </div>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative, fixed-size art */}
      <img className={styles.welcomePhoto} src="/catalog/hero-groceries.png" alt="" width={340} height={280} />
      <span className={styles.welcomeCorner} aria-hidden />
    </section>
  );
}
