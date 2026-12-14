import type { ButtonHTMLAttributes } from "react";
import { ChevronDown } from "lucide-react";
import { cx } from "../cx";
import styles from "./Chip.module.css";

/**
 * Filter and aisle chips on listing pages. Chevron on for dropdown filters
 * (Price, Brand, Sort), off for toggles and aisle chips.
 */
export interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean;
  chevron?: boolean;
}

export function Chip({ selected = false, chevron = false, className, children, type = "button", ...rest }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={chevron ? undefined : selected}
      className={cx(styles.chip, selected && styles.selected, chevron && styles.withChevron, className)}
      {...rest}
    >
      {children}
      {chevron && <ChevronDown aria-hidden strokeWidth={2} />}
    </button>
  );
}
