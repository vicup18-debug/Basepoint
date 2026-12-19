"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, MapPin, X } from "lucide-react";
import { Button, Checkbox, Chip, PhoneField, SelectField, TextField, cx } from "@sidi/ui";
import { storeApi } from "@/lib/api";
import type { NewAddress } from "@/lib/checkout";
import styles from "./Checkout.module.css";

const LABELS = ["Home", "Work", "Other"] as const;
const STATE_FOR_CITY: Record<string, string> = { Abuja: "FCT", Kaduna: "Kaduna" };
const PHONE_PATTERN = /^(\+?234|0)?[789][01]\d{8}$/;

type Errors = Partial<Record<"fullName" | "phone" | "line1" | "area", string>>;

/**
 * "Add a new address" and "Address: Edit" dialogs from the design, over checkout and on
 * the Account page. Editing hides "Use my current location" and offers "Delete this address".
 */
export function AddressForm({
  initial,
  onSave,
  onCancel,
  onDelete,
  onSwitchToPickup,
  deliveryOnly = false,
}: {
  initial?: Partial<NewAddress>;
  /** May be async (saving to the account); an error message it throws is shown in the dialog. */
  onSave: (address: NewAddress) => void | Promise<void>;
  onCancel: () => void;
  /** Editing a saved address: shows "Delete this address". */
  onDelete?: () => void | Promise<void>;
  /** At checkout: "Switch to pickup" under the outside-the-delivery-area warning. */
  onSwitchToPickup?: () => void;
  /** Marketplace items can't be picked up, so the pickup suggestion is left out. */
  deliveryOnly?: boolean;
}) {
  const editing = Boolean(initial?.line1);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [label, setLabel] = useState<string>(initial?.label ?? "Home");
  const [name, setName] = useState(initial?.name ?? "");
  const [fullName, setFullName] = useState(initial?.fullName ?? "");
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [line1, setLine1] = useState(initial?.line1 ?? "");
  const [city, setCity] = useState(initial?.city ?? "Kaduna");
  // Delivery is only within this city (Settings); others can be saved for pickup.
  const [deliveryCity, setDeliveryCity] = useState("Kaduna");
  const [area, setArea] = useState(initial?.area ?? "");
  const [landmark, setLandmark] = useState(initial?.landmark ?? "");
  const [isDefault, setIsDefault] = useState(initial?.isDefault ?? false);
  const [coords, setCoords] = useState<{ latitude: number; longitude: number } | null>(
    initial?.latitude !== undefined && initial?.longitude !== undefined
      ? { latitude: initial.latitude, longitude: initial.longitude }
      : null,
  );
  const [locationStatus, setLocationStatus] = useState<string | null>(null);
  const [areas, setAreas] = useState<{ city: string; areas: string[] }[]>([]);
  const [errors, setErrors] = useState<Errors>({});
  const dialogRef = useRef<HTMLDivElement>(null);
  // Read through a ref so a new onCancel from the parent doesn't re-run the setup below.
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  useEffect(() => {
    storeApi
      .areas()
      .then(setAreas)
      .catch(() => setAreas([]));
    storeApi
      .store()
      .then((info) => setDeliveryCity(info.deliveryCity))
      .catch(() => undefined);
    const previouslyFocused = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>("button, input")?.focus();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && cancelRef.current();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previouslyFocused?.focus?.();
    };
  }, []);

  const cityAreas = areas.find((entry) => entry.city === city)?.areas ?? [];

  const useLocation = () => {
    if (!("geolocation" in navigator)) {
      setLocationStatus("Your browser can't share location. Enter the address below.");
      return;
    }
    setLocationStatus("Finding you…");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setLocationStatus("Location added. Fill in the street and area so the rider can find you.");
      },
      () => setLocationStatus("We couldn't get your location. Enter the address below."),
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next: Errors = {};
    if (fullName.trim().length < 2) next.fullName = "Enter the name of the person receiving the order.";
    if (!PHONE_PATTERN.test(phone.replace(/\s/g, ""))) next.phone = "Enter a valid phone number, e.g. 803 123 4567.";
    if (line1.trim().length < 3) next.line1 = "Enter the house number and street.";
    if (!area) next.area = "Choose an area.";
    setErrors(next);
    if (Object.keys(next).length > 0) {
      dialogRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    const address: NewAddress = {
      label,
      name: label === "Other" ? name.trim() || undefined : undefined,
      fullName: fullName.trim(),
      phone: phone.replace(/\s/g, ""),
      line1: line1.trim(),
      area,
      city,
      state: STATE_FOR_CITY[city] ?? city,
      landmark: landmark.trim() || undefined,
      latitude: coords?.latitude,
      longitude: coords?.longitude,
      isDefault,
    };
    void run(() => onSave(address));
  };

  const run = async (action: () => void | Promise<void>) => {
    setBusy(true);
    setFormError(null);
    try {
      await action();
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Something went wrong. Please try again.");
      setBusy(false);
    }
  };

  return (
    <div className={styles.overlay} onClick={(event) => event.target === event.currentTarget && onCancel()}>
      <div ref={dialogRef} className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="address-title">
        <form onSubmit={submit} noValidate style={{ display: "contents" }}>
          <div className={styles.modalHead}>
            <h2 id="address-title" className="t-h3">
              {editing ? "Edit address" : "Add a new address"}
            </h2>
            <button type="button" className={styles.close} onClick={onCancel} aria-label="Close">
              <X aria-hidden strokeWidth={2} />
            </button>
          </div>

          {!editing && (
            <>
              <Button variant="tonal" fullWidth icon={<MapPin aria-hidden strokeWidth={2} />} onClick={useLocation}>
                Use my current location
              </Button>
              {locationStatus && (
                <p className={styles.locationStatus} role="status">
                  {locationStatus}
                </p>
              )}
              <p className={styles.or}>or enter it yourself</p>
            </>
          )}

          <fieldset className={styles.labelGroup}>
            <legend>Label this address</legend>
            <div className={styles.chipRow}>
              {LABELS.map((option) => (
                <Chip key={option} selected={label === option} onClick={() => setLabel(option)}>
                  {option}
                </Chip>
              ))}
            </div>
          </fieldset>

          {label === "Other" && (
            <TextField
              label="Name this address"
              placeholder="For example: Emi's house, Mum's place"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
            />
          )}
          <div className={styles.contactRow}>
            <TextField
              label="Full name"
              placeholder="For example: Ada Okafor"
              autoComplete="name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              error={errors.fullName}
            />
            <PhoneField
              label="Phone number"
              placeholder="803 123 4567"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              error={errors.phone}
            />
          </div>
          <TextField
            label="Street address"
            placeholder="House number and street name"
            autoComplete="street-address"
            value={line1}
            onChange={(event) => setLine1(event.target.value)}
            error={errors.line1}
          />
          <div className={styles.contactRow}>
            <SelectField
              label="Area"
              placeholder="Select area"
              value={area}
              onChange={(event) => setArea(event.target.value)}
              options={cityAreas.map((value) => ({ value, label: value }))}
              error={errors.area}
            />
            <SelectField
              label="City"
              value={city}
              onChange={(event) => {
                setCity(event.target.value);
                setArea("");
              }}
              options={(areas.length ? areas.map((entry) => entry.city) : ["Kaduna", "Abuja"]).map((value) => ({
                value,
                label: value,
              }))}
            />
          </div>
          <TextField
            label="Nearest landmark (optional)"
            placeholder="For example: opposite Banex Plaza"
            value={landmark}
            onChange={(event) => setLandmark(event.target.value)}
          />
          <Checkbox
            label="Make this my default address"
            checked={isDefault}
            onChange={(event) => setIsDefault(event.target.checked)}
          />
          {city !== deliveryCity && (
            <div className={cx(styles.notice, styles.noticeSpaced)} role="status">
              <AlertCircle aria-hidden strokeWidth={2} />
              <div>
                <p className={styles.noticeTitle}>We do not deliver to {city} yet</p>
                <p className={styles.noticeText}>
                  You can save this address, but delivery is only within {deliveryCity} for now.
                  {deliveryOnly ? "" : " You can still order and pick up from a Base Point branch."}
                </p>
                {onSwitchToPickup && (
                  <button
                    type="button"
                    className={styles.noticeLink}
                    onClick={() => {
                      onSwitchToPickup();
                      onCancel();
                    }}
                  >
                    Switch to pickup
                  </button>
                )}
              </div>
            </div>
          )}
          {formError && (
            <p className={cx(styles.note, styles.noteError)} role="alert">
              <AlertCircle aria-hidden strokeWidth={2} />
              {formError}
            </p>
          )}
          <div className={styles.modalFooter}>
            {editing && onDelete && (
              <button type="button" className={styles.deleteLink} onClick={() => void run(onDelete)} disabled={busy}>
                Delete this address
              </button>
            )}
            <Button variant="secondary" onClick={onCancel} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? "Saving…" : editing ? "Save changes" : "Save address"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
