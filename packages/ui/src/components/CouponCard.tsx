"use client";

import { useState } from "react";
import { cx } from "../cx";
import styles from "./CouponCard.module.css";

export interface CouponCardProps {
  code: string;
  /** "10%", "₦500", "Free" */
  value: string;
  /** "OFF", "DELIVERY" */
  unit: string;
  /** "Your first order" */
  title: string;
  /** "On orders above ₦10,000" */
  condition: string;
  /** offer (red): money off the order. brand (blue): delivery-fee coupons. */
  tone?: "offer" | "brand";
  className?: string;
}

/** "Coupon card": the available-coupons row on Home and at checkout. */
export function CouponCard({ code, value, unit, title, condition, tone = "offer", className }: CouponCardProps) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the code is on the card to type in.
    }
  };
  return (
    <article
      className={cx(styles.card, className)}
      aria-label={`${title}: ${value} ${unit.toLowerCase()}, code ${code}`}
    >
      <div className={cx(styles.value, styles[tone])}>
        <span className={styles.amount}>{value}</span>
        <span className={styles.unit}>{unit}</span>
      </div>
      <div className={styles.details}>
        <div className={styles.text}>
          <p className={styles.title}>{title}</p>
          <p className={styles.condition}>{condition}</p>
        </div>
        <div className={styles.codeRow}>
          <span className={styles.code}>{code}</span>
          <button type="button" className={styles.copy} onClick={copy} aria-live="polite">
            {copied ? "Copied" : "Copy code"}
          </button>
        </div>
      </div>
    </article>
  );
}
