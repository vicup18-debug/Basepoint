"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Bell, CircleCheck, Store, Truck } from "lucide-react";
import { Suspense } from "react";
import type { StoreSettings } from "@sidi/shared";
import { Button, cx } from "@sidi/ui";
import { api } from "@/lib/api";
import { useAdmin } from "@/lib/session";
import { useLoad } from "@/lib/useLoad";
import { Card, ErrorNote, Loading, PageHeader } from "@/components/ui";
import { DeliveryTab } from "./DeliveryTab";
import { BranchesTab } from "./BranchesTab";
import { PaymentsTab } from "./PaymentsTab";
import { NotificationsTab } from "./NotificationsTab";
import styles from "./settings.module.css";

const TABS = [
  { key: "delivery", label: "Delivery and hours", icon: Truck },
  { key: "branches", label: "Branches and staff", icon: Store },
  { key: "payments", label: "Payments", icon: CircleCheck },
  { key: "notifications", label: "Notifications", icon: Bell },
] as const;
type Tab = (typeof TABS)[number]["key"];

/** "Admin: Settings" (delivery and hours, branches and staff, payments, notifications). */
export default function SettingsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const router = useRouter();
  const params = useSearchParams();
  const { isMain } = useAdmin();
  const tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? "delivery") as Tab;
  const { data, error: loadError, reload, setData } = useLoad(() => api.settings(), "settings");
  const [form, setForm] = useState<StoreSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (data && !form) setForm(data.settings);
  }, [data, form]);
  const dirty = useMemo(
    () => Boolean(data && form && JSON.stringify(form) !== JSON.stringify(data.settings)),
    [data, form],
  );

  const update = (patch: Partial<StoreSettings>) => {
    setSaved(false);
    setForm((current) => (current ? { ...current, ...patch } : current));
  };
  const save = async () => {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const next = await api.saveSettings(form);
      setData(next);
      setForm(next.settings);
      setSaved(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't save the settings.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Changes apply to the website straight away."
        actions={
          isMain &&
          tab !== "branches" && (
            <Button variant="brand" size="medium" onClick={save} disabled={!dirty || busy}>
              {busy ? "Saving…" : saved && !dirty ? "Saved" : "Save changes"}
            </Button>
          )
        }
      />
      {(loadError || error) && <ErrorNote>{loadError ?? error}</ErrorNote>}
      {!isMain && (
        <p className={styles.readOnly}>Only the main admin can change settings. You can see how things are set up.</p>
      )}
      <div className={styles.columns}>
        <Card as="div" className={styles.menu}>
          <nav aria-label="Settings">
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  type="button"
                  className={cx(styles.menuItem, tab === t.key && styles.menuOn)}
                  aria-current={tab === t.key ? "page" : undefined}
                  onClick={() => router.replace(`/settings?tab=${t.key}`, { scroll: false })}
                >
                  <Icon aria-hidden strokeWidth={2} />
                  {t.label}
                </button>
              );
            })}
          </nav>
        </Card>
        <div className={styles.sections}>
          {!data || !form ? (
            !loadError && <Loading />
          ) : (
            <fieldset disabled={!isMain && tab !== "branches"} className={styles.fieldset}>
              {tab === "delivery" && <DeliveryTab form={form} update={update} data={data} />}
              {tab === "branches" && <BranchesTab data={data} reload={reload} canEdit={isMain} />}
              {tab === "payments" && <PaymentsTab form={form} update={update} data={data} />}
              {tab === "notifications" && <NotificationsTab form={form} update={update} />}
            </fieldset>
          )}
        </div>
      </div>
    </>
  );
}
