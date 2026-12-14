"use client";

import { useId, type ReactNode, type TextareaHTMLAttributes } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import { Badge, cx, type BadgeTone } from "@sidi/ui";
import type { Moderation, VendorStatus } from "@/lib/api";
import styles from "./ui.module.css";

/** Page title with a subtitle, an optional "back" link and actions on the right. */
export function PageHeader({
  title,
  subtitle,
  actions,
  back,
  badge,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  back?: { label: string; href: string };
  badge?: ReactNode;
}) {
  return (
    <>
      {back && (
        <Link href={back.href} className={styles.back}>
          ← {back.label}
        </Link>
      )}
      <div className={styles.header}>
        <div className={styles.title}>
          <div className={styles.titleRow}>
            <h1>{title}</h1>
            {badge}
          </div>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions && <div className={styles.actions}>{actions}</div>}
      </div>
    </>
  );
}

export function Card({
  title,
  description,
  aside,
  children,
  className,
}: {
  title?: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx(styles.card, className)}>
      {(title || aside) && (
        <header className={styles.cardHeader}>
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <p className={styles.error} role="alert">
      <AlertCircle size={16} aria-hidden />
      <span>{children}</span>
    </p>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <p className={styles.loading} role="status">
      {label}
    </p>
  );
}

const NOTICE_ICON = { info: Info, success: CheckCircle2, warning: TriangleAlert, error: AlertCircle };

/** A banner that says where things stand and what to do next. */
export function Notice({
  tone = "info",
  title,
  children,
  action,
}: {
  tone?: keyof typeof NOTICE_ICON;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const Icon = NOTICE_ICON[tone];
  return (
    <div className={cx(styles.notice, styles[tone])} role={tone === "error" ? "alert" : "status"}>
      <Icon size={20} aria-hidden />
      <div className={styles.noticeText}>
        <strong>{title}</strong>
        {children && <p>{children}</p>}
      </div>
      {action}
    </div>
  );
}

const SHOP: Record<VendorStatus, { label: string; tone: BadgeTone }> = {
  applied: { label: "Setting up", tone: "neutral" },
  under_review: { label: "In review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  suspended: { label: "Suspended", tone: "error" },
  rejected: { label: "Needs changes", tone: "error" },
};
const PRODUCT: Record<Moderation, { label: string; tone: BadgeTone }> = {
  draft: { label: "Draft", tone: "neutral" },
  pending_review: { label: "In review", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  rejected: { label: "Needs changes", tone: "error" },
};

export function ShopStatus({ status }: { status: VendorStatus }) {
  return <Badge tone={SHOP[status].tone}>{SHOP[status].label}</Badge>;
}
export function ProductStatus({ status }: { status: Moderation }) {
  return <Badge tone={PRODUCT[status].tone}>{PRODUCT[status].label}</Badge>;
}

/** A multi-line text box that looks like the shared text fields. */
export function TextArea({
  label,
  helper,
  className,
  ...rest
}: { label: string; helper?: ReactNode } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <div className={cx(styles.area, className)}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} rows={4} {...rest} />
      {helper && <p>{helper}</p>}
    </div>
  );
}
