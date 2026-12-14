"use client";

import { useState, type FormEvent } from "react";
import type { AdminBranchOption, AdminRiderRow } from "@sidi/shared";
import { Button, Drawer, PhoneField, SelectField, TextField } from "@sidi/ui";
import { api } from "@/lib/api";
import { formatPhone, toKobo } from "@/lib/format";
import { ErrorNote, ToggleRow } from "@/components/ui";
import styles from "./riders.module.css";

const VEHICLES = [
  { value: "motorbike", label: "Motorbike" },
  { value: "bicycle", label: "Bicycle" },
  { value: "tricycle", label: "Tricycle (keke)" },
  { value: "car", label: "Car" },
];

/**
 * "Add rider" drawer; also edits a rider. Riders come from dispatch companies, so there's no
 * rider type: the design's "Third-party" fields, plus the company.
 */
export function RiderDrawer({
  rider,
  providers,
  defaultProvider,
  branches,
  onClose,
  onSaved,
}: {
  rider: AdminRiderRow | null;
  providers: string[];
  defaultProvider: string;
  branches: AdminBranchOption[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [provider, setProvider] = useState(rider?.provider ?? defaultProvider);
  const [fullName, setFullName] = useState(rider?.name ?? "");
  const [phone, setPhone] = useState(rider ? formatPhone(rider.phone).replace(/^0/, "") : "");
  const [fee, setFee] = useState(rider?.feePerDelivery ? String(rider.feePerDelivery / 100) : "");
  const [vehicle, setVehicle] = useState(rider?.vehicle ?? "motorbike");
  const [branchId, setBranchId] = useState(rider?.branchId ?? branches[0]?.id ?? "");
  const [idNumber, setIdNumber] = useState(rider?.idNumber ?? "");
  const [canBeOffered, setCanBeOffered] = useState(rider?.canBeOffered ?? true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = fullName.trim().split(" ")[0] || "them";

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (fullName.trim().length < 2) return setError("Enter the rider's full name.");
    if (phone.replace(/\D/g, "").length < 10) return setError("Enter a valid phone number.");
    if (provider.trim().length < 2) return setError("Enter the dispatch company the rider works for.");
    if (!fee) return setError("Enter the usual fee per delivery.");
    setBusy(true);
    setError(null);
    const input = {
      fullName: fullName.trim(),
      phone: phone.replace(/\s/g, ""),
      provider: provider.trim(),
      feePerDelivery: toKobo(fee),
      vehicle,
      branchId: branchId || null,
      idNumber: idNumber.trim() || (rider ? undefined : null),
      canBeOffered,
    };
    try {
      if (rider) await api.updateRider(rider.id, input);
      else await api.addRider(input);
      onSaved(rider ? `${fullName.trim()} updated.` : `${fullName.trim()} added.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't save the rider.");
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!rider) return;
    setBusy(true);
    try {
      await api.updateRider(rider.id, { isActive: false });
      onSaved(`${rider.name} removed from riders.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't remove the rider.");
      setBusy(false);
    }
  };

  return (
    <Drawer
      title={rider ? "Edit rider" : "Add rider"}
      onClose={onClose}
      footer={
        <>
          {rider && (
            <button type="button" className={styles.remove} onClick={remove} disabled={busy}>
              Remove rider
            </button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="brand" onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : rider ? "Save changes" : "Add rider"}
          </Button>
        </>
      }
    >
      <form onSubmit={submit} className={styles.form} noValidate>
        <TextField label="Full name" value={fullName} onChange={(event) => setFullName(event.target.value)} />
        <PhoneField
          label="Phone number"
          placeholder="803 123 4567"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          helper="We send delivery details to this number by SMS. It's also how they sign in to the rider app."
        />
        <TextField
          label="Dispatch company"
          placeholder="The company that sends this rider"
          list="dispatch-companies"
          autoComplete="off"
          value={provider}
          onChange={(event) => setProvider(event.target.value)}
        />
        <datalist id="dispatch-companies">
          {providers.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <div className={styles.row}>
          <TextField
            label="Usual fee per delivery"
            inputMode="numeric"
            placeholder="₦1,000"
            value={fee ? `₦${Number(fee).toLocaleString("en-NG")}` : ""}
            onChange={(event) => setFee(event.target.value.replace(/[^\d]/g, ""))}
          />
          <SelectField
            label="Vehicle"
            value={vehicle}
            onChange={(event) => setVehicle(event.target.value)}
            options={VEHICLES}
          />
        </div>
        <SelectField
          label="Usually works near"
          value={branchId}
          onChange={(event) => setBranchId(event.target.value)}
          options={branches.map((branch) => ({ value: branch.id, label: `${branch.name} branch` }))}
        />
        <TextField
          label="ID number (optional)"
          placeholder="NIN or driver's licence number"
          value={idNumber}
          onChange={(event) => setIdNumber(event.target.value)}
        />
        <ToggleRow
          title="Can be offered orders now"
          detail={`Turn off to keep ${first} on the list without sending orders.`}
          checked={canBeOffered}
          onChange={setCanBeOffered}
        />
        {error && <ErrorNote>{error}</ErrorNote>}
        <button type="submit" hidden />
      </form>
    </Drawer>
  );
}
