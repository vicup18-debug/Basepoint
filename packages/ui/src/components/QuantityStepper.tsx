"use client";

import { Minus, Plus } from "lucide-react";
import { cx } from "../cx";
import styles from "./QuantityStepper.module.css";

export interface QuantityStepperProps {
  quantity: number;
  onIncrement: () => void;
  onDecrement: () => void;
  /** Accessible name of the item, e.g. "Green apples". */
  itemName: string;
  /** "tonal" on product cards, "subtle" in the cart panel. */
  tone?: "tonal" | "subtle";
  size?: "medium" | "large";
  max?: number;
  className?: string;
}

export function QuantityStepper({
  quantity,
  onIncrement,
  onDecrement,
  itemName,
  tone = "tonal",
  size = "medium",
  max,
  className,
}: QuantityStepperProps) {
  return (
    <div
      className={cx(styles.stepper, tone === "subtle" && styles.subtle, size === "large" && styles.large, className)}
      role="group"
      aria-label={`Quantity of ${itemName}`}
    >
      <button
        type="button"
        className={styles.step}
        onClick={onDecrement}
        aria-label={quantity <= 1 ? `Remove ${itemName}` : `One less ${itemName}`}
      >
        <Minus aria-hidden strokeWidth={2.25} />
      </button>
      <span className={styles.count} aria-live="polite">
        {quantity}
      </span>
      <button
        type="button"
        className={styles.step}
        onClick={onIncrement}
        disabled={max !== undefined && quantity >= max}
        aria-label={`One more ${itemName}`}
      >
        <Plus aria-hidden strokeWidth={2.25} />
      </button>
    </div>
  );
}

export interface AddButtonProps {
  quantity: number;
  onAdd: () => void;
  onIncrement: () => void;
  onDecrement: () => void;
  itemName: string;
  disabled?: boolean;
  max?: number;
}

/**
 * Compact add-to-cart for product cards. Tonal blue so a grid of cards stays calm;
 * solid blue is kept for the one main button per screen. Turns into a stepper once added.
 */
export function AddButton({ quantity, onAdd, onIncrement, onDecrement, itemName, disabled, max }: AddButtonProps) {
  if (quantity > 0 && !disabled) {
    return (
      <QuantityStepper
        quantity={quantity}
        onIncrement={onIncrement}
        onDecrement={onDecrement}
        itemName={itemName}
        max={max}
      />
    );
  }
  return (
    <button
      type="button"
      className={styles.add}
      onClick={onAdd}
      disabled={disabled}
      aria-label={disabled ? `${itemName} is out of stock` : `Add ${itemName} to cart`}
    >
      <Plus aria-hidden strokeWidth={2.25} />
    </button>
  );
}
