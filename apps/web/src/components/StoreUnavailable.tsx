import type { ReactNode } from "react";
import { CloudOff, PackageOpen } from "lucide-react";
import { cx } from "@sidi/ui";
import styles from "./EmptyState.module.css";

/** The "Empty state" block from the design: icon disc, title, a line of help and up to two buttons. */
export function EmptyState({
  icon,
  title,
  children,
  action,
  compact = false,
  extra,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  /** Below the buttons, e.g. "Popular searches" on no results. */
  extra?: ReactNode;
}) {
  return (
    <div className={cx(styles.empty, compact && styles.compact)}>
      <span className={styles.icon}>{icon}</span>
      <h2 className={styles.title}>{title}</h2>
      {children && <p className={styles.text}>{children}</p>}
      {action && <div className={styles.actions}>{action}</div>}
      {extra}
    </div>
  );
}

/** Shown when the API can't be reached, so a server hiccup never looks like an empty store. */
export function StoreUnavailable() {
  return (
    <EmptyState icon={<CloudOff aria-hidden strokeWidth={2} />} title="We can't load the store right now">
      Please refresh in a moment. If it keeps happening, call us and we'll take your order by phone.
    </EmptyState>
  );
}

/** Shown when the store works but has nothing on its shelves yet (a new store, or no branch set up). */
export function StoreOpeningSoon() {
  return (
    <EmptyState icon={<PackageOpen aria-hidden strokeWidth={2} />} title="We're getting the shelves ready">
      Our products will be here very soon. Please check back shortly.
    </EmptyState>
  );
}
