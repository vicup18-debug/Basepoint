import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import styles from "./settings.module.css";

/** A settings card with a title and a grey line under it. */
export function Section({
  title,
  detail,
  action,
  children,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <div className={styles.head}>
        <div>
          <h2>{title}</h2>
          {detail && <p>{detail}</p>}
        </div>
        {action}
      </div>
      {children}
    </Card>
  );
}

/** "08:00" … "23:30" every half hour, labelled "8:00am". */
export const TIMES = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  const m = i % 2 ? "30" : "00";
  const value = `${String(h).padStart(2, "0")}:${m}`;
  const label = `${h % 12 === 0 ? 12 : h % 12}:${m}${h < 12 ? "am" : "pm"}`;
  return { value, label };
});

export const naira = (kobo: number) => (kobo ? `₦${(kobo / 100).toLocaleString("en-NG")}` : "");
export const fromNaira = (text: string) => Number(text.replace(/[^\d]/g, "") || "0") * 100;
