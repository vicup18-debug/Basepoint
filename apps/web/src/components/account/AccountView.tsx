"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, Bell, CircleCheck, CreditCard, House, MapPin, Plus, Truck, User } from "lucide-react";
import {
  displayPhone,
  looksLikeEmail,
  type AccountDto,
  type NotificationPrefsDto,
  type SavedAddressDto,
  type SavedCardDto,
} from "@sidi/shared";
import { Badge, Button, Dialog, PhoneField, TextField, Toggle, cx } from "@sidi/ui";
import { CodeInput } from "@/components/auth/CodeInput";
import { AddressForm } from "@/components/checkout/AddressForm";
import { ApiError, storeApi } from "@/lib/api";
import type { NewAddress } from "@/lib/checkout";
import { useSession } from "@/lib/session";
import styles from "./Account.module.css";

const SECTIONS = [
  { id: "personal", label: "Personal details", Icon: User },
  { id: "addresses", label: "Addresses", Icon: MapPin },
  { id: "payment", label: "Payment methods", Icon: CreditCard },
  { id: "notifications", label: "Notifications", Icon: Bell },
] as const;

const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "Something went wrong. Please try again.";

/** Local number without the leading 0, for the +234 field: "803 123 4567". */
const localPhone = (phone: string | null) => (phone ? displayPhone(phone).replace(/^0/, "") : "");

export function AccountView({ account, addresses }: { account: AccountDto; addresses: SavedAddressDto[] }) {
  const { signOut } = useSession();
  const [active, setActive] = useState<string>("personal");
  const { shopper, counts } = account;

  return (
    <div className={styles.page}>
      <section className={styles.summary} aria-label="Your account">
        <span className={styles.avatar} aria-hidden>
          {shopper.initials}
        </span>
        <div className={styles.who}>
          <h1 className={styles.name}>{shopper.fullName}</h1>
          <p className={styles.contact}>
            {[shopper.phone ? displayPhone(shopper.phone) : null, shopper.email].filter(Boolean).join(" · ")}
          </p>
        </div>
        <dl className={styles.stats}>
          <Stat value={counts.orders} label="Orders" href="/orders" />
          <Stat value={counts.savedItems} label="Saved items" href="/saved" />
          <Stat value={counts.addresses} label="Addresses" href="#addresses" />
        </dl>
      </section>

      <div className={styles.columns}>
        <nav className={styles.nav} aria-label="Account sections">
          {SECTIONS.map(({ id, label, Icon }) => (
            <a
              key={id}
              href={`#${id}`}
              className={cx(styles.navItem, active === id && styles.navItemActive)}
              aria-current={active === id ? "true" : undefined}
              onClick={() => setActive(id)}
            >
              <Icon aria-hidden strokeWidth={2} />
              {label}
            </a>
          ))}
          <Link href="/orders" prefetch={false} className={styles.navItem}>
            <Truck aria-hidden strokeWidth={2} />
            Orders
          </Link>
          <hr className={styles.navRule} />
          <button type="button" className={styles.signOut} onClick={() => void signOut()}>
            Sign out
          </button>
        </nav>

        <div className={styles.sections}>
          <PersonalDetails account={account} />
          <Addresses addresses={addresses} />
          <SavedCards cards={account.cards} />
          <Notifications initial={account.notifications} hasEmail={Boolean(shopper.email)} />
        </div>
      </div>
    </div>
  );
}

function Stat({ value, label, href }: { value: number; label: string; href: string }) {
  return (
    <a href={href} className={styles.stat}>
      <dd>{value}</dd>
      <dt>{label}</dt>
    </a>
  );
}

function Section({
  id,
  title,
  subtitle,
  action,
  children,
}: {
  id: string;
  title: string;
  subtitle: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className={styles.card} aria-labelledby={`${id}-title`}>
      <div className={styles.cardHead}>
        <div>
          <h2 id={`${id}-title`} className={styles.cardTitle}>
            {title}
          </h2>
          <p className={styles.cardSub}>{subtitle}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Status({ error, success }: { error?: string | null; success?: string | null }) {
  if (error) {
    return (
      <p className={cx(styles.status, styles.statusError)} role="alert">
        <AlertCircle aria-hidden strokeWidth={2} />
        {error}
      </p>
    );
  }
  if (success) {
    return (
      <p className={cx(styles.status, styles.statusSuccess)} role="status">
        <CircleCheck aria-hidden strokeWidth={2} />
        {success}
      </p>
    );
  }
  return null;
}

/* ---------------- Personal details ---------------- */

function PersonalDetails({ account }: { account: AccountDto }) {
  const router = useRouter();
  const { setShopper } = useSession();
  const { shopper } = account;
  const [fullName, setFullName] = useState(shopper.fullName);
  const [email, setEmail] = useState(shopper.email ?? "");
  const [phone, setPhone] = useState(localPhone(shopper.phone));
  const [errors, setErrors] = useState<{ fullName?: string; email?: string; phone?: string }>({});
  const [status, setStatus] = useState<{ error?: string; success?: string }>({});
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState<{ phone: string; display: string; devCode?: string } | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);

  const phoneChanged = phone.replace(/\D/g, "") !== localPhone(shopper.phone).replace(/\D/g, "");

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const next: typeof errors = {};
    if (fullName.trim().length < 2) next.fullName = "Enter your full name.";
    if (email.trim() && !looksLikeEmail(email)) next.email = "Enter a valid email address.";
    if (phoneChanged && phone.replace(/\D/g, "").length < 10) next.phone = "Enter a valid phone number.";
    setErrors(next);
    setStatus({});
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      const result = await storeApi.updateProfile({ fullName: fullName.trim(), email: email.trim() });
      setShopper(result.shopper);
      if (phoneChanged) {
        // A new number only counts once its code is entered.
        const step = await storeApi.phoneCode(phone);
        setVerifying({ phone: step.phone ?? phone, display: step.displayPhone ?? phone, devCode: step.devCode });
      } else {
        setStatus({ success: "Saved." });
        router.refresh();
      }
    } catch (caught) {
      setStatus({ error: messageOf(caught) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      id="personal"
      title="Personal details"
      subtitle="Used for your orders and receipts."
      action={
        <Button variant="tonal" size="medium" type="submit" form="personal-form" disabled={busy}>
          {busy ? "Saving…" : "Save changes"}
        </Button>
      }
    >
      <form id="personal-form" className={styles.grid} onSubmit={save} noValidate>
        <TextField
          label="Full name"
          autoComplete="name"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          error={errors.fullName}
        />
        <PhoneField
          label="Phone number"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          error={errors.phone}
          helper={
            phoneChanged ? (
              "We will text a code to confirm the new number."
            ) : shopper.phoneVerified ? (
              <span className={styles.verified}>Verified</span>
            ) : (
              "Not verified yet"
            )
          }
        />
        <TextField
          label="Email address"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          error={errors.email}
        />
        <TextField
          label="Password"
          type="password"
          value={shopper.hasPassword ? "••••••••••" : ""}
          placeholder={shopper.hasPassword ? undefined : "No password yet"}
          readOnly
          tabIndex={-1}
          helper={
            <button type="button" className={styles.link} onClick={() => setChangingPassword(true)}>
              {shopper.hasPassword ? "Change password" : "Set a password"}
            </button>
          }
        />
      </form>
      <Status {...status} />

      {verifying && (
        <VerifyPhoneDialog
          phone={verifying.phone}
          display={verifying.display}
          devCode={verifying.devCode}
          onClose={() => setVerifying(null)}
          onVerified={() => {
            setVerifying(null);
            setStatus({ success: "Your new number is confirmed." });
            router.refresh();
          }}
        />
      )}
      {changingPassword && (
        <PasswordDialog
          hasPassword={shopper.hasPassword}
          hasEmail={Boolean(shopper.email)}
          onClose={() => setChangingPassword(false)}
          onSaved={() => {
            setChangingPassword(false);
            setStatus({ success: "Password saved." });
            router.refresh();
          }}
        />
      )}
    </Section>
  );
}

function VerifyPhoneDialog({
  phone,
  display,
  devCode,
  onClose,
  onVerified,
}: {
  phone: string;
  display: string;
  devCode?: string;
  onClose: () => void;
  onVerified: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const verify = async (value: string) => {
    if (value.length !== 6) {
      setError("Enter the 6-digit code we sent you.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await storeApi.phoneVerify(phone, value);
      onVerified();
    } catch (caught) {
      setError(messageOf(caught));
      setBusy(false);
    }
  };

  return (
    <Dialog labelledBy="verify-title" onClose={onClose} centered>
      <div className={styles.dialog}>
        <h2 id="verify-title" className="t-h3">
          Confirm your new number
        </h2>
        <p className={styles.dialogText}>We sent a 6-digit code to {display}.</p>
        <form
          className={styles.dialogForm}
          onSubmit={(event) => {
            event.preventDefault();
            void verify(code);
          }}
        >
          <CodeInput
            value={code}
            onChange={(value) => {
              setCode(value);
              if (value.length === 6) void verify(value);
            }}
            invalid={Boolean(error)}
            disabled={busy}
          />
          {devCode && <p className={styles.devCode}>Development code: {devCode}</p>}
          <Status error={error} />
          <Button type="submit" fullWidth disabled={busy}>
            {busy ? "Checking…" : "Verify"}
          </Button>
        </form>
      </div>
    </Dialog>
  );
}

function PasswordDialog({
  hasPassword,
  hasEmail,
  onClose,
  onSaved,
}: {
  hasPassword: boolean;
  hasEmail: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (next.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await storeApi.changePassword({ currentPassword: hasPassword ? current : undefined, newPassword: next });
      onSaved();
    } catch (caught) {
      setError(messageOf(caught));
      setBusy(false);
    }
  };

  return (
    <Dialog labelledBy="password-title" onClose={onClose}>
      <form className={styles.dialogForm} onSubmit={submit} noValidate>
        <h2 id="password-title" className="t-h3">
          {hasPassword ? "Change password" : "Set a password"}
        </h2>
        <p className={styles.dialogText}>
          {hasEmail
            ? "Use it with your email to sign in. You can always sign in with a code to your phone too."
            : "Add an email address first: passwords sign you in with your email."}
        </p>
        {hasPassword && (
          <TextField
            label="Current password"
            type="password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
        )}
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          helper="At least 8 characters."
          value={next}
          onChange={(event) => setNext(event.target.value)}
        />
        <Status error={error} />
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" disabled={busy || !hasEmail}>
            {busy ? "Saving…" : "Save password"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/* ---------------- Addresses ---------------- */

function Addresses({ addresses }: { addresses: SavedAddressDto[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<{ id?: string; values: Partial<NewAddress> } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      router.refresh();
    } catch (caught) {
      setError(messageOf(caught));
    }
  };

  return (
    <Section
      id="addresses"
      title="Addresses"
      subtitle="Your default address is used for delivery fees."
      action={
        <Button
          variant="tonal"
          size="medium"
          icon={<Plus aria-hidden strokeWidth={2.25} />}
          onClick={() => setEditing({ values: {} })}
        >
          Add address
        </Button>
      }
    >
      {addresses.length === 0 ? (
        <p className={styles.empty}>No saved addresses yet. Add one to check out faster.</p>
      ) : (
        <ul className={styles.addresses}>
          {addresses.map((address) => {
            const Icon = address.label === "Home" ? House : MapPin;
            return (
              <li key={address.id} className={cx(styles.address, address.isDefault && styles.addressDefault)}>
                <div className={styles.addressTop}>
                  <span className={styles.addressIcon}>
                    <Icon aria-hidden strokeWidth={2} />
                  </span>
                  <span className={styles.addressName}>
                    {address.label === "Other" ? (address.name ?? "Other") : address.label}
                  </span>
                  {address.isDefault && <Badge tone="brand">Default</Badge>}
                </div>
                <p className={styles.addressText}>
                  {[address.line1, address.area, address.city].filter(Boolean).join(", ")}.{" "}
                  {displayPhone(address.phone)}
                </p>
                <p className={styles.addressLinks}>
                  <button
                    type="button"
                    className={styles.link}
                    onClick={() =>
                      setEditing({
                        id: address.id,
                        values: {
                          label: address.label,
                          name: address.name ?? undefined,
                          fullName: address.fullName,
                          phone: localPhone(address.phone),
                          line1: address.line1,
                          area: address.area ?? "",
                          city: address.city,
                          landmark: address.landmark ?? undefined,
                          latitude: address.latitude ?? undefined,
                          longitude: address.longitude ?? undefined,
                          isDefault: address.isDefault,
                        },
                      })
                    }
                  >
                    Edit
                  </button>
                  {!address.isDefault && (
                    <button
                      type="button"
                      className={styles.link}
                      onClick={() => void run(() => storeApi.defaultAddress(address.id))}
                    >
                      Set as default
                    </button>
                  )}
                  <button
                    type="button"
                    className={styles.mutedLink}
                    onClick={() => void run(() => storeApi.deleteAddress(address.id))}
                  >
                    Delete
                  </button>
                </p>
              </li>
            );
          })}
        </ul>
      )}
      <Status error={error} />
      {editing && (
        <AddressForm
          initial={editing.values}
          onCancel={() => setEditing(null)}
          onSave={async (address) => {
            if (editing.id) await storeApi.updateAddress(editing.id, address);
            else await storeApi.addAddress(address);
            setEditing(null);
            router.refresh();
          }}
          onDelete={
            editing.id
              ? async () => {
                  await storeApi.deleteAddress(editing.id!);
                  setEditing(null);
                  router.refresh();
                }
              : undefined
          }
        />
      )}
    </Section>
  );
}

/* ---------------- Saved cards ---------------- */

function SavedCards({ cards }: { cards: SavedCardDto[] }) {
  const router = useRouter();
  const [removing, setRemoving] = useState<SavedCardDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const remove = async () => {
    if (!removing) return;
    setBusy(true);
    setError(null);
    try {
      await storeApi.removeCard(removing.id);
      setRemoving(null);
      router.refresh();
    } catch (caught) {
      setError(messageOf(caught));
      setRemoving(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section
      id="payment"
      title="Saved cards"
      subtitle="New cards are added at checkout. Card details stay with our payment partner."
    >
      {cards.length === 0 ? (
        <p className={styles.empty}>
          No saved cards yet. Pay by card at checkout and we&apos;ll keep it here for next time.
        </p>
      ) : (
        <ul className={styles.cards}>
          {cards.map((card) => (
            <li key={card.id} className={styles.cardRow}>
              <div className={styles.bankCard} aria-label={`${card.brand} ending ${card.last4}`}>
                <div className={styles.bankCardTop}>
                  <span>{card.isDefault ? "Default card" : "Saved card"}</span>
                  <strong>{card.brand.toUpperCase()}</strong>
                </div>
                <p className={styles.bankCardNumber}>•••• •••• •••• {card.last4}</p>
                <div className={styles.bankCardBottom}>
                  <span>{card.holderName}</span>
                  <span>
                    {card.expMonth}/{card.expYear.slice(-2)}
                  </span>
                </div>
              </div>
              <button type="button" className={styles.removeCard} onClick={() => setRemoving(card)}>
                Remove card
              </button>
            </li>
          ))}
        </ul>
      )}
      <Status error={error} />
      {removing && (
        <Dialog labelledBy="remove-card-title" onClose={() => setRemoving(null)} width={440}>
          <div className={styles.dialogForm}>
            <h2 id="remove-card-title" className="t-h3">
              Remove card ending {removing.last4}?
            </h2>
            <p className={styles.dialogText}>You can add it again by paying with it at checkout.</p>
            <div className={styles.dialogActions}>
              <Button variant="secondary" onClick={() => setRemoving(null)} disabled={busy}>
                Keep card
              </Button>
              <Button onClick={() => void remove()} disabled={busy}>
                {busy ? "Removing…" : "Remove card"}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </Section>
  );
}

/* ---------------- Notifications ---------------- */

const NOTIFICATIONS: { key: keyof NotificationPrefsDto; title: string; text: string }[] = [
  { key: "sms", title: "Order updates by SMS", text: "Every step from packed to delivered." },
  { key: "whatsapp", title: "Order updates on WhatsApp", text: "The same updates, on WhatsApp." },
  { key: "email", title: "Receipts by email", text: "A receipt for every paid order." },
  { key: "deals", title: "Deals and offers", text: "Weekly deals by SMS and WhatsApp." },
];

function Notifications({ initial, hasEmail }: { initial: NotificationPrefsDto; hasEmail: boolean }) {
  const [prefs, setPrefs] = useState(initial);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (key: keyof NotificationPrefsDto, value: boolean) => {
    setPrefs((current) => ({ ...current, [key]: value }));
    setError(null);
    try {
      setPrefs(await storeApi.updateNotifications({ [key]: value }));
    } catch (caught) {
      setPrefs((current) => ({ ...current, [key]: !value }));
      setError(messageOf(caught));
    }
  };

  return (
    <Section id="notifications" title="Notifications" subtitle="Choose how we keep you updated.">
      <ul className={styles.toggles}>
        {NOTIFICATIONS.map((item) => (
          <li key={item.key}>
            <label className={styles.toggleRow}>
              <span>
                <span className={styles.toggleTitle}>{item.title}</span>
                <span className={styles.toggleText}>
                  {item.key === "email" && !hasEmail ? "Add an email address above to get receipts." : item.text}
                </span>
              </span>
              <Toggle checked={prefs[item.key]} onChange={(event) => void toggle(item.key, event.target.checked)} />
            </label>
          </li>
        ))}
      </ul>
      <Status error={error} />
    </Section>
  );
}
