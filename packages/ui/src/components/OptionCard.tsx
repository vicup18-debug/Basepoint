"use client";

import type { ReactNode } from "react";
import { cx } from "../cx";
import styles from "./OptionCard.module.css";

/**
 * Single-choice card at checkout: Delivery or Pickup, saved addresses, payment method.
 * Meta shows the fee or "Free"; pass `onMetaClick` to make it an action such as "Edit".
 */
export interface OptionCardProps {
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  title: ReactNode;
  description?: ReactNode;
  meta?: ReactNode;
  onMetaClick?: () => void;
  metaLabel?: string;
  className?: string;
}

export function OptionCard({
  name,
  value,
  checked,
  onChange,
  title,
  description,
  meta,
  onMetaClick,
  metaLabel,
  className,
}: OptionCardProps) {
  return (
    <label className={cx(styles.card, checked && styles.selected, className)}>
      <input
        className={styles.input}
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
      />
      <span className={styles.radio} aria-hidden />
      <span className={styles.text}>
        <span className={styles.title}>{title}</span>
        {description && <span className={styles.description}>{description}</span>}
      </span>
      {meta &&
        (onMetaClick ? (
          <button
            type="button"
            aria-label={metaLabel}
            className={cx(styles.meta, styles.metaButton)}
            onClick={(event) => {
              event.preventDefault();
              onMetaClick();
            }}
          >
            {meta}
          </button>
        ) : (
          <span className={styles.meta}>{meta}</span>
        ))}
    </label>
  );
}
