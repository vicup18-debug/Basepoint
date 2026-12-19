"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { computeTotals, type CouponDto, type Kobo, type ProductDto, type SellerDto } from "@sidi/shared";
import { readStored, writeStored } from "./storage";

export interface CartLine {
  variantId: string;
  productId: string;
  name: string;
  unitLabel: string;
  imageUrl: string | null;
  /** Price when added; checkout re-prices everything on the server. */
  unitPrice: Kobo;
  soldByWeight: boolean;
  quantity: number;
  /** For the -10% badge on the cart page; absent on carts saved before it existed. */
  compareAtPrice?: Kobo | null;
  /** Links the cart row to the product page. */
  slug?: string;
  /** For category coupons; absent on carts saved before it existed. */
  categorySlug?: string;
  /** The marketplace shop that sells it; null or absent for the store's own products. */
  seller?: SellerDto | null;
}

/** Store groceries and marketplace items are paid for in separate orders. */
export type CartKind = "store" | "marketplace";

export const lineKind = (line: CartLine): CartKind => (line.seller ? "marketplace" : "store");

/** One seller's part of the cart: the store's own items (seller null) or one marketplace shop. */
export interface CartGroup {
  key: string;
  kind: CartKind;
  seller: SellerDto | null;
  lines: CartLine[];
  subtotal: Kobo;
  itemCount: number;
}

function groupLines(lines: CartLine[]): CartGroup[] {
  const map = new Map<string, CartGroup>();
  for (const line of lines) {
    const key = line.seller ? `shop:${line.seller.id}` : "store";
    const group = map.get(key) ?? {
      key,
      kind: lineKind(line),
      seller: line.seller ?? null,
      lines: [],
      subtotal: 0,
      itemCount: 0,
    };
    group.lines.push(line);
    group.subtotal += line.unitPrice * line.quantity;
    group.itemCount += line.quantity;
    map.set(key, group);
  }
  // The store's own items first, then the shops by name.
  return [...map.values()].sort((a, b) =>
    a.kind !== b.kind ? (a.kind === "store" ? -1 : 1) : (a.seller?.name ?? "").localeCompare(b.seller?.name ?? ""),
  );
}

export interface AppliedCoupon {
  code: string;
  discountType: CouponDto["discountType"];
  discountValue: number;
  minOrderValue: Kobo;
  /** Absent on coupons saved before delivery-fee and category coupons existed. */
  appliesTo?: CouponDto["appliesTo"];
  categorySlugs?: string[] | null;
}

interface CartState {
  lines: CartLine[];
  coupon: AppliedCoupon | null;
  /** Which part of a mixed cart is being checked out now. */
  checkoutKind?: CartKind;
}

/** What was just added, for the "Added to your cart" pop-up. */
export interface AddedNotice {
  id: number;
  product: ProductDto;
  quantity: number;
}

interface AddOptions {
  quantity?: number;
  /** Skip the "Added to your cart" pop-up (e.g. reordering a whole order). */
  quiet?: boolean;
}

interface CartContextValue extends CartState {
  ready: boolean;
  itemCount: number;
  /** The cart split by seller: the store's own items, then each marketplace shop. */
  groups: CartGroup[];
  /** The cart holds both store groceries and marketplace items, which are ordered separately. */
  mixed: boolean;
  /** What checkout is paying for now: the whole cart, or one part of a mixed cart. */
  checkoutKind: CartKind;
  checkoutLines: CartLine[];
  /** Totals for what checkout is paying for (coupons apply to store items only). */
  totals: ReturnType<typeof computeTotals>;
  startCheckout: (kind: CartKind) => void;
  quantityOf: (variantId: string) => number;
  add: (product: ProductDto, options?: AddOptions) => void;
  increment: (variantId: string) => void;
  decrement: (variantId: string) => void;
  remove: (variantId: string) => void;
  added: AddedNotice | null;
  dismissAdded: () => void;
  setCoupon: (coupon: AppliedCoupon | null) => void;
  clear: () => void;
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

const MAX_PER_LINE = 99;
const STORAGE_KEY = "sidi.cart.v1";
const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CartState>({ lines: [], coupon: null });
  const [ready, setReady] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const [added, setAdded] = useState<AddedNotice | null>(null);

  // Load after mount so server and first client render match.
  useEffect(() => {
    setState(readStored<CartState>(STORAGE_KEY, { lines: [], coupon: null }));
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready) writeStored(STORAGE_KEY, state);
  }, [state, ready]);

  const update = useCallback((variantId: string, delta: number) => {
    setState((current) => ({
      ...current,
      lines: current.lines
        .map((line) =>
          line.variantId === variantId ? { ...line, quantity: Math.min(MAX_PER_LINE, line.quantity + delta) } : line,
        )
        .filter((line) => line.quantity > 0),
    }));
  }, []);

  // Stable identities: the drawer's focus handling depends on these not changing.
  const open = useCallback(() => setOpen(true), []);
  const close = useCallback(() => setOpen(false), []);

  const value = useMemo<CartContextValue>(() => {
    const groups = groupLines(state.lines);
    const hasStore = groups.some((group) => group.kind === "store");
    const hasShops = groups.some((group) => group.kind === "marketplace");
    const mixed = hasStore && hasShops;
    // A mixed cart is checked out in two goes; until one is chosen, the store's groceries go first.
    const checkoutKind: CartKind = mixed ? (state.checkoutKind ?? "store") : hasShops ? "marketplace" : "store";
    const checkoutLines = mixed ? state.lines.filter((line) => lineKind(line) === checkoutKind) : state.lines;
    const totals = computeTotals({
      lines: checkoutLines,
      coupon: checkoutKind === "marketplace" ? null : state.coupon,
    });
    return {
      ...state,
      ready,
      itemCount: state.lines.reduce((sum, line) => sum + line.quantity, 0),
      groups,
      mixed,
      checkoutKind,
      checkoutLines,
      totals,
      startCheckout: (kind) => setState((current) => ({ ...current, checkoutKind: kind })),
      quantityOf: (variantId) => state.lines.find((line) => line.variantId === variantId)?.quantity ?? 0,
      add: (product, options = {}) => {
        const quantity = Math.max(1, Math.min(MAX_PER_LINE, options.quantity ?? 1));
        if (!options.quiet) setAdded((previous) => ({ id: (previous?.id ?? 0) + 1, product, quantity }));
        setState((current) => {
          if (current.lines.some((line) => line.variantId === product.variantId)) {
            return {
              ...current,
              lines: current.lines.map((line) =>
                line.variantId === product.variantId
                  ? { ...line, quantity: Math.min(MAX_PER_LINE, line.quantity + quantity) }
                  : line,
              ),
            };
          }
          const line: CartLine = {
            variantId: product.variantId,
            productId: product.id,
            name: product.name,
            unitLabel: product.unitLabel,
            imageUrl: product.imageUrl,
            unitPrice: product.price,
            soldByWeight: product.soldByWeight,
            quantity,
            compareAtPrice: product.compareAtPrice,
            slug: product.slug,
            categorySlug: product.categorySlug,
            seller: product.seller ?? null,
          };
          return { ...current, lines: [...current.lines, line] };
        });
      },
      increment: (variantId) => update(variantId, 1),
      decrement: (variantId) => update(variantId, -1),
      remove: (variantId) =>
        setState((current) => ({ ...current, lines: current.lines.filter((line) => line.variantId !== variantId) })),
      added,
      dismissAdded: () => setAdded(null),
      setCoupon: (coupon) => setState((current) => ({ ...current, coupon })),
      // Clears what was just bought: a mixed cart keeps the part that hasn't been paid for yet.
      clear: () =>
        setState((current) => {
          const bought = new Set(checkoutLines.map((line) => line.variantId));
          const lines = mixed ? current.lines.filter((line) => !bought.has(line.variantId)) : [];
          return { lines, coupon: checkoutKind === "store" ? null : current.coupon };
        }),
      isOpen,
      open,
      close,
    };
  }, [state, ready, isOpen, update, open, close, added]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside <CartProvider>");
  return context;
}
