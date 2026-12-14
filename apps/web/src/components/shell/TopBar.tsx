"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, ChevronDown, LogOut, MapPin, Menu, Plus, ShoppingCart, User } from "lucide-react";
import type { SavedAddressDto } from "@sidi/shared";
import { buttonClassName, cx } from "@sidi/ui";
import { storeApi } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { useSession } from "@/lib/session";
import { SearchBox } from "./SearchBox";
import styles from "./Shell.module.css";

/** Closes a popover on an outside click or Escape. */
function usePopover() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => !ref.current?.contains(event.target as Node) && setOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

/** "Deliver to": the shopper's default address; opens a picker of saved addresses. */
function DeliverySelector() {
  const router = useRouter();
  const { shopper, openSignIn } = useSession();
  const { open, setOpen, ref } = usePopover();
  const [addresses, setAddresses] = useState<SavedAddressDto[] | null>(null);

  useEffect(() => {
    if (open && shopper) {
      storeApi
        .addresses()
        .then(setAddresses)
        .catch(() => setAddresses([]));
    }
  }, [open, shopper]);

  const label =
    shopper?.defaultAddressLabel && shopper.defaultAddressArea
      ? `${shopper.defaultAddressLabel}, ${shopper.defaultAddressArea}`
      : "Set your location";

  const choose = async (address: SavedAddressDto) => {
    setOpen(false);
    if (address.isDefault) return;
    await storeApi.defaultAddress(address.id).catch(() => undefined);
    router.refresh();
  };

  return (
    <div className={styles.popoverAnchor} ref={ref}>
      <button
        type="button"
        className={styles.deliverTo}
        aria-haspopup={shopper ? "dialog" : undefined}
        aria-expanded={shopper ? open : undefined}
        onClick={() => (shopper ? setOpen(!open) : openSignIn())}
      >
        <span className={styles.pinCircle}>
          <MapPin aria-hidden strokeWidth={2} />
        </span>
        <span className={styles.deliverText}>
          <span className={styles.deliverLabel}>Deliver to</span>
          <span className={styles.deliverValue}>{label}</span>
        </span>
        <ChevronDown className={styles.chevron} aria-hidden strokeWidth={2} />
      </button>
      {open && shopper && (
        <div className={styles.popover} role="dialog" aria-label="Choose a delivery address">
          <p className={styles.popoverTitle}>Deliver to</p>
          {addresses === null && <p className={styles.popoverNote}>Loading your addresses…</p>}
          {addresses?.length === 0 && <p className={styles.popoverNote}>No saved addresses yet.</p>}
          {addresses?.map((address) => (
            <button
              key={address.id}
              type="button"
              className={styles.addressOption}
              onClick={() => void choose(address)}
            >
              <span className={styles.addressText}>
                <strong>{address.name || address.label}</strong>
                <span>{[address.line1, address.area, address.city].filter(Boolean).join(", ")}</span>
              </span>
              {address.isDefault && <Check aria-label="Selected" strokeWidth={2.5} />}
            </button>
          ))}
          <Link
            href="/account#addresses"
            prefetch={false}
            className={styles.popoverLink}
            onClick={() => setOpen(false)}
          >
            <Plus aria-hidden strokeWidth={2} />
            Add or edit addresses
          </Link>
        </div>
      )}
    </div>
  );
}

function AccountMenu() {
  const { shopper, signOut } = useSession();
  const { open, setOpen, ref } = usePopover();
  if (!shopper) return null;
  return (
    <div className={styles.popoverAnchor} ref={ref}>
      <button
        type="button"
        className={styles.account}
        aria-label={`Account, ${shopper.fullName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <span className={styles.avatar}>{shopper.initials}</span>
        <ChevronDown className={styles.chevron} aria-hidden strokeWidth={2} />
      </button>
      {open && (
        <div className={cx(styles.popover, styles.popoverRight)} role="menu">
          <p className={styles.popoverTitle}>{shopper.fullName}</p>
          {[
            ["/account", "Account"],
            ["/orders", "Orders"],
            ["/saved", "Saved items"],
          ].map(([href, label]) => (
            <Link
              key={href}
              href={href!}
              prefetch={false}
              role="menuitem"
              className={styles.menuItem}
              onClick={() => setOpen(false)}
            >
              {label}
            </Link>
          ))}
          <button
            type="button"
            role="menuitem"
            className={cx(styles.menuItem, styles.signOut)}
            onClick={() => {
              setOpen(false);
              void signOut();
            }}
          >
            <LogOut aria-hidden strokeWidth={2} />
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}

export function TopBar({ onToggleMenu, menuExpanded }: { onToggleMenu: () => void; menuExpanded: boolean }) {
  const cart = useCart();
  const { signedIn, openSignIn } = useSession();
  const count = cart.ready ? cart.itemCount : 0;

  return (
    <header className={styles.topBar}>
      <button
        type="button"
        className={styles.iconButton}
        onClick={onToggleMenu}
        aria-label="Menu"
        aria-expanded={menuExpanded}
      >
        <Menu aria-hidden strokeWidth={2} />
      </button>

      <SearchBox />
      <DeliverySelector />

      <Link
        href="/cart"
        prefetch={false}
        className={cx(styles.iconButton, styles.cartButton)}
        aria-label={count > 0 ? `Cart, ${count} items` : "Cart, empty"}
      >
        <ShoppingCart aria-hidden strokeWidth={2} />
        {count > 0 && (
          <span className={styles.cartCount} aria-hidden>
            {count > 99 ? "99+" : count}
          </span>
        )}
      </Link>

      {signedIn ? (
        <AccountMenu />
      ) : (
        <button
          type="button"
          className={buttonClassName({ variant: "tonal", size: "medium", className: styles.signIn })}
          onClick={() => openSignIn()}
        >
          <User aria-hidden strokeWidth={2} />
          Sign in
        </button>
      )}
    </header>
  );
}
