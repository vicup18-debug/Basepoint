"use client";

import type { CustomerMessageStep, StoreSettings } from "@sidi/shared";
import { SelectField } from "@sidi/ui";
import { ToggleRow } from "@/components/ui";
import { Section } from "./shared";
import styles from "./settings.module.css";

const STEPS: { step: CustomerMessageStep; label: string }[] = [
  { step: "order_confirmed", label: "Order confirmed" },
  { step: "ready", label: "Packed / ready for pickup" },
  { step: "handed_to_rider", label: "Handed to rider" },
  { step: "delivered", label: "Delivered or collected" },
  { step: "refund_sent", label: "Refund sent" },
  { step: "cancelled", label: "Order cancelled" },
];

export function NotificationsTab({
  form,
  update,
}: {
  form: StoreSettings;
  update: (patch: Partial<StoreSettings>) => void;
}) {
  const a = form.alerts;
  const set = (patch: Partial<StoreSettings["alerts"]>) => update({ alerts: { ...a, ...patch } });
  return (
    <>
      <Section title="Alerts for staff" detail="So nobody has to keep checking for new orders.">
        <ToggleRow
          boxed={false}
          title="New order: sound and pop-up"
          detail="On every admin page, for staff at the order's branch and head office."
          checked={a.newOrderPopup}
          onChange={(newOrderPopup) => set({ newOrderPopup })}
        />
        <ToggleRow
          boxed={false}
          title="New order: SMS to the branch manager"
          detail="Useful when nobody is at the computer."
          checked={a.newOrderSms}
          onChange={(newOrderSms) => set({ newOrderSms })}
        />
        <SelectField
          label="Warn when an order waits longer than"
          value={String(a.waitWarningMinutes)}
          onChange={(e) => set({ waitWarningMinutes: Number(e.target.value) })}
          options={[10, 15, 20, 30, 45, 60].map((m) => ({ value: String(m), label: `${m} minutes` }))}
        />
        <ToggleRow
          boxed={false}
          title="Rider waiting for an order"
          detail="When a rider arrives and the order is not packed yet."
          checked={a.riderWaiting}
          onChange={(riderWaiting) => set({ riderWaiting })}
        />
        <ToggleRow
          boxed={false}
          title="Low stock"
          detail="Set alert levels in Inventory."
          checked={a.lowStock}
          onChange={(lowStock) => set({ lowStock })}
        />
      </Section>
      <Section title="Messages to customers" detail="What customers are told at each step, and how.">
        <table className={styles.matrix}>
          <thead>
            <tr>
              <th>Step</th>
              <th>SMS</th>
              <th>WhatsApp</th>
              <th>Email</th>
            </tr>
          </thead>
          <tbody>
            {STEPS.map(({ step, label }) => (
              <tr key={step}>
                <td>{label}</td>
                {(["sms", "whatsapp", "email"] as const).map((channel) => (
                  <td key={channel}>
                    <input
                      type="checkbox"
                      aria-label={`${label} by ${channel}`}
                      checked={form.messages[step][channel]}
                      onChange={(e) =>
                        update({
                          messages: {
                            ...form.messages,
                            [step]: { ...form.messages[step], [channel]: e.target.checked },
                          },
                        })
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p className={styles.fine}>Customers can turn WhatsApp and SMS updates off in their account.</p>
      </Section>
    </>
  );
}
