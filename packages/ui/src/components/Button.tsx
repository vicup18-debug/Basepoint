import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from "react";
import { cx } from "../cx";
import styles from "./Button.module.css";

/**
 * Primary: the one main action per screen (Add to cart, Checkout, Pay).
 * Brand: primary action in the admin dashboard and rider view.
 * Secondary: supporting action next to a primary. Tonal: secondary actions that
 * still need weight (Edit cart, Use my location). Ghost: low emphasis (View all, Cancel).
 * Red is reserved for offers, so there is no red button.
 */
export type ButtonVariant = "primary" | "brand" | "secondary" | "tonal" | "ghost";
/** xlarge (56px): the rider app's thumb-sized actions. */
export type ButtonSize = "xlarge" | "large" | "medium";

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  icon?: ReactNode;
  fullWidth?: boolean;
  children: ReactNode;
}

export type ButtonProps = CommonProps & ButtonHTMLAttributes<HTMLButtonElement>;

export function buttonClassName({
  variant = "primary",
  size = "large",
  fullWidth = false,
  className,
}: Pick<CommonProps, "variant" | "size" | "fullWidth"> & { className?: string }) {
  return cx(styles.button, styles[variant], styles[size], fullWidth && styles.fullWidth, className);
}

export function Button({ variant, size, icon, fullWidth, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClassName({ variant, size, fullWidth, className })} {...rest}>
      {icon}
      {children}
    </button>
  );
}

export type ButtonLinkProps = CommonProps & AnchorHTMLAttributes<HTMLAnchorElement>;

/** Same look as Button, rendered as a link. Wrap with your router's Link via `asChild` patterns if needed. */
export function ButtonLink({ variant, size, icon, fullWidth, className, children, ...rest }: ButtonLinkProps) {
  return (
    <a className={buttonClassName({ variant, size, fullWidth, className })} {...rest}>
      {icon}
      {children}
    </a>
  );
}
