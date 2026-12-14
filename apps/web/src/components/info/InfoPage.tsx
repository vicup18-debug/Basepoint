import type { ReactNode } from "react";
import Link from "next/link";
import styles from "./InfoPage.module.css";

/**
 * Help and policy pages linked from the footer and sidebar. Not in the Figma file:
 * they reuse the page title, card and type styles of the designed screens.
 */
export function InfoPage({
  title,
  intro,
  breadcrumb = "Help",
  children,
}: {
  title: string;
  intro?: ReactNode;
  breadcrumb?: string;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <div className={styles.heading}>
        <nav aria-label="Breadcrumb" className={styles.breadcrumb}>
          <Link href="/" prefetch={false}>
            Home
          </Link>
          <span aria-hidden>/</span>
          <span aria-current="page">{breadcrumb}</span>
        </nav>
        <h1 className={styles.title}>{title}</h1>
        {intro && <p className={styles.intro}>{intro}</p>}
      </div>
      <div className={styles.body}>{children}</div>
    </div>
  );
}

export function InfoSection({ id, title, children }: { id?: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className={styles.card} aria-labelledby={id ? `${id}-title` : undefined}>
      <h2 id={id ? `${id}-title` : undefined} className={styles.cardTitle}>
        {title}
      </h2>
      <div className={styles.prose}>{children}</div>
    </section>
  );
}

/** A visible marker for wording Sidi and Sons still has to supply. */
export function Placeholder({ children }: { children: ReactNode }) {
  return <span className={styles.placeholder}>{children}</span>;
}
