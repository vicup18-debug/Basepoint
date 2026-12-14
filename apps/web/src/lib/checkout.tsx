"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AddressInput, FulfillmentType, PaymentMethod, SavedAddressDto } from "@sidi/shared";
import { readStored, writeStored } from "./storage";

export interface NewAddress extends AddressInput {
  isDefault: boolean;
}

export interface CheckoutState {
  fulfillment: FulfillmentType;
  /** A saved address id, or "new" for the address typed into the form. */
  addressChoice: string | null;
  newAddress: NewAddress | null;
  note: string;
  paymentMethod: PaymentMethod;
  /** Contact for pickup orders when the shopper isn't known yet. */
  contact: { fullName: string; phone: string };
  /** An order sent to Paystack and not yet confirmed, so Back from Paystack doesn't place it twice. */
  pendingPayment: PendingPayment | null;
  /** The branch chosen under "Choose a branch" (pickup). */
  pickupBranch: { id: string; label: string } | null;
}

export interface PendingPayment {
  reference: string;
  orderNumber: string;
}

const INITIAL: CheckoutState = {
  fulfillment: "delivery",
  addressChoice: null,
  newAddress: null,
  note: "",
  paymentMethod: "card",
  contact: { fullName: "", phone: "" },
  pendingPayment: null,
  pickupBranch: null,
};

const STORAGE_KEY = "sidi.checkout.v1";

interface CheckoutContextValue extends CheckoutState {
  ready: boolean;
  update: (patch: Partial<CheckoutState>) => void;
  /** Saved straight to storage, because the page is about to navigate to Paystack. */
  rememberPayment: (payment: PendingPayment) => void;
  reset: () => void;
}

const CheckoutContext = createContext<CheckoutContextValue | null>(null);

export function CheckoutProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CheckoutState>(INITIAL);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setState({ ...INITIAL, ...readStored<Partial<CheckoutState>>(STORAGE_KEY, {}, "session") });
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) writeStored(STORAGE_KEY, state, "session");
  }, [state, ready]);

  const value = useMemo<CheckoutContextValue>(
    () => ({
      ...state,
      ready,
      update: (patch) => setState((current) => ({ ...current, ...patch })),
      rememberPayment: (pendingPayment) => {
        writeStored(STORAGE_KEY, { ...state, pendingPayment }, "session");
        setState((current) => ({ ...current, pendingPayment }));
      },
      reset: () => setState(INITIAL),
    }),
    [state, ready],
  );
  return <CheckoutContext.Provider value={value}>{children}</CheckoutContext.Provider>;
}

export function useCheckout(): CheckoutContextValue {
  const context = useContext(CheckoutContext);
  if (!context) throw new Error("useCheckout must be used inside <CheckoutProvider>");
  return context;
}

/** The address the order will go to, whether saved or newly typed. */
export function selectedAddress(
  state: Pick<CheckoutState, "addressChoice" | "newAddress">,
  saved: SavedAddressDto[],
): (AddressInput & { id?: string }) | null {
  if (state.addressChoice === "new") return state.newAddress;
  const match = saved.find((address) => address.id === state.addressChoice);
  if (!match) return null;
  return {
    id: match.id,
    label: match.label,
    name: match.name ?? undefined,
    fullName: match.fullName,
    phone: match.phone,
    line1: match.line1,
    area: match.area ?? "",
    city: match.city,
    state: match.state,
    landmark: match.landmark ?? undefined,
    latitude: match.latitude ?? undefined,
    longitude: match.longitude ?? undefined,
  };
}

export function formatAddress(address: Pick<AddressInput, "line1" | "area" | "city">): string {
  return [address.line1, address.area, address.city].filter(Boolean).join(", ");
}

/** "+2348031234567" or "08031234567" → "0803 123 4567", as the design shows numbers. */
export function formatPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("234") ? `0${digits.slice(3)}` : digits;
  return local.length === 11 ? `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}` : phone;
}
