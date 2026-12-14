"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Bell, CircleCheck, Clock, Package, ShoppingCart, Truck, X, AlertCircle } from "lucide-react";
import type { StaffAlertDto, StaffAlertListDto } from "@sidi/shared";
import { Button, Chip, cx } from "@sidi/ui";
import { api } from "@/lib/api";
import { ago } from "@/lib/format";
import { useAdmin } from "@/lib/session";
import { Popover } from "./Shell";
import styles from "./Alerts.module.css";

const POLL_MS = 15_000;
type Kind = "all" | "order" | "stock" | "rider";

/** Icon and colour per alert, as in "Notifications panel". */
function look(alert: StaffAlertDto): { icon: typeof Bell; tone: "brand" | "warning" | "error" | "success" } {
  switch (alert.type) {
    case "new_order":
      return { icon: ShoppingCart, tone: "brand" };
    case "order_waiting":
      return { icon: Clock, tone: "warning" };
    case "rider_waiting":
      return { icon: Truck, tone: "warning" };
    case "delivery_problem":
      return { icon: AlertCircle, tone: "error" };
    case "out_of_stock":
      return { icon: Package, tone: "error" };
    case "low_stock":
      return { icon: Package, tone: "warning" };
    case "delivered":
      return { icon: CircleCheck, tone: "success" };
    default:
      return { icon: Bell, tone: "brand" };
  }
}

/** A short chime for a new order (no audio file needed). */
function useChime() {
  const context = useRef<AudioContext | null>(null);
  useEffect(() => {
    // Browsers only allow sound after the page has been used once.
    const unlock = () => {
      if (!context.current) {
        const Ctor =
          window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (Ctor) context.current = new Ctor();
      }
      void context.current?.resume();
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);
  return useCallback(() => {
    const ctx = context.current;
    if (!ctx || ctx.state !== "running") return;
    [880, 1175].forEach((frequency, index) => {
      const start = ctx.currentTime + index * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  }, []);
}

/** The bell (with the "Notifications" panel) and the "New order" pop-up. */
export function Alerts() {
  const router = useRouter();
  const { refresh } = useAdmin();
  const [data, setData] = useState<StaffAlertListDto | null>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("all");
  const [list, setList] = useState<StaffAlertDto[] | null>(null);
  const [busy, setBusy] = useState(false);
  const lastPopup = useRef<string | null>(null);
  const chime = useChime();

  const poll = useCallback(async () => {
    try {
      const next = await api.alerts("all");
      setData(next);
      if (next.popup && next.popup.id !== lastPopup.current) {
        lastPopup.current = next.popup.id;
        chime();
        void refresh();
      }
    } catch {
      // Offline for a moment: try again on the next tick.
    }
  }, [chime, refresh]);

  useEffect(() => {
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    const onFocus = () => void poll();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [poll]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setList(null);
    api
      .alerts(kind)
      .then((result) => !cancelled && setList(result.alerts))
      .catch(() => !cancelled && setList([]));
    return () => {
      cancelled = true;
    };
  }, [open, kind]);

  const markAll = async () => {
    await api.readAlerts().catch(() => undefined);
    await poll();
    setList((current) => current?.map((alert) => ({ ...alert, unread: false })) ?? null);
  };

  const popup = data?.popup ?? null;
  const dismiss = async () => {
    if (!popup) return;
    setData((current) => (current ? { ...current, popup: null } : current));
    await api.openAlert(popup.id).catch(() => undefined);
  };
  const startPicking = async () => {
    if (!popup?.href) return;
    setBusy(true);
    const orderId = popup.href.split("/").pop()!;
    try {
      await api.orderAction(orderId, "start-picking");
    } catch {
      // Someone else started it: open the order anyway.
    }
    setBusy(false);
    setData((current) => (current ? { ...current, popup: null } : current));
    void refresh();
    router.push(popup.href);
  };

  const counts = data?.counts ?? { all: 0, orders: 0, stock: 0, riders: 0 };
  const tabs: { kind: Kind; label: string }[] = [
    { kind: "all", label: "All" },
    { kind: "order", label: `Orders (${counts.orders})` },
    { kind: "stock", label: `Stock (${counts.stock})` },
    { kind: "rider", label: `Riders (${counts.riders})` },
  ];

  return (
    <>
      <Popover open={open} onClose={() => setOpen(false)} className={styles.wrap}>
        <button
          type="button"
          className={styles.bell}
          aria-label={counts.all ? `Notifications, ${counts.all} unread` : "Notifications"}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <Bell aria-hidden strokeWidth={2} />
          {counts.all > 0 && <span className={styles.dot} />}
        </button>
        {open && (
          <section className={styles.panel} aria-label="Notifications">
            <div className={styles.head}>
              <h2>Notifications</h2>
              <button type="button" className={styles.link} onClick={markAll}>
                Mark all as read
              </button>
            </div>
            <div className={styles.tabs} role="tablist">
              {tabs.map((tab) => (
                <Chip
                  key={tab.kind}
                  role="tab"
                  aria-selected={kind === tab.kind}
                  selected={kind === tab.kind}
                  onClick={() => setKind(tab.kind)}
                >
                  {tab.label}
                </Chip>
              ))}
            </div>
            <ul className={styles.list}>
              {list === null && <li className={styles.empty}>Loading…</li>}
              {list?.length === 0 && <li className={styles.empty}>Nothing here yet.</li>}
              {list?.map((alert) => {
                const { icon: Icon, tone } = look(alert);
                const body = (
                  <>
                    <span className={cx(styles.icon, styles[tone])}>
                      <Icon aria-hidden strokeWidth={2} />
                    </span>
                    <span className={styles.text}>
                      <strong>{alert.title}</strong>
                      {alert.detail && <span>{alert.detail}</span>}
                      <span className={styles.when}>{ago(alert.createdAt)}</span>
                    </span>
                    {alert.unread && <span className={styles.unread} aria-label="Unread" />}
                  </>
                );
                return (
                  <li key={alert.id} className={cx(styles.item, alert.unread && styles.itemUnread)}>
                    {alert.href ? (
                      <Link href={alert.href} className={styles.itemLink} onClick={() => setOpen(false)}>
                        {body}
                      </Link>
                    ) : (
                      <div className={styles.itemLink}>{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className={styles.footer}>
              <Link href="/settings?tab=notifications" className={styles.link} onClick={() => setOpen(false)}>
                Notification settings
              </Link>
            </div>
          </section>
        )}
      </Popover>

      {popup && (
        <div className={cx(styles.popup, "no-print")} role="alertdialog" aria-labelledby="new-order-title">
          <div className={styles.popupHead}>
            <span className={styles.popupIcon}>
              <ShoppingCart aria-hidden strokeWidth={2} />
            </span>
            <span className={styles.popupText}>
              <strong id="new-order-title">{popup.title}</strong>
              {popup.detail && <span>{popup.detail}</span>}
            </span>
            <button type="button" className={styles.close} aria-label="Close" onClick={dismiss}>
              <X aria-hidden strokeWidth={2} />
            </button>
          </div>
          <div className={styles.popupActions}>
            <Button variant="tonal" size="medium" onClick={dismiss}>
              Later
            </Button>
            <Button variant="brand" size="medium" onClick={startPicking} disabled={busy}>
              Start picking
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
