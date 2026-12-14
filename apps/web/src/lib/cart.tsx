"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { computeTotals, type CouponDto, type Kobo, type ProductDto } from "@sidi/shared";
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
  totals: ReturnType<typeof computeTotals>;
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
    const totals = computeTotals({ lines: state.lines, coupon: state.coupon });
    return {
      ...state,
      ready,
      itemCount: state.lines.reduce((sum, line) => sum + line.quantity, 0),
      totals,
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
      clear: () => setState({ lines: [], coupon: null }),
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
