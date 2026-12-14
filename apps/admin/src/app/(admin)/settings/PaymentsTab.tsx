"use client";

import type { SettingsDto, StoreSettings } from "@sidi/shared";
import { Badge, TextField } from "@sidi/ui";
import { ToggleRow } from "@/components/ui";
import { fromNaira, naira, Section } from "./shared";
import styles from "./settings.module.css";

export function PaymentsTab({
  form,
  update,
  data,
}: {
  form: StoreSettings;
  update: (patch: Partial<StoreSettings>) => void;
  data: SettingsDto;
}) {
  const p = form.payments;
  const set = (patch: Partial<StoreSettings["payments"]>) => update({ payments: { ...p, ...patch } });
  const provider = data.paymentProvider;
  return (
    <>
      <Section
        title="Payment provider"
        detail="Handles card, transfer and mobile money payments. Set up by the developers."
        action={
          <Badge tone={provider.connected ? "success" : "warning"}>
            {provider.connected ? "Connected" : "Not connected"}
          </Badge>
        }
      >
        <div className={styles.provider}>
          <span className={styles.providerLogo} aria-hidden />
          <span className={styles.providerText}>
            <strong>{provider.name}</strong>
            <span>{provider.detail}</span>
          </span>
          <a href="https://dashboard.paystack.com" target="_blank" rel="noreferrer" className={styles.link}>
            Manage
          </a>
        </div>
      </Section>
      <Section title="Payment methods shoppers can use" detail="Turning one off hides it at checkout straight away.">
        <ToggleRow
          boxed={false}
          title="Card"
          detail="Visa, Mastercard and Verve. Shoppers can save cards."
          checked={p.card}
          onChange={(card) => set({ card })}
        />
        <ToggleRow
          boxed={false}
          title="Bank transfer"
          detail="A one-time account number, confirmed automatically."
          checked={p.bankTransfer}
          onChange={(bankTransfer) => set({ bankTransfer })}
        />
        <ToggleRow
          boxed={false}
          title="Mobile money"
          detail="Pay from a mobile money wallet."
          checked={p.mobileMoney}
          onChange={(mobileMoney) => set({ mobileMoney })}
        />
        <ToggleRow
          boxed={false}
          title="Pay on delivery or at pickup"
          detail="Only for products allowed in Products. On delivery: transfer or POS to the rider, no cash. At pickup: transfer, POS or cash at the counter."
          checked={p.payOnDelivery}
          onChange={(payOnDelivery) => set({ payOnDelivery })}
        />
      </Section>
      <Section title="Refunds" detail="For unavailable items, lighter weighed items and cancelled orders.">
        <ToggleRow
          boxed={false}
          title="Refund automatically"
          detail="Money goes back to the original payment method without staff approval."
          checked={p.refundAutomatically}
          onChange={(refundAutomatically) => set({ refundAutomatically })}
        />
        <TextField
          label="Ask the main admin to approve refunds above"
          inputMode="numeric"
          value={naira(p.refundApprovalAbove)}
          onChange={(e) => set({ refundApprovalAbove: fromNaira(e.target.value) })}
          helper="Smaller refunds go through automatically."
        />
      </Section>
    </>
  );
}
