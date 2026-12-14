"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cx } from "../cx";
import styles from "./Dialog.module.css";

export interface DialogProps {
  /** Id of the heading inside, for the accessible name. */
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
  /** Design widths: 480 (sign in), 500 (create account), 560 (address). */
  width?: number;
  /** Centre everything (sign-in dialogs) or keep content left-aligned (forms). */
  centered?: boolean;
  className?: string;
}

/**
 * Modal over a dimmed page: the sign-in dialogs and address forms. Closes on Escape,
 * the close button or a click on the backdrop; keeps focus inside while open and
 * returns it to where it was afterwards.
 */
export function Dialog({ labelledBy, onClose, children, width = 480, centered = false, className }: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusables = () =>
      Array.from(
        panel?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      );
    // First field if there is one, otherwise the first control after the close button.
    const first = panel?.querySelector<HTMLElement>("input:not([disabled])") ?? focusables()[1] ?? focusables()[0];
    first?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const firstItem = items[0]!;
      const lastItem = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault();
        lastItem.focus();
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault();
        firstItem.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previouslyFocused?.focus?.();
    };
  }, []);

  return (
    <div className={styles.overlay} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={panelRef}
        className={cx(styles.panel, centered && styles.centered, className)}
        style={{ width: `min(${width}px, 100%)` }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
      >
        <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
          <X aria-hidden strokeWidth={2} />
        </button>
        {children}
      </div>
    </div>
  );
}
