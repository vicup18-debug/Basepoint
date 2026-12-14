"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { ShopperDto } from "@sidi/shared";
import { AuthDialog, type AuthStart } from "@/components/auth/AuthDialog";
import { storeApi } from "./api";

interface SignInOptions {
  /** Which screen the dialog opens on. */
  start?: AuthStart;
  /** Where to go once signed in (e.g. the page that needed it). */
  next?: string;
  /** From the "Reset your password" email link. */
  resetToken?: string;
}

interface SessionContextValue {
  shopper: ShopperDto | null;
  signedIn: boolean;
  openSignIn: (options?: SignInOptions) => void;
  /** After sign-in, or when account details change. */
  setShopper: (shopper: ShopperDto | null) => void;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

/** The signed-in shopper, and the sign-in dialog ("Welcome to Sidi & Sons"). */
export function SessionProvider({
  initialShopper,
  children,
}: {
  initialShopper: ShopperDto | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const [shopper, setShopperState] = useState<ShopperDto | null>(initialShopper);
  const [dialog, setDialog] = useState<SignInOptions | null>(null);

  const setShopper = useCallback(
    (next: ShopperDto | null) => {
      setShopperState(next);
      // Server-rendered parts (greeting, Buy again, orders) refetch as the new shopper.
      router.refresh();
    },
    [router],
  );

  const signOut = useCallback(async () => {
    await storeApi.signOut().catch(() => undefined);
    setShopperState(null);
    // A full load to Home, so nothing from the account stays on screen or in memory.
    window.location.assign("/");
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({
      shopper,
      signedIn: shopper !== null,
      openSignIn: (options) => setDialog(options ?? {}),
      setShopper,
      signOut,
    }),
    [shopper, setShopper, signOut],
  );

  return (
    <SessionContext.Provider value={value}>
      {children}
      {dialog && (
        <AuthDialog
          start={dialog.start ?? "start"}
          resetToken={dialog.resetToken}
          onClose={() => setDialog(null)}
          onSignedIn={(signedIn) => {
            setDialog(null);
            setShopperState(signedIn);
            if (dialog.next) router.push(dialog.next);
            router.refresh();
          }}
        />
      )}
    </SessionContext.Provider>
  );
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error("useSession must be used inside <SessionProvider>");
  return context;
}
