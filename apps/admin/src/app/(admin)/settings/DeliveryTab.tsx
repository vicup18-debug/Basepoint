"use client";

import { deliveryFeeForDistance, WEEKDAYS, type SettingsDto, type StoreSettings, type Weekday } from "@sidi/shared";
import { Chip, SelectField, TextField } from "@sidi/ui";
import { Overline, ToggleRow } from "@/components/ui";
import { fromNaira, naira, Section, TIMES } from "./shared";
import styles from "./settings.module.css";

const SAMPLE_KM = [2, 4.2, 10, 15];
const DAY_LABEL: Record<Weekday, string> = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

export function DeliveryTab({
  form,
  update,
  data,
}: {
  form: StoreSettings;
  update: (patch: Partial<StoreSettings>) => void;
  data: SettingsDto;
}) {
  const fee = form.deliveryFee;
  const setFee = (patch: Partial<StoreSettings["deliveryFee"]>) => update({ deliveryFee: { ...fee, ...patch } });
  const setHours = (patch: Partial<StoreSettings["hours"]>) => update({ hours: { ...form.hours, ...patch } });
  const cities = [...new Set(data.branches.map((b) => b.city))];
  const others = cities.filter((city) => city !== form.deliveryCity);
  const closes = TIMES.find((t) => t.value === form.hours.closesAt)?.label.replace(":00", "") ?? form.hours.closesAt;

  return (
    <>
      <Section title="Delivery fee" detail="Distance is measured by road from the branch that fulfils the order.">
        <div className={styles.row3}>
          <TextField
            label="Base fee"
            inputMode="numeric"
            value={naira(fee.baseFee)}
            onChange={(e) => setFee({ baseFee: fromNaira(e.target.value) })}
          />
          <TextField
            label="Rate per km"
            inputMode="numeric"
            value={naira(fee.perKm)}
            onChange={(e) => setFee({ perKm: fromNaira(e.target.value) })}
          />
          <SelectField
            label="Round to nearest"
            value={String(fee.roundTo)}
            onChange={(e) => setFee({ roundTo: Number(e.target.value) })}
            options={[
              { value: "1000", label: "₦10" },
              { value: "5000", label: "₦50" },
              { value: "10000", label: "₦100" },
              { value: "50000", label: "₦500" },
            ]}
          />
        </div>
        <div className={styles.row2}>
          <TextField
            label="Minimum fee"
            inputMode="numeric"
            value={naira(fee.minFee)}
            onChange={(e) => setFee({ minFee: fromNaira(e.target.value) })}
          />
          <TextField
            label="Maximum fee"
            inputMode="numeric"
            value={naira(fee.maxFee)}
            onChange={(e) => setFee({ maxFee: fromNaira(e.target.value) })}
          />
        </div>
        <div className={styles.preview}>
          <div className={styles.previewHead}>
            <Overline>What shoppers pay</Overline>
          </div>
          {SAMPLE_KM.map((km) => {
            const value = deliveryFeeForDistance(km, fee);
            const note = value === fee.minFee ? "Minimum fee" : value === fee.maxFee ? "Maximum fee" : null;
            return (
              <div key={km} className={styles.previewRow}>
                <span>{km}km away</span>
                {note && <small>{note}</small>}
                <strong>{naira(value)}</strong>
              </div>
            );
          })}
        </div>
      </Section>

      <Section title="Delivery area">
        <SelectField
          label="Deliver within"
          value={form.deliveryCity}
          onChange={(e) =>
            update({ deliveryCity: e.target.value, pickupOnlyCities: cities.filter((c) => c !== e.target.value) })
          }
          options={cities.map((city) => ({ value: city, label: city }))}
        />
        {others.map((city) => (
          <ToggleRow
            key={city}
            boxed={false}
            title={`${city} branches: pickup only`}
            detail={`Shoppers in ${city} can order for pickup but not delivery.`}
            checked={form.pickupOnlyCities.includes(city)}
            onChange={(on) =>
              update({
                pickupOnlyCities: on
                  ? [...new Set([...form.pickupOnlyCities, city])]
                  : form.pickupOnlyCities.filter((c) => c !== city),
              })
            }
          />
        ))}
        <div className={styles.message}>
          <Overline>Shoppers outside the area see</Overline>
          <p>&ldquo;We do not deliver to this address yet. You can still order and pick up from a branch.&rdquo;</p>
        </div>
      </Section>

      <Section title="Opening hours">
        <ToggleRow
          boxed={false}
          title="Same hours for every branch"
          detail="Turn off to set hours per branch in Branches and staff."
          checked={form.hours.sameForAll}
          onChange={(sameForAll) => setHours({ sameForAll })}
        />
        {form.hours.sameForAll && (
          <div className={styles.row2}>
            <SelectField
              label="Opens"
              value={form.hours.opensAt}
              onChange={(e) => setHours({ opensAt: e.target.value })}
              options={TIMES}
            />
            <SelectField
              label="Closes"
              value={form.hours.closesAt}
              onChange={(e) => setHours({ closesAt: e.target.value })}
              options={TIMES}
            />
          </div>
        )}
        <div className={styles.days} role="group" aria-label="Open on">
          {WEEKDAYS.map((day) => (
            <Chip
              key={day}
              selected={form.hours.days.includes(day)}
              onClick={() =>
                setHours({
                  days: form.hours.days.includes(day)
                    ? form.hours.days.filter((d) => d !== day)
                    : WEEKDAYS.filter((d) => d === day || form.hours.days.includes(d)),
                })
              }
            >
              {DAY_LABEL[day]}
            </Chip>
          ))}
        </div>
        <ToggleRow
          boxed={false}
          title="Accept orders after closing"
          detail={`Orders placed after ${closes} are packed when the branch opens. Shoppers are told at checkout.`}
          checked={form.hours.acceptAfterClosing}
          onChange={(acceptAfterClosing) => setHours({ acceptAfterClosing })}
        />
      </Section>

      <Section title="Pay on delivery or at pickup">
        <ToggleRow
          boxed={false}
          title="Allow pay on delivery or at pickup"
          detail="Only for products switched on in Products. Dispatch riders take transfer or POS, no cash."
          checked={form.payments.payOnDelivery}
          onChange={(payOnDelivery) => update({ payments: { ...form.payments, payOnDelivery } })}
        />
      </Section>
    </>
  );
}
