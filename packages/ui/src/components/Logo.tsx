import type { HTMLAttributes } from "react";
import { cx } from "../cx";
import styles from "./Logo.module.css";

/**
 * Base Point logo: a point resting on a base, in a rounded square.
 * tone "light" is for light backgrounds (onyx square, gold point); "dark" is for onyx
 * backgrounds (gold square, onyx point). Drawn in code, so there are no image files to keep in step.
 */
export type LogoTone = "light" | "dark";

const ONYX = "#0b0b0c";
const GOLD = "#c9a24b";
const IVORY = "#faf7f0";

export function BasePointMark({ size = 40, tone = "light" }: { size?: number; tone?: LogoTone }) {
  const dark = tone === "dark";
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false" style={{ flexShrink: 0 }}>
      <rect width="40" height="40" rx="11" fill={dark ? GOLD : ONYX} />
      <circle cx="20" cy="15" r="6" fill={dark ? ONYX : GOLD} />
      <rect x="9" y="26" width="22" height="4.5" rx="2.25" fill={dark ? ONYX : IVORY} />
    </svg>
  );
}

/** Mark plus the "Base Point" wordmark. `size` is the mark's height in px; the text scales with it. */
export function BasePointLogo({
  size = 36,
  tone = "light",
  markOnly = false,
  className,
  ...rest
}: { size?: number; tone?: LogoTone; markOnly?: boolean } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cx(styles.logo, styles[tone], className)}
      style={{ fontSize: Math.round(size * 0.66) }}
      role="img"
      aria-label="Base Point"
      {...rest}
    >
      <BasePointMark size={size} tone={tone} />
      {!markOnly && (
        <span aria-hidden="true">
          <span className={styles.base}>Base</span>
          <span className={styles.point}> Point</span>
        </span>
      )}
    </span>
  );
}
