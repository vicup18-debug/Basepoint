"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { AlertCircle } from "lucide-react";
import type { StatusTone } from "@sidi/shared";
import { Badge, Chip, Dialog, Toggle, cx, type BadgeTone } from "@sidi/ui";
import styles from "./ui.module.css";

/** Page title, subtitle ("Sunday, 5 October · All branches") and actions on the right. */
export function PageHeader({
  title,
  subtitle,
  actions,
  crumbs,
  badge,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  crumbs?: { label: string; href?: string }[];
  badge?: ReactNode;
}) {
  return (
    <>
      {crumbs && (
        <nav className={cx(styles.crumbs, "no-print")} aria-label="Breadcrumb">
          {crumbs.map((crumb, index) => (
            <span key={crumb.label}>
              {index > 0 && <span aria-hidden> / </span>}
              {crumb.href ? (
                <Link href={crumb.href}>{crumb.label}</Link>
              ) : (
                <span aria-current="page">{crumb.label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      {(title || actions) && (
        <div className={styles.header}>
          <div className={styles.title}>
            <div className={styles.titleRow}>
              <h1>{title}</h1>
              {badge}
            </div>
            {subtitle && <p>{subtitle}</p>}
          </div>
          {actions && <div className={cx(styles.actions, "no-print")}>{actions}</div>}
        </div>
      )}
    </>
  );
}

/** White card, radius 16, padding 22/24. */
export function Card({
  title,
  aside,
  children,
  className,
  flush = false,
  as: Tag = "section",
}: {
  title?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
  /** No padding (tables). */
  flush?: boolean;
  as?: "section" | "div";
}) {
  return (
    <Tag className={cx(styles.card, flush && styles.flush, className)}>
      {(title || aside) && (
        <div className={styles.cardHead}>
          {title && <h2 className={styles.cardTitle}>{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </Tag>
  );
}

/** Stat card ("New orders 8"). `active` is the selected/highlighted card. */
export function Stat({
  label,
  value,
  note,
  tone = "default",
  active = false,
  surface,
  onClick,
}: {
  label: string;
  value: ReactNode;
  note?: ReactNode;
  tone?: "default" | "brand" | "warning" | "success" | "error";
  active?: boolean;
  /** Tinted card: "Low stock" (warning), "Out of stock" (error). */
  surface?: "warning" | "error";
  onClick?: () => void;
}) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag
      type={onClick ? "button" : undefined}
      className={cx(
        styles.stat,
        active && styles.statActive,
        onClick && styles.statButton,
        surface && styles[`surface_${surface}`],
      )}
      onClick={onClick}
      aria-pressed={onClick ? active : undefined}
    >
      <span className={styles.statLabel}>{label}</span>
      <strong className={cx(styles.statValue, styles[`tone_${tone}`])}>{value}</strong>
      {note && <span className={styles.statNote}>{note}</span>}
    </Tag>
  );
}

export function Stats({ children }: { children: ReactNode }) {
  return <div className={styles.stats}>{children}</div>;
}

/** Status tabs and filters as chips: "All (64)", "New (8)". */
export function ChipTabs<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className={styles.chips} role="tablist" aria-label={label}>
      {options.map((option) => (
        <Chip
          key={option.value}
          role="tab"
          aria-selected={value === option.value}
          selected={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Chip>
      ))}
    </div>
  );
}

/** A chip that opens a native select ("Delivery and pickup ▾", "Today ▾"). */
export function SelectChip<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  const current = options.find((option) => option.value === value)?.label ?? "";
  return (
    <label className={styles.selectChip}>
      <span className="visually-hidden">{label}</span>
      <span aria-hidden className={styles.selectChipText}>
        {current}
      </span>
      <select value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export const TONE: Record<StatusTone | "neutral", BadgeTone> = {
  brand: "brand",
  warning: "warning",
  success: "success",
  error: "error",
  neutral: "neutral",
};

export function StatusBadge({ label, tone }: { label: string; tone: StatusTone | "neutral" }) {
  return <Badge tone={TONE[tone]}>{label}</Badge>;
}

/** "Showing 1 to 8 of 64 orders" and page buttons 1 2 3 … 8. */
export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  noun,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  noun: string;
  onPage: (page: number) => void;
}) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const pages: (number | "…")[] = [];
  for (let n = 1; n <= pageCount; n += 1) {
    if (n === 1 || n === pageCount || Math.abs(n - page) <= 1) pages.push(n);
    else if (pages[pages.length - 1] !== "…") pages.push("…");
  }
  return (
    <div className={styles.pagination}>
      <p>
        Showing {from} to {to} of {total} {noun}
      </p>
      {pageCount > 1 && (
        <nav aria-label="Pages" className={styles.pages}>
          {pages.map((n, index) =>
            n === "…" ? (
              <span key={`gap-${index}`} className={styles.page}>
                …
              </span>
            ) : (
              <button
                key={n}
                type="button"
                className={cx(styles.page, n === page && styles.pageCurrent)}
                aria-current={n === page ? "page" : undefined}
                onClick={() => onPage(n)}
              >
                {n}
              </button>
            ),
          )}
        </nav>
      )}
    </div>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p className={styles.error} role="alert">
      <AlertCircle aria-hidden strokeWidth={2} />
      {children}
    </p>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className={styles.loading} aria-busy="true">
      {label}
    </div>
  );
}

/** Admin dialog (520 wide, padding 28): "Cancel order", "Invite staff". */
export function Modal({
  title,
  description,
  onClose,
  children,
  width = 520,
}: {
  title: string;
  description?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  return (
    <Dialog labelledBy="modal-title" onClose={onClose} width={width} className={styles.modal}>
      <div className={styles.modalHead}>
        <h2 id="modal-title">{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {children}
    </Dialog>
  );
}

/** Overline heading inside cards ("REFUND", "KEY FEATURES"). */
export function Overline({ children }: { children: ReactNode }) {
  return <p className={styles.overline}>{children}</p>;
}

/** A setting with a switch on the right ("Can be offered orders now"). */
export function ToggleRow({
  title,
  detail,
  checked,
  onChange,
  boxed = true,
  disabled,
}: {
  title: string;
  detail?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  boxed?: boolean;
  disabled?: boolean;
}) {
  return (
    <label className={cx(styles.toggleRow, boxed && styles.toggleBoxed)}>
      <span className={styles.toggleText}>
        <strong>{title}</strong>
        {detail && <span>{detail}</span>}
      </span>
      <Toggle checked={checked} disabled={disabled} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const parts = name.trim().split(/\s+/);
  const initials = (
    (parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "")
  ).toUpperCase();
  return (
    <span className={styles.avatar} style={{ width: size, height: size, borderRadius: size / 2 }} aria-hidden>
      {initials}
    </span>
  );
}
