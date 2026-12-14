"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { api, type SessionDto } from "./api";

interface VendorContextValue {
  session: SessionDto;
  /** Re-reads the shop's status and checklist (after an upload, a submit...). */
  refresh: () => Promise<void>;
  /** Suspended shops can look but not change anything. */
  readOnly: boolean;
  isOwner: boolean;
}

const VendorContext = createContext<VendorContextValue | null>(null);

export function useVendor(): VendorContextValue {
  const value = useContext(VendorContext);
  if (!value) throw new Error("useVendor outside VendorProvider");
  return value;
}

/** Loads the signed-in vendor; sends anyone else to "Sign in". */
export function VendorProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<SessionDto | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSession(await api.me());
    } catch {
      // A 401 raises "sidi:signed-out" (handled below); other errors keep the last session.
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((me) => !cancelled && setSession(me))
      .catch(() => !cancelled && router.replace("/sign-in"));
    const signedOut = () => router.replace("/sign-in");
    window.addEventListener("sidi:signed-out", signedOut);
    return () => {
      cancelled = true;
      window.removeEventListener("sidi:signed-out", signedOut);
    };
  }, [router]);

  const value = useMemo<VendorContextValue | null>(
    () =>
      session
        ? { session, refresh, readOnly: session.vendor.status === "suspended", isOwner: session.user.role === "owner" }
        : null,
    [session, refresh],
  );

  if (!value) return <>{fallback}</>;
  return <VendorContext.Provider value={value}>{children}</VendorContext.Provider>;
}
