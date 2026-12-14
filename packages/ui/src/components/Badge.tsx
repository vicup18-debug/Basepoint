import type { HTMLAttributes } from "react";
import { cx } from "../cx";
import styles from "./Badge.module.css";

/**
 * success: in stock, delivered. warning: low stock, delayed. neutral: out of stock, draft.
 * brand: informational states such as Packed. error: failed or cancelled. offer: discounts only.
 */
export type BadgeTone = "success" | "warning" | "neutral" | "brand" | "error" | "offer";

export function Badge({
  tone = "neutral",
  className,
  ...rest
}: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  return <span className={cx(styles.badge, styles[tone], className)} {...rest} />;
}
