"use client";

import { usePathname } from "next/navigation";
import { Check, CircleCheck, User } from "lucide-react";
import { cx } from "@sidi/ui";
import { Logo } from "../Logo";
import styles from "./Checkout.module.css";

const STEPS = [
  { label: "Delivery", path: "/checkout" },
  { label: "Review and pay", path: "/checkout/review" },
];

export function CheckoutHeader() {
  const pathname = usePathname();
  const current =
    pathname.startsWith("/checkout/review") || pathname.startsWith("/checkout/callback")
      ? 1
      : pathname.startsWith("/checkout/done")
        ? 2
        : 0;

  return (
    <header className={styles.header}>
      <Logo />
      <ol className={styles.steps} aria-label="Checkout steps">
        {STEPS.map((step, index) => {
          const done = index < current;
          const active = index === current;
          return (
            <li key={step.path} style={{ display: "contents" }}>
              {index > 0 && (
                <span className={cx(styles.stepLine, index <= current && styles.stepLineDone)} aria-hidden />
              )}
              <span
                className={cx(styles.step, active && styles.stepActive, done && styles.stepDone)}
                aria-current={active ? "step" : undefined}
              >
                <span className={styles.stepDot}>{done ? <Check aria-label="Done" strokeWidth={3} /> : index + 1}</span>
                <span className={styles.stepLabel}>{step.label}</span>
              </span>
            </li>
          );
        })}
      </ol>
      <div className={styles.trust}>
        <p className={styles.trustItem}>
          <User aria-hidden strokeWidth={2} />
          <span>
            Need help?
            <a href="/help#contact" target="_blank" rel="noreferrer">
              Contact us
            </a>
          </span>
        </p>
        <p className={styles.trustItem}>
          <CircleCheck aria-hidden strokeWidth={2} />
          <span>
            Secure payments
            <strong>Card details never stored</strong>
          </span>
        </p>
      </div>
    </header>
  );
}
