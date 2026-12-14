"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, CircleAlert, CircleCheck } from "lucide-react";
import { Button, cx } from "@sidi/ui";
import styles from "./ui.module.css";

export { styles as ui };

/** Back chevron, plus a title and subtitle when given ("Collect order / Malali branch"). */
export function TopBar({
  title,
  subtitle,
  backHref,
  onBack,
}: {
  title?: string;
  subtitle?: string;
  backHref?: string;
  onBack?: () => void;
}) {
  const router = useRouter();
  return (
    <header className={styles.topBar}>
      <button
        type="button"
        className={styles.back}
        aria-label="Back"
        onClick={() => (onBack ? onBack() : backHref ? router.push(backHref) : router.back())}
      >
        <ChevronLeft aria-hidden strokeWidth={2} />
      </button>
      {title && (
        <div className={styles.topTitle}>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
      )}
    </header>
  );
}

export function BottomAction({ children }: { children: ReactNode }) {
  return <div className={styles.bottomAction}>{children}</div>;
}

type NoteTone = "success" | "warning" | "warningStrong" | "subtle";

/** "Paid online. Nothing to collect." and other coloured strips. */
export function Note({
  tone,
  icon,
  small,
  children,
}: {
  tone: NoteTone;
  icon?: ReactNode;
  small?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cx(styles.note, styles[tone], small && styles.noteSmall)}>
      {icon ?? <CircleCheck aria-hidden strokeWidth={2} />}
      <span>{children}</span>
    </div>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p className={styles.error} role="alert">
      <CircleAlert aria-hidden strokeWidth={2} />
      {children}
    </p>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className={styles.loading} role="status">
      <span className={styles.spinner} aria-hidden />
      {label}
    </div>
  );
}

/** A delivery that can't be loaded (finished, or moved to another rider). */
export function Gone({ message }: { message: string }) {
  const router = useRouter();
  return (
    <div className={styles.loading}>
      <p>{message}</p>
      <Button size="large" onClick={() => router.replace("/")}>
        Back to deliveries
      </Button>
    </div>
  );
}

/** Bottom sheet over a dimmed screen. Escape or a tap on the dim closes it. */
export function Sheet({
  label,
  onClose,
  className,
  children,
}: {
  label: string;
  onClose?: () => void;
  className?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <button type="button" className={styles.dim} aria-label="Close" tabIndex={-1} onClick={onClose} />
      <div className={cx(styles.sheet, className)} role="dialog" aria-modal="true" aria-label={label}>
        <span className={styles.grabber} aria-hidden />
        {children}
      </div>
    </>
  );
}
